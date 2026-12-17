import assert from "node:assert/strict";
import test from "node:test";
import { sha256 } from "../lib.mjs";
import { adoptUpstreamWasm, upstreamProblems } from "./upstream.mjs";

const bytes = Buffer.from("wasm");
const parsers = new Map([["rust", { url: "https://github.com/tree-sitter/tree-sitter-rust" }], ["haskell", { url: "https://github.com/tree-sitter-grammars/tree-sitter-haskell" }]]);
const asset = (name, digest = null) => ({ name, url: `https://github.com/x/y/releases/download/v1.0.0/${name}`, digest });
const io = (releases, overrides = {}) => ({ canonical: async (repo) => repo.replace("tree-sitter-grammars", "tree-sitter"), treeSitterConfig: async () => ({ grammars: [{ name: "rust" }, { name: "haskell" }] }), releases: async (repo) => releases[repo] ?? [], bytes: async () => bytes, load: async () => {}, ...overrides });
const adopt = (grammars, ioOverride) => adoptUpstreamWasm({ sources: { grammars }, parsers, io: ioOverride, log: () => {} });

test("a grammar whose crate version is a release with a wasm now points at that wasm", async () => {
  const release = { "tree-sitter/tree-sitter-rust": [{ tag: "v1.0.0", assets: [asset("tree-sitter-rust.wasm", `sha256:${sha256(bytes)}`)] }] };
  const { sources, adopted } = await adopt([{ id: "rust", version: "1.0.0" }], io(release));
  assert.deepEqual(adopted, ["rust"]);
  assert.deepEqual(sources.grammars[0].upstream_wasm, { tag: "v1.0.0", url: asset("tree-sitter-rust.wasm").url, sha256: sha256(bytes), provenance: "github-digest" });
});

test("a release of another version is never adopted, so queries and wasm stay one release", async () => {
  const release = { "tree-sitter/tree-sitter-rust": [{ tag: "v2.0.0", assets: [asset("tree-sitter-rust.wasm")] }] };
  const { adopted } = await adopt([{ id: "rust", version: "1.0.0" }], io(release));
  assert.deepEqual(adopted, []);
});

test("a fork's grammar is resolved through its canonical repository", async () => {
  const release = { "tree-sitter/tree-sitter-haskell": [{ tag: "v0.24.1", assets: [asset("tree-sitter-haskell.wasm")] }] };
  const { sources } = await adopt([{ id: "haskell", version: "0.24.1" }], io(release));
  assert.equal(sources.grammars[0].upstream_wasm.provenance, "computed");
});

test("a release with no tree-sitter.json or no asset of the exact name is a gap, never a guess", async () => {
  const release = { "tree-sitter/tree-sitter-rust": [{ tag: "v1.0.0", assets: [asset("rust.wasm")] }] };
  const gaps = [];
  const run = (overrides) => adoptUpstreamWasm({ sources: { grammars: [{ id: "rust", version: "1.0.0" }] }, parsers, io: io(release, overrides), log: () => {}, gaps });
  assert.deepEqual((await run({})).adopted, []);
  assert.deepEqual((await run({ treeSitterConfig: async () => null })).adopted, []);
  assert.match(gaps.join("\n"), /no asset named tree-sitter-rust.wasm/);
  assert.match(gaps.join("\n"), /carries no tree-sitter.json/);
});

test("a wasm that differs from the digest GitHub publishes stops the run", async () => {
  const release = { "tree-sitter/tree-sitter-rust": [{ tag: "v1.0.0", assets: [asset("tree-sitter-rust.wasm", `sha256:${"0".repeat(64)}`)] }] };
  await assert.rejects(adopt([{ id: "rust", version: "1.0.0" }], io(release)), /does not match the sha256 GitHub publishes/);
});

test("a wasm the runtime cannot load stays built here and says so", async () => {
  const release = { "tree-sitter/tree-sitter-rust": [{ tag: "v1.0.0", assets: [asset("tree-sitter-rust.wasm")] }] };
  const lines = [];
  const load = async () => {
    throw new Error("bad dylink");
  };
  const { adopted } = await adoptUpstreamWasm({ sources: { grammars: [{ id: "rust", version: "1.0.0" }] }, parsers, io: io(release, { load }), log: (line) => lines.push(line) });
  assert.deepEqual(adopted, []);
  assert.match(lines.join("\n"), /rust: .* does not load .* bad dylink/);
});

test("an entry needs a tag of its crate version, a sha256, a provenance and a GitHub release url", () => {
  const good = { id: "rust", version: "1.0.0", upstream_wasm: { tag: "v1.0.0", url: asset("a.wasm").url, sha256: "a".repeat(64), provenance: "computed" } };
  assert.deepEqual(upstreamProblems(good), []);
  assert.match(upstreamProblems({ ...good, upstream_wasm: { ...good.upstream_wasm, tag: "v2.0.0" } }).join("\n"), /not version 1.0.0/);
  assert.match(upstreamProblems({ ...good, upstream_wasm: { ...good.upstream_wasm, url: "https://evil.test/a.wasm" } }).join("\n"), /not a GitHub release asset/);
});
