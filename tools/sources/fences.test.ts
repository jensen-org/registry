import assert from "node:assert/strict";
import test from "node:test";
import { fenceTable } from "./fences.ts";

const row = (id: string, extra: { aliases?: string[] } = {}) => ({ id, language_id: id, ...extra });

test("an id always names its own language, so a joined alias of another language yields to it", () => {
  const table = fenceTable([row("json", { aliases: ["jsonc"] }), row("jsonc")], new Map());
  assert.deepEqual(table.names.get("json"), ["json"]);
  assert.equal(table.collisions.length, 0);
  assert.equal(table.shadowed.length, 1);
});

test("a name that two languages claim without owning it is a collision", () => {
  const table = fenceTable([row("a", { aliases: ["x"] }), row("b", { aliases: ["x"] })], new Map([["a", ["C++"]]]));
  assert.deepEqual(table.collisions, ["x: a, b"]);
  assert.ok(table.names.get("a")!.includes("c++"));
});

test("a name with a space cannot be a fence name because the info string is cut at whitespace", () => {
  const table = fenceTable([row("a", { aliases: ["two words"] })], new Map([["a", ["Gentoo Ebuild", "ebuild"]]]));
  assert.deepEqual(table.names.get("a"), ["a", "ebuild"]);
});
