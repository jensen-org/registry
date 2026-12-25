import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import test, { after } from "node:test";
import { ROOT, sha256 } from "../lib.ts";
import { pinEntries, pinsFileProblems } from "./pins.ts";
import { QUERIES_DIR } from "./queries.ts";
import type { CatalogSource } from "../interfaces/grammars.ts";

const SHA = "a".repeat(40);
after(() => ["zzz", "lab", "tag"].forEach((id) => rmSync(`${ROOT}/${QUERIES_DIR}/${id}`, { recursive: true, force: true })));
const catalog = new Map<string, CatalogSource>([
  ["zzz", { url: "https://github.com/owner/tree-sitter-zzz", revision: SHA, location: "sub", generate: true }],
  ["tag", { url: "https://github.com/owner/tree-sitter-tag", revision: "v1.2.0" }],
  ["lab", { url: "https://gitlab.com/owner/tree-sitter-lab", revision: SHA }],
  ["moved", { url: "https://gitlab.com/owner/tree-sitter-moved", revision: "main" }],
  ["done", { url: "https://github.com/owner/tree-sitter-done", revision: SHA }],
]);
const io = {
  commit: async () => "b".repeat(40),
  raw: async (_repo: string, _revision: string, path: string) => (path === "sub/queries/tags.scm" || path === "queries/tags.scm" ? Buffer.from("(x) @y") : null),
};
const run = (ids: string[]) => pinEntries({ catalog: new Map([...catalog].filter(([id]) => ids.includes(id))), installedIds: new Set(["done"]), io, log: () => {}, gaps: [] });

test("a buildable grammar is pinned to a commit, with its subfolder, generate flag and queries", async () => {
  const [entry] = await run(["zzz"]);
  assert.deepEqual(entry!.source, { repo: "https://github.com/owner/tree-sitter-zzz", revision: SHA, location: "sub", generate: true });
  assert.equal(entry!.version, SHA);
  assert.deepEqual(entry!.queries[0], { name: "tags", path: `zzz/${SHA}/tags.scm`, sha256: sha256(Buffer.from("(x) @y")), upstream: { repo: "https://github.com/owner/tree-sitter-zzz", revision: SHA, path: "sub/queries/tags.scm" } });
});

test("a tag is resolved to its commit on github, a gitlab pin is kept as it is and a moving reference there is left out", async () => {
  const gaps: string[] = [];
  const entries = await pinEntries({ catalog, installedIds: new Set(["done"]), io, log: () => {}, gaps });
  assert.deepEqual(entries.map((entry) => [entry.id, entry.version]).sort(), [["lab", SHA], ["tag", "b".repeat(40)], ["zzz", SHA]]);
  assert.deepEqual(entries.find((entry) => entry.id === "lab")!.queries[0]!.upstream, { repo: "https://gitlab.com/owner/tree-sitter-lab", revision: SHA, path: "queries/tags.scm" });
  assert.match(gaps.join("\n"), /moved: .* main, which is not a commit/);
  assert.ok(!entries.some((entry) => entry.id === "done"));
});

test("a published entry must be pinned to a commit, hosted on github and not also installable", () => {
  const entry = { id: "zzz", version: SHA, source: { repo: "https://github.com/owner/tree-sitter-zzz", revision: SHA }, queries: [] };
  assert.deepEqual(pinsFileProblems({ published: { grammars: [entry] }, installedIds: new Set() }), []);
  assert.match(pinsFileProblems({ published: { grammars: [{ ...entry, version: "v1" }] }, installedIds: new Set() }).join("\n"), /not pinned to a commit/);
  assert.match(pinsFileProblems({ published: { grammars: [entry] }, installedIds: new Set(["zzz"]) }).join("\n"), /also an installable grammar/);
  const foreign = { ...entry, queries: [{ name: "tags", path: `zzz/${SHA}/tags.scm`, sha256: "c".repeat(64), upstream: { repo: "https://github.com/evil/tree-sitter-zzz", revision: SHA, path: "queries/tags.scm" } }] };
  assert.match(pinsFileProblems({ published: { grammars: [foreign] }, installedIds: new Set() }).join("\n"), /does not come from its repository/);
});
