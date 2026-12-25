import assert from "node:assert/strict";
import test from "node:test";
import { helixLanguageFor, helixScopes, ownHighlights, unresolvedCaptures, withUnavailable } from "./vendor.ts";

const themes = ["- `keyword`", "  - `control`", "    - `import`", "- `punctuation`", "  - `bracket`"].join("\n");

test("nested theme bullets become dotted scopes", () => {
  assert.deepEqual([...helixScopes(themes)].sort(), ["keyword", "keyword.control", "keyword.control.import", "punctuation", "punctuation.bracket"]);
});

test("a capture resolves by its longest documented prefix and local and underscore names are skipped", () => {
  const scopes = helixScopes(themes);
  const text = "(a) @keyword.control.import.weird (b) @punctuation.bracket (c) @_hidden (d) @local.scope (e) @property (f) @identifier";
  assert.deepEqual(unresolvedCaptures(text, scopes), ["identifier", "property"]);
});

test("the language named like the grammar is chosen, else the only one with a query, else the gap is reported", () => {
  const rows = [{ id: "javascript", grammar: "javascript" }, { id: "jsx", grammar: "javascript" }, { id: "a", grammar: "g" }, { id: "b", grammar: "g" }];
  assert.deepEqual(helixLanguageFor("javascript", rows, () => true), { id: "javascript" });
  assert.deepEqual(helixLanguageFor("g", rows, (id) => id === "b"), { id: "b" });
  assert.deepEqual(helixLanguageFor("g", rows, () => true), { ambiguous: ["a", "b"] });
});

test("a grammar with no highlights query carries the typed marker and one with a query does not", () => {
  const bare = withUnavailable({ id: "abl", queries: [] });
  assert.deepEqual(bare.unavailable!.map(({ name, cause }) => ({ name, cause })), [{ name: "highlights", cause: "no_upstream_query" }]);
  assert.equal(withUnavailable({ id: "c", queries: [{ name: "highlights" }], unavailable: bare.unavailable }).unavailable, undefined);
});

const source = { repo: "https://github.com/a/b", revision: "a".repeat(40) };
const filesOf = (files: Record<string, string>) => ({ raw: async (_repo: string, _revision: string, path: string) => (files[path] === undefined ? null : Buffer.from(files[path])) });
const ownOf = (files: Record<string, string>, extra: { gaps?: string[] } = {}) => ownHighlights({ grammar: { id: "x" }, source, gaps: [], io: filesOf(files), ...extra });

test("the highlights files tree-sitter.json declares are joined in order and listed", async () => {
  const config = JSON.stringify({ grammars: [{ name: "x", highlights: ["q/a.scm", "q/b.scm"] }] });
  const found = await ownOf({ "tree-sitter.json": config, "q/a.scm": "(a) @b", "q/b.scm": "(c) @d", "queries/highlights.scm": "(e) @f" });
  assert.deepEqual(found!.paths, ["q/a.scm", "q/b.scm"]);
});

test("a grammar that declares nothing is read at queries/highlights.scm and one without it has none", async () => {
  assert.deepEqual((await ownOf({ "queries/highlights.scm": "(a) @b" }))!.paths, ["queries/highlights.scm"]);
  assert.equal(await ownOf({}), undefined);
});

test("a declared file the repository lacks is reported, and one that exists only inside the grammar folder is read and reported", async () => {
  const gaps: string[] = [];
  const config = JSON.stringify({ grammars: [{ name: "x", path: "g", highlights: "queries/highlights.scm" }] });
  assert.equal(await ownOf({ "tree-sitter.json": config }, { gaps }), undefined);
  assert.equal(gaps.length, 1);
  assert.deepEqual((await ownOf({ "tree-sitter.json": config, "g/queries/highlights.scm": "(a) @b" }, { gaps }))!.paths, ["g/queries/highlights.scm"]);
  assert.equal(gaps.length, 2);
});

test("a rejected highlights query keeps its reason on the entry", () => {
  const unavailable = [{ name: "highlights" as const, cause: "invalid_upstream_query" as const, detail: "x" }];
  assert.deepEqual(withUnavailable({ id: "c", queries: [], unavailable }).unavailable, unavailable);
});

test("a rejected indents query keeps its typed marker next to a hosted highlights query", () => {
  const unavailable = [{ name: "indents" as const, cause: "invalid_upstream_query" as const, detail: "helix: Bad node name 'end_tag'" }];
  assert.deepEqual(withUnavailable({ id: "xml", queries: [{ name: "highlights" }], unavailable }).unavailable, unavailable);
});
