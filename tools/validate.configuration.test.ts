import assert from "node:assert/strict";
import test from "node:test";
import { configurationProblems, fenceProblems } from "./validate.ts";

const complete = { comments: { lineComment: "#" }, brackets: [["(", ")"]], autoClosingPairs: [{ open: "(", close: ")" }], surroundingPairs: [{ open: "(", close: ")" }], indent: { unit: "  " } };

test("every language must state every required field, not applicable counts as stated and an absent indent is allowed", () => {
  const { indent, ...withoutIndent } = complete;
  const rows = [
    { id: "a", configuration: { ...withoutIndent, comments: { not_applicable: "no comments" } } },
    { id: "b", configuration: { comments: { lineComment: "#" } } },
    { id: "c" },
  ];
  const problems = configurationProblems(rows);
  assert.equal(problems.length, 2);
  assert.match(problems[0]!, /b lacks brackets, autoClosingPairs, surroundingPairs/);
});

test("a fence name belongs to one language and every language lists its own id", () => {
  const problems = fenceProblems([{ id: "cpp", fence_names: ["cpp", "c++"] }, { id: "c", fence_names: ["c", "c++"] }, { id: "x", fence_names: ["y"] }]);
  assert.equal(problems.length, 2);
});
