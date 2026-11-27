import assert from "node:assert/strict";
import test from "node:test";
import { sha256 } from "../lib.mjs";
import { buildableEntries, buildableProblems, isBuildable } from "./buildable.mjs";

const SHA = "a".repeat(40);
const parsers = new Map([
  ["zzz", { url: "https://github.com/owner/tree-sitter-zzz", revision: SHA, location: "sub", generate: true }],
  ["tag", { url: "https://github.com/owner/tree-sitter-tag", revision: "v1.2.0" }],
  ["lab", { url: "https://gitlab.com/owner/tree-sitter-lab", revision: SHA }],
]);
const io = {
  commit: async () => "b".repeat(40),
  raw: async (repo, revision, path) => (path === "sub/queries/tags.scm" || path === "queries/tags.scm" ? Buffer.from("(x) @y") : null),
};
const skipped = (...ids) => ids.map((id) => ({ id, reason: "no crates.io release published from https://example.test" }));

test("only a parser nothing built from a crate is buildable, not one nothing would select", () => {
  assert.ok(isBuildable({ reason: "no crates.io release published from https://x" }));
  assert.ok(isBuildable({ reason: "its wasm is 22.4 MB, above the 5 MB the repository accepts" }));
  assert.ok(!isBuildable({ reason: "no filetype of the catalog names this language, so nothing would select its grammar" }));
});

test("a buildable grammar is pinned to a commit, with its subfolder, generate flag and queries", async () => {
  const [entry] = await buildableEntries({ skipped: skipped("zzz"), parsers, io, log: () => {} });
  assert.deepEqual(entry.source, { repo: "https://github.com/owner/tree-sitter-zzz", revision: SHA, location: "sub", generate: true });
  assert.equal(entry.version, SHA);
  assert.deepEqual(entry.queries, [{ name: "tags", url: `https://raw.githubusercontent.com/owner/tree-sitter-zzz/${SHA}/sub/queries/tags.scm`, sha256: sha256(Buffer.from("(x) @y")) }]);
});

test("a tag is resolved to the commit it points at, and a repository outside github.com is left out", async () => {
  const lines = [];
  const entries = await buildableEntries({ skipped: skipped("tag", "lab"), parsers, io, log: (line) => lines.push(line) });
  assert.deepEqual(entries.map((entry) => [entry.id, entry.version]), [["tag", "b".repeat(40)]]);
  assert.match(lines.join("\n"), /lab: .* not a github.com repository/);
});

test("a published entry must be pinned to a commit, hosted on github and not also installable", () => {
  const entry = { id: "zzz", version: SHA, source: { repo: "https://github.com/owner/tree-sitter-zzz", revision: SHA }, queries: [] };
  assert.deepEqual(buildableProblems({ published: { grammars: [entry] }, installedIds: new Set() }), []);
  assert.match(buildableProblems({ published: { grammars: [{ ...entry, version: "v1" }] }, installedIds: new Set() }).join("\n"), /not pinned to a commit/);
  assert.match(buildableProblems({ published: { grammars: [entry] }, installedIds: new Set(["zzz"]) }).join("\n"), /also an installable grammar/);
  const foreign = { ...entry, queries: [{ name: "tags", url: "https://evil.test/tags.scm", sha256: "c".repeat(64) }] };
  assert.match(buildableProblems({ published: { grammars: [foreign] }, installedIds: new Set() }).join("\n"), /does not come from its repository/);
});
