import assert from "node:assert/strict";
import { test } from "node:test";
import { footprintProblems } from "./footprint.ts";

test("no generator output is tracked and the tracked data stays under its budget", () => {
  assert.deepEqual(footprintProblems(), []);
});
