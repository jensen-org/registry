import assert from "node:assert/strict";
import test from "node:test";
import { policyProblems } from "./validate.mjs";

const policies = (harnesses, toolchains = []) => ({ harnesses, toolchains });

test("a harness that names no runtime, a repeated id and an unsorted list are each reported", () => {
  const problems = policyProblems(
    policies([
      { id: "claude", write: [], domains: ["b.example.com", "a.example.com"], source: "https://example.com" },
      { id: "claude", write: [], domains: [], source: "https://example.com" },
      { id: "ghost", write: [], domains: [], source: "https://example.com" },
    ]),
    new Set(["claude"]),
  );
  assert.ok(problems.some((problem) => problem.includes("claude appears twice")));
  assert.ok(problems.some((problem) => problem.includes("harness ghost names no runtime")));
  assert.ok(problems.some((problem) => problem.includes("harness domains claude is not sorted")));
});
