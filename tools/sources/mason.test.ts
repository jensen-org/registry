import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPackages, parsePurl, type MasonPackage } from "./mason.ts";
import { resolveString } from "./mason-template.ts";

const registry: MasonPackage[] = [
  {
    name: "rust-analyzer",
    languages: ["Rust"],
    categories: ["LSP"],
    source: {
      id: "pkg:github/rust-lang/rust-analyzer@2026-10-19",
      asset: [{ target: "linux_x64_gnu", file: "rust-analyzer-x86_64-unknown-linux-gnu.gz", bin: "exec:rust-analyzer-x86_64-unknown-linux-gnu" }],
    },
    bin: { "rust-analyzer": "{{source.asset.bin}}" },
    neovim: { lspconfig: "rust_analyzer" },
  },
  { name: "prettier", languages: ["CSS"], categories: ["Formatter"], source: { id: "pkg:npm/prettier@3.9.10" }, bin: { prettier: "npm:prettier" } },
  {
    name: "debugpy",
    languages: ["Python"],
    categories: ["DAP"],
    source: { id: "pkg:pypi/debugpy@1.8.22" },
    bin: { "debugpy-adapter": "pyvenv:debugpy.adapter" },
  },
  {
    name: "jdtls",
    languages: ["Java"],
    categories: ["LSP"],
    source: {
      id: "pkg:generic/eclipse/eclipse.jdt.ls@v1.62.0",
      download: [{ target: "linux", files: { "jdtls.tar.gz": "https://example.test/jdt-{{ version | strip_prefix \"v\" }}.tar.gz" } }],
    },
    bin: { jdtls: "python:bin/jdtls" },
  },
  {
    name: "cabal-thing",
    languages: ["Haskell"],
    categories: ["LSP"],
    source: { id: "pkg:generic/x/y@1.0.0", build: [{ target: "unix", run: "cabal install\n", env: { VERSION: "{{version}}" }, bin: { y: "y" } }] },
    bin: { y: "{{source.build.bin.y}}" },
  },
  {
    name: "terraform-ls",
    languages: ["Terraform"],
    categories: ["LSP"],
    source: {
      id: "pkg:generic/hashicorp/terraform-ls@v0.39.1",
      download: [{ target: "linux_x64", files: { "terraform-ls.zip": "https://releases.hashicorp.com/terraform-ls/0.39.1/terraform-ls_0.39.1_linux_amd64.zip" } }],
    },
    bin: { "terraform-ls": "path:terraform-ls" },
  },
  { name: "old", source: { id: "pkg:npm/old@1.0.0" }, deprecation: { reason: "gone" } },
];

const run = () =>
  buildPackages(registry, {
    digests: {
      github: async () => new Map([["rust-analyzer-x86_64-unknown-linux-gnu.gz", "ab".repeat(32)]]),
      hashicorp: async () => new Map([["terraform-ls_0.39.1_linux_amd64.zip", "cd".repeat(32)]]),
      sidecar: async (url: string) => (url.endsWith(".tar.gz") ? "ef".repeat(32) : undefined),
      download: async () => "12".repeat(32),
    },
  });

test("github asset gets its url, digest and resolved bin", async () => {
  const { packages } = await run();
  const pkg = packages.find((entry) => entry.id === "rust-analyzer");
  assert.equal(pkg!.lspconfig, "rust_analyzer");
  assert.deepEqual(pkg!.bin, { "rust-analyzer": { client: "path" } });
  assert.equal(pkg!.artifacts![0]!.files![0]!.url, "https://github.com/rust-lang/rust-analyzer/releases/download/2026-10-19/rust-analyzer-x86_64-unknown-linux-gnu.gz");
  assert.equal(pkg!.artifacts![0]!.files![0]!.sha256, "ab".repeat(32));
  assert.deepEqual(pkg!.artifacts![0]!.bin, { "rust-analyzer": "rust-analyzer-x86_64-unknown-linux-gnu" });
});

test("npm and pyvenv bins split into client and target", async () => {
  const { packages } = await run();
  assert.deepEqual(packages.find((entry) => entry.id === "prettier")!.bin, { prettier: { client: "npm", target: "prettier" } });
  assert.deepEqual(packages.find((entry) => entry.id === "debugpy")!.bin, { "debugpy-adapter": { client: "pyvenv", target: "debugpy.adapter" } });
});

test("generic download resolves strip_prefix", async () => {
  const { packages } = await run();
  assert.equal(packages.find((entry) => entry.id === "jdtls")!.artifacts![0]!.files![0]!.url, "https://example.test/jdt-1.62.0.tar.gz");
});

test("a generic package served from releases.hashicorp.com gets its digest by filename, not through github's api", async () => {
  const { packages } = await run();
  const pkg = packages.find((entry) => entry.id === "terraform-ls");
  assert.equal(pkg!.source, "generic");
  assert.equal(pkg!.artifacts![0]!.files![0]!.sha256, "cd".repeat(32));
});

test("build packages keep their script and are marked", async () => {
  const { packages, summary } = await run();
  const pkg = packages.find((entry) => entry.id === "cabal-thing");
  assert.equal(pkg!.runs_script, true);
  assert.equal(pkg!.artifacts![0]!.run, "cabal install\n");
  assert.deepEqual(pkg!.artifacts![0]!.env, { VERSION: "1.0.0" });
  assert.equal(summary.build, 1);
});

test("deprecated packages are dropped and the output is sorted", async () => {
  const { packages, summary } = await run();
  assert.equal(summary.deprecated, 1);
  assert.deepEqual(packages.map((entry) => entry.id), [...packages.map((entry) => entry.id)].sort());
});

test("purls decode scopes, golang subpaths and pypi extras", () => {
  assert.equal(parsePurl("pkg:npm/%40angular/language-server@22.2.3").coordinate, "@angular/language-server");
  assert.equal(parsePurl("pkg:golang/github.com/a/b/v2@v2.4.0#cmd/b").coordinate, "github.com/a/b/v2/cmd/b");
  assert.equal(parsePurl("pkg:pypi/cmakelang@0.6.13?extra=YAML").coordinate, "cmakelang[YAML]");
  assert.equal(parsePurl("pkg:github/o/r@tectonic%400.15.0").version, "tectonic@0.15.0");
});

test("templates cover the filters Mason uses and refuse the rest", () => {
  const context = { version: "tectonic@0.15.0", __targets: ["win_x64"] };
  assert.equal(resolveString('{{ version || strip_prefix "tectonic@" }}', context), "0.15.0");
  assert.equal(resolveString('x{{ take_if_not(is_platform("win"), ".py") }}', context), "x");
  assert.equal(resolveString('x{{ take_if_not(is_platform("win"), ".py") }}', { ...context, __targets: ["linux_x64"] }), "x.py");
  assert.throws(() => resolveString("{{ version | shout }}", context));
});

test("a url with no publisher digest takes its sidecar, then a pin of the downloaded bytes", async () => {
  const { packages } = await run();
  const files = packages.find((entry) => entry.id === "jdtls")!.artifacts![0]!.files!;
  assert.equal(files[0]!.sha256, "ef".repeat(32));
  assert.equal(packages.find((entry) => entry.id === "debugpy")!.artifacts, undefined);
});

test("a recorded digest is kept for a versioned url and re-read for an unversioned one", async () => {
  const known = new Map([
    ["https://example.test/jdt-1.62.0.tar.gz", "99".repeat(32)],
    ["https://example.test/latest/tool.jar", "88".repeat(32)],
  ]);
  const withLatest: MasonPackage[] = [
    {
      name: "tool",
      source: { id: "pkg:generic/x/tool@1.0.0", download: [{ target: "linux", files: { "tool.jar": "https://example.test/latest/tool.jar" } }] },
      bin: { tool: "path:tool" },
    },
    registry[3]!,
  ];
  const { packages } = await buildPackages(withLatest, { digests: { github: async () => new Map(), hashicorp: async () => new Map(), sidecar: async () => undefined, download: async () => "12".repeat(32) }, known });
  assert.equal(packages.find((entry) => entry.id === "jdtls")!.artifacts![0]!.files![0]!.sha256, "99".repeat(32));
  assert.equal(packages.find((entry) => entry.id === "tool")!.artifacts![0]!.files![0]!.sha256, "12".repeat(32));
});

test("an artifact whose file answers 404 is dropped and recorded on its package, not hidden", async () => {
  const gone = Object.assign(new Error("answered 404"), { status: 404 });
  const tool: MasonPackage = { name: "tool", source: { id: "pkg:github/o/tool@1.0.0", asset: [{ target: "darwin_arm64", file: "tool-darwin.tar.gz" }, { target: "linux_x64", file: "tool-linux.tar.gz" }] }, bin: { tool: "tool" } };
  const { packages } = await buildPackages([tool], {
    digests: { github: async () => new Map(), hashicorp: async () => new Map(), sidecar: async () => undefined, download: async (url: string) => (url.endsWith("tool-darwin.tar.gz") ? Promise.reject(gone) : "12".repeat(32)) },
  });
  assert.deepEqual(packages[0]!.artifacts!.map((artifact) => artifact.targets), [["linux_x64"]]);
  assert.deepEqual(packages[0]!.unavailable, [{ cause: "asset_missing", detail: "darwin_arm64: https://github.com/o/tool/releases/download/1.0.0/tool-darwin.tar.gz answers 404" }]);
});
