import assert from "node:assert/strict";
import test from "node:test";
import { interpreterDirProblems } from "./validate.mjs";

const python = [{ id: "python", programs: ["python3", "python"] }];
const pypi = { id: "pypi", kind: "package-manager", requires: { program: "python3" } };

test("a package manager that runs the program of an interpreter must list the dependency dirs of its environments", () => {
  assert.deepEqual(interpreterDirProblems([pypi], python), ["clients/pypi.yaml: the interpreter python runs python3 environments, so the client must list their dependency_dirs"]);
  assert.deepEqual(interpreterDirProblems([{ ...pypi, dependency_dirs: [".venv"] }], python), []);
  assert.deepEqual(interpreterDirProblems([{ id: "npm", kind: "package-manager", requires: { program: "npm" } }], python), []);
});
