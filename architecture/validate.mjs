import { entryFiles, readYaml, schemaCheck } from "../lib.mjs";
import { awsCoverage } from "./coverage-aws.mjs";

export const architectureCheck = () => (name, value, label) => schemaCheck("architecture/schema.json", name)(value, label);

export function architectureProblems(files, check = architectureCheck()) {
  const problems = [];
  const mapped = new Map();
  for (const { path, entry } of files) {
    const found = check("architectureFile", entry, path);
    problems.push(...found);
    if (found.length) continue;
    if (path !== `architecture/${entry.provider}.yaml`) problems.push(`${path}: the file name must be the provider`);
    for (const type of entry.types) {
      if (!type.type.startsWith(`${entry.provider}_`)) problems.push(`${path}: ${type.type} is not a ${entry.provider} type`);
      if (mapped.has(type.type)) problems.push(`${path}: ${type.type} is already mapped in ${mapped.get(type.type)}`);
      mapped.set(type.type, path);
      if ((type.group_parent?.length ?? 0) > 0 !== (type.parent_ref?.length ?? 0) > 0) {
        problems.push(`${path}: ${type.type} needs group_parent and parent_ref together`);
      }
    }
  }
  for (const { path, entry } of files) {
    for (const type of entry.types ?? []) {
      for (const parent of type.group_parent ?? []) {
        if (!mapped.has(parent)) problems.push(`${path}: ${type.type} nests in ${parent}, which no file maps`);
      }
    }
  }
  return problems;
}

export const architectureFiles = () => entryFiles("architecture").map((path) => ({ path, entry: readYaml(path) }));

export function validateArchitecture({ problems }) {
  problems.push(...architectureProblems(architectureFiles()));
  problems.push(...awsCoverage().problems);
}
