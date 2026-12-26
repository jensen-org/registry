import assert from "node:assert/strict";
import test from "node:test";
import { policyProblems } from "./validate.ts";

type Entry = Parameters<typeof policyProblems>[0]["harnesses"][number] & { source: string };
const policies = (harnesses: Entry[], toolchains: Entry[] = []) => ({ harnesses, toolchains });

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
