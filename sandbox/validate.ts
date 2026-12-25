import { entryFiles, matches, readYaml, record, schemaCheck } from "../lib.ts";

export const POLICIES_FILE = "sandbox/policies.yaml";

type Entry = { id: string; write?: string[]; read?: string[]; domains?: string[]; markers?: string[] };
type Policies = { harnesses: Entry[]; toolchains: Entry[] };

const duplicates = (label: string, names: string[]) => {
  const seen = new Set<string>();
  return names.filter((name) => seen.has(name) || !seen.add(name)).map((name) => `${POLICIES_FILE}: ${label} ${name} appears twice`);
};

const unsorted = (label: string, id: string, values: string[]) =>
  values.length > 1 && values.some((value, index) => index > 0 && values[index - 1]! > value) ? [`${POLICIES_FILE}: ${label} ${id} is not sorted`] : [];

export function policyProblems(policies: Policies, runtimeIds: Set<string>) {
  const problems = [...duplicates("harness", policies.harnesses.map((entry) => entry.id)), ...duplicates("toolchain", policies.toolchains.map((entry) => entry.id))];
  problems.push(...unsorted("harnesses", "ids", policies.harnesses.map((entry) => entry.id)), ...unsorted("toolchains", "ids", policies.toolchains.map((entry) => entry.id)));
  for (const harness of policies.harnesses) {
    if (!runtimeIds.has(harness.id)) problems.push(`${POLICIES_FILE}: harness ${harness.id} names no runtime in runtimes/`);
  }
  for (const [label, list] of [["harness", policies.harnesses], ["toolchain", policies.toolchains]] as const) {
    for (const entry of list) {
      for (const key of ["write", "read", "domains", "markers"] as const) {
        if (entry[key]) problems.push(...unsorted(`${label} ${key}`, entry.id, entry[key]));
      }
    }
  }
  return problems;
}

export function validateSandbox({ problems }: { problems: string[] }) {
  const value = readYaml(POLICIES_FILE);
  if (!matches("sandbox/schema/policies.json", value)) {
    problems.push(...schemaCheck("sandbox/schema/policies.json")(value, POLICIES_FILE));
    return;
  }
  const runtimeIds = new Set(entryFiles("runtimes").map((path) => String(record(readYaml(path), path).id)));
  problems.push(...policyProblems(value, runtimeIds));
}
