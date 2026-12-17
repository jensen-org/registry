import assert from "node:assert/strict";
import test from "node:test";
import { sha256 } from "../lib.mjs";
import { adoptUpstreamWasm, reclassify, upstreamBytes, upstreamProblems } from "./upstream.mjs";

const bytes = Buffer.from("wasm");
const parsers = new Map([["rust", { url: "https://github.com/tree-sitter/tree-sitter-rust" }], ["haskell", { url: "https://github.com/tree-sitter-grammars/tree-sitter-haskell" }]]);
const asset = (name, digest = null) => ({ name, url: `https://github.com/x/y/releases/download/v1.0.0/${name}`, digest });
const commit = "c".repeat(40);
const published = async ({ bytes: found, name }) => (found && name === "tree-sitter-rust.wasm" ? { sha256: sha256(found), provenance: "github-digest" } : null);
const io = (releases, overrides = {}) => ({ canonical: async (repo) => repo.replace("tree-sitter-grammars", "tree-sitter"), treeSitterConfig: async () => ({ grammars: [{ name: "rust" }, { name: "haskell" }] }), releases: async (repo) => releases[repo] ?? [], bytes: async () => bytes, load: async () => 14, published, tagCommit: async () => commit, today: () => "2026-12-17", ...overrides });
const adopt = (grammars, ioOverride) => adoptUpstreamWasm({ sources: { grammars }, parsers, io: ioOverride, log: () => {} });

test("a grammar whose crate version is a release with a wasm now points at that wasm", async () => {
  const release = { "tree-sitter/tree-sitter-rust": [{ tag: "v1.0.0", assets: [asset("tree-sitter-rust.wasm", `sha256:${sha256(bytes)}`)] }] };
  const { sources, adopted } = await adopt([{ id: "rust", version: "1.0.0" }], io(release));
  assert.deepEqual(adopted, ["rust"]);
  assert.deepEqual(sources.grammars[0].upstream_wasm, { tag: "v1.0.0", url: asset("tree-sitter-rust.wasm").url, sha256: sha256(bytes), abi: 14, provenance: "github-digest" });
});

test("a release of another version is never adopted, so queries and wasm stay one release", async () => {
  const release = { "tree-sitter/tree-sitter-rust": [{ tag: "v2.0.0", assets: [asset("tree-sitter-rust.wasm")] }] };
  const { adopted } = await adopt([{ id: "rust", version: "1.0.0" }], io(release));
  assert.deepEqual(adopted, []);
});

test("a fork's grammar is resolved through its canonical repository", async () => {
  const release = { "tree-sitter/tree-sitter-haskell": [{ tag: "v0.24.1", assets: [asset("tree-sitter-haskell.wasm")] }] };
  const { sources } = await adopt([{ id: "haskell", version: "0.24.1" }], io(release));
  assert.deepEqual(sources.grammars[0].upstream_wasm.computed, { algorithm: "sha256", revision: commit, date: "2026-12-17" });
  assert.equal(sources.grammars[0].upstream_wasm.provenance, "jensen-computed");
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

test("a digest check that fails stops the run", async () => {
  const release = { "tree-sitter/tree-sitter-rust": [{ tag: "v1.0.0", assets: [asset("tree-sitter-rust.wasm")] }] };
  const published = async () => {
    throw new Error("does not match the digest GitHub publishes");
  };
  await assert.rejects(adopt([{ id: "rust", version: "1.0.0" }], io(release, { published })), /does not match/);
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
  const good = { id: "rust", version: "1.0.0", upstream_wasm: { tag: "v1.0.0", url: asset("a.wasm").url, sha256: "a".repeat(64), provenance: "github-digest", abi: 14 } };
  assert.deepEqual(upstreamProblems(good), []);
  assert.match(upstreamProblems({ ...good, upstream_wasm: { ...good.upstream_wasm, provenance: "jensen-computed" } }).join("\n"), /no computed block/);
  assert.match(upstreamProblems({ ...good, upstream_wasm: { ...good.upstream_wasm, tag: "v2.0.0" } }).join("\n"), /not version 1.0.0/);
  assert.match(upstreamProblems({ ...good, upstream_wasm: { ...good.upstream_wasm, url: "https://evil.test/a.wasm" } }).join("\n"), /not a GitHub release asset/);
});

const pinned = (extra) => ({ id: "rust", version: "1.0.0", upstream_wasm: { tag: "v1.0.0", url: asset("tree-sitter-rust.wasm").url, sha256: sha256(bytes), abi: 14, ...extra } });

test("a computed pin is upgraded once its upstream publishes a digest and keeps its record while it does not", async () => {
  const computed = { algorithm: "sha256", revision: "d".repeat(40), date: "2026-01-01" };
  const kept = await reclassify({ grammar: pinned({ provenance: "jensen-computed", computed }), io: io({}, { published: async () => null }) });
  assert.deepEqual(kept.upstream_wasm.computed, computed);
  const upgraded = await reclassify({ grammar: pinned({ provenance: "jensen-computed", computed }), io: io({}) });
  assert.equal(upgraded.upstream_wasm.provenance, "github-digest");
  assert.equal(upgraded.upstream_wasm.computed, undefined);
});

test("a release asset replaced after it was pinned stops the run", async () => {
  await assert.rejects(reclassify({ grammar: pinned({ provenance: "github-digest" }), io: io({}, { bytes: async () => Buffer.from("other") }) }), /was replaced/);
});

test("online, a computed pin whose upstream now publishes a digest or whose tag moved is a problem", async () => {
  const problems = [];
  await upstreamBytes(pinned({ provenance: "jensen-computed", computed: { algorithm: "sha256", revision: "d".repeat(40), date: "2026-01-01" } }), problems, io({}));
  assert.match(problems.join("\n"), /now publishes a digest/);
  assert.match(problems.join("\n"), /no longer points at/);
});
