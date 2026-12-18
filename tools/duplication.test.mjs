import assert from "node:assert/strict";
import { test } from "node:test";
import { duplicationProblems, repeatedBlocks } from "./duplication.mjs";

test("a block repeated across entries counts its extra copies and scalars never count", () => {
  const counts = repeatedBlocks({ formatters: [{ id: "a", args: ["-"], stdin: true }, { id: "b", args: ["-"], stdin: true }, { id: "c", args: ["-"] }] });
  assert.deepEqual(counts, { "formatters.args": 2 });
});

test("a count above the list fails and a count below it asks for the list to shrink", () => {
  assert.equal(duplicationProblems({ "a.b": 3 }, { "a.b": 2 }).length, 1);
  assert.equal(duplicationProblems({ "a.b": 1 }, { "a.b": 2 }).length, 1);
  assert.equal(duplicationProblems({ "a.b": 2 }, { "a.b": 2 }).length, 0);
});
