import assert from "node:assert/strict";
import test from "node:test";
import { configurationProblems, fenceProblems } from "./validate.mjs";

const complete = { comments: { lineComment: "#" }, brackets: [["(", ")"]], autoClosingPairs: [{ open: "(", close: ")" }], surroundingPairs: [{ open: "(", close: ")" }], indent: { unit: "  " } };

test("a language with a catalog grammar must state every required field, not applicable counts as stated", () => {
  const grammars = new Set(["a", "b"]);
  const rows = [
    { id: "a", grammar: "a", configuration: { ...complete, comments: { not_applicable: "no comments" } } },
    { id: "b", grammar: "b", configuration: { comments: { lineComment: "#" } } },
    { id: "c", grammar: "c" },
  ];
  const problems = configurationProblems(rows, grammars);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /b has a catalog grammar and lacks brackets, autoClosingPairs, surroundingPairs, indent/);
});

test("a fence name belongs to one language and every language lists its own id", () => {
  const problems = fenceProblems([{ id: "cpp", fence_names: ["cpp", "c++"] }, { id: "c", fence_names: ["c", "c++"] }, { id: "x", fence_names: ["y"] }]);
  assert.equal(problems.length, 2);
});
