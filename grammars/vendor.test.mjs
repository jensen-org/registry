import assert from "node:assert/strict";
import test from "node:test";
import { helixLanguageFor, helixScopes, unresolvedCaptures, withUnavailable } from "./vendor.mjs";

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
  assert.deepEqual(bare.unavailable.map(({ name, cause }) => ({ name, cause })), [{ name: "highlights", cause: "no_upstream_query" }]);
  assert.equal(withUnavailable({ id: "c", queries: [{ name: "highlights" }], unavailable: bare.unavailable }).unavailable, undefined);
});
