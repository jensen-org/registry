import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { ROOT, entryFiles, readYaml } from "../lib.mjs";

export const POLICIES_FILE = "sandbox/policies.yaml";

const duplicates = (label, names) => {
  const seen = new Set();
  return names.filter((name) => seen.has(name) || !seen.add(name)).map((name) => `${POLICIES_FILE}: ${label} ${name} appears twice`);
};

const unsorted = (label, id, values) =>
  values.length > 1 && values.some((value, index) => index > 0 && values[index - 1] > value) ? [`${POLICIES_FILE}: ${label} ${id} is not sorted`] : [];

export function policyProblems(policies, runtimeIds) {
  const problems = [...duplicates("harness", policies.harnesses.map((entry) => entry.id)), ...duplicates("toolchain", policies.toolchains.map((entry) => entry.id))];
  problems.push(...unsorted("harnesses", "ids", policies.harnesses.map((entry) => entry.id)), ...unsorted("toolchains", "ids", policies.toolchains.map((entry) => entry.id)));
  for (const harness of policies.harnesses) {
    if (!runtimeIds.has(harness.id)) problems.push(`${POLICIES_FILE}: harness ${harness.id} names no runtime in runtimes/`);
  }
  for (const [label, list] of [["harness", policies.harnesses], ["toolchain", policies.toolchains]]) {
    for (const entry of list) {
      for (const key of ["write", "read", "domains", "markers"]) {
        if (entry[key]) problems.push(...unsorted(`${label} ${key}`, entry.id, entry[key]));
      }
    }
  }
  return problems;
}

export function validateSandbox({ problems }) {
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
  const validate = ajv.compile(JSON.parse(readFileSync(join(ROOT, "sandbox/schema/policies.json"), "utf8")));
  const value = readYaml(POLICIES_FILE);
  if (!validate(value)) {
    for (const error of validate.errors.slice(0, 20)) problems.push(`${POLICIES_FILE}: ${error.instancePath || "/"} ${error.message}`);
    return;
  }
  const runtimeIds = new Set(entryFiles("runtimes").map((path) => readYaml(path).id));
  problems.push(...policyProblems(value, runtimeIds));
}
