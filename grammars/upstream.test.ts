import assert from "node:assert/strict";
import test from "node:test";
import { sha256 } from "../lib.ts";
import { newestWasm, reclassify, upstreamBytes, upstreamProblems, versionOf } from "./upstream.ts";
import type { GrammarRelease, UpstreamIo } from "../interfaces/grammars.ts";

const bytes = Buffer.from("wasm");
const asset = (name: string) => ({ name, url: `https://github.com/x/y/releases/download/v1.0.0/${name}` });
const commit = "c".repeat(40);
const published: UpstreamIo["published"] = async ({ bytes: found, name }) => (name === "tree-sitter-rust.wasm" ? { sha256: sha256(found), provenance: "github-digest" } : null);
const io = (overrides: Partial<UpstreamIo> = {}): UpstreamIo => ({ releases: async () => [], treeSitterConfig: async () => ({ grammars: [{ name: "rust" }] }), bytes: async () => bytes, load: async () => 14, published, tagCommit: async () => commit, today: () => "2026-12-17", ...overrides });
const release = (tag: string, extra: Partial<GrammarRelease> = {}) => ({ tag, prerelease: false, publishedAt: "2020-01-01T00:00:00Z", assets: [asset("tree-sitter-rust.wasm")], ...extra });
const newest = (releases: GrammarRelease[], ioOverrides?: Partial<UpstreamIo>, gaps: string[] = []) => newestWasm({ id: "rust", repo: "tree-sitter/tree-sitter-rust", releases, io: io(ioOverrides), gaps });

test("the newest settled release with a loadable wasm is adopted with its digest class and abi", async () => {
  const found = await newest([release("v2.0.0", { publishedAt: new Date().toISOString() }), release("v1.0.0")]);
  assert.deepEqual(found, { tag: "v1.0.0", url: asset("tree-sitter-rust.wasm").url, sha256: sha256(bytes), abi: 14, provenance: "github-digest" });
});

test("a prerelease, a release without tree-sitter.json and a release without the asset are passed over", async () => {
  const found = await newest([release("v3.0.0", { prerelease: true }), release("v2.0.0", { assets: [asset("rust.wasm")] }), release("v1.0.0")]);
  assert.equal(found!.tag, "v1.0.0");
  assert.equal(await newest([release("v1.0.0")], { treeSitterConfig: async () => null }), null);
});

test("a wasm with no published digest is jensen-computed with the commit of its tag", async () => {
  const found = await newest([release("v1.0.0")], { published: async () => null });
  assert.deepEqual(found!.computed, { algorithm: "sha256", revision: commit, date: "2026-12-17" });
  assert.equal(found!.provenance, "jensen-computed");
});

test("a digest check that fails stops the run", async () => {
  const published = async () => {
    throw new Error("does not match the digest GitHub publishes");
  };
  await assert.rejects(newest([release("v1.0.0")], { published }), /does not match/);
});

test("a wasm the runtime cannot load is reported and the next release is tried", async () => {
  const gaps: string[] = [];
  let calls = 0;
  const load = async () => {
    if ((calls += 1) === 1) throw new Error("bad dylink");
    return 15;
  };
  const found = await newest([release("v2.0.0"), release("v1.0.0")], { load }, gaps);
  assert.equal(found!.tag, "v1.0.0");
  assert.match(gaps.join("\n"), /rust: .* v2.0.0 does not load .* bad dylink/);
});

test("a tag is the version without its v, and a tag that is not a name is refused", () => {
  assert.equal(versionOf("v1.2.3"), "1.2.3");
  assert.equal(versionOf("0.7.3"), "0.7.3");
  assert.equal(versionOf("v1.0-rc1"), "1.0-rc1");
  assert.throws(() => versionOf("release/1"), /not a valid grammar version/);
});

test("an entry needs a tag of its version, a sha256, a provenance, an abi and a GitHub release url", () => {
  const good = { id: "rust", version: "1.0.0", upstream_wasm: { tag: "v1.0.0", url: asset("a.wasm").url, sha256: "a".repeat(64), provenance: "github-digest" as const, abi: 14 } };
  assert.deepEqual(upstreamProblems(good), []);
  assert.match(upstreamProblems({ ...good, upstream_wasm: { ...good.upstream_wasm, provenance: "jensen-computed" as const } }).join("\n"), /no computed block/);
  assert.match(upstreamProblems({ ...good, upstream_wasm: { ...good.upstream_wasm, tag: "v2.0.0" } }).join("\n"), /not version 1.0.0/);
  assert.match(upstreamProblems({ ...good, upstream_wasm: { ...good.upstream_wasm, url: "https://evil.test/a.wasm" } }).join("\n"), /not a GitHub release asset/);
});

const pinned = (extra: { provenance: "github-digest" | "jensen-computed"; computed?: { algorithm: "sha256"; revision: string; date: string } }) => ({ id: "rust", version: "1.0.0", upstream_wasm: { tag: "v1.0.0", url: asset("tree-sitter-rust.wasm").url, sha256: sha256(bytes), abi: 14, ...extra } });

test("a computed pin is upgraded once its upstream publishes a digest and keeps its record while it does not", async () => {
  const computed = { algorithm: "sha256" as const, revision: "d".repeat(40), date: "2026-01-01" };
  const kept = await reclassify({ grammar: pinned({ provenance: "jensen-computed", computed }), io: io({ published: async () => null }) });
  assert.deepEqual(kept.upstream_wasm.computed, computed);
  const upgraded = await reclassify({ grammar: pinned({ provenance: "jensen-computed", computed }), io: io() });
  assert.equal(upgraded.upstream_wasm.provenance, "github-digest");
  assert.equal(upgraded.upstream_wasm.computed, undefined);
});

test("a release asset replaced after it was pinned stops the run", async () => {
  await assert.rejects(reclassify({ grammar: pinned({ provenance: "github-digest" }), io: io({ bytes: async () => Buffer.from("other") }) }), /was replaced/);
});

test("online, a computed pin whose upstream now publishes a digest or whose tag moved is a problem", async () => {
  const problems: string[] = [];
  await upstreamBytes(pinned({ provenance: "jensen-computed", computed: { algorithm: "sha256" as const, revision: "d".repeat(40), date: "2026-01-01" } }), problems, io());
  assert.match(problems.join("\n"), /now publishes a digest/);
  assert.match(problems.join("\n"), /no longer points at/);
});
