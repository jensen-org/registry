import assert from "node:assert/strict";
import test from "node:test";
import { flattenedQuery } from "./editorqueries.ts";

const tree = (entries: Record<string, string>) => new Map(Object.entries(entries).map(([path, text]) => [`runtime/queries/${path}.scm`, Buffer.from(text)]));

test("parents are written first, the inherits line is dropped, and a diamond is written once", () => {
  const files = tree({ "a/highlights": "; inherits: b,c\n(a) @x", "b/highlights": "; inherits: d\n(b) @x", "c/highlights": "; inherits: d\n(c) @x", "d/highlights": "(d) @x" });
  const found = flattenedQuery(files, "a", "highlights");
  assert.equal(found!.text, "(d) @x\n\n(b) @x\n\n(c) @x\n\n(a) @x\n");
  assert.equal(found!.missing.length, 0);
});

test("a parent without the file is reported and read as empty, an optional one is not reported", () => {
  const files = tree({ "a/indents": "; inherits: gone,maybe?\n(a) @indent" });
  const found = flattenedQuery(files, "a", "indents");
  assert.equal(found!.text, "(a) @indent\n");
  assert.equal(found!.missing.length, 1);
  assert.match(found!.missing[0]!, /gone/);
  assert.equal(flattenedQuery(files, "none", "indents"), undefined);
});
