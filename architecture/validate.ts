import { entryFiles, readYaml, schemaCheck } from "../lib.ts";
import { catalogShape } from "./shapes.ts";
import { awsCoverage } from "./coverage-aws.ts";

type Check = (name: string, value: unknown, label: string) => string[];
type File = { path: string; entry: unknown };

export const architectureCheck = (): Check => (name, value, label) => schemaCheck("architecture/schema.json", name)(value, label);

export function architectureProblems(files: File[], check = architectureCheck()) {
  const problems: string[] = [];
  const mapped = new Map<string, string>();
  for (const { path, entry } of files) {
    const found = check("architectureFile", entry, path);
    problems.push(...found);
    if (found.length) continue;
    const file = catalogShape(entry, path);
    if (path !== `architecture/${file.provider}.yaml`) problems.push(`${path}: the file name must be the provider`);
    for (const type of file.types!) {
      if (!type.type.startsWith(`${file.provider}_`)) problems.push(`${path}: ${type.type} is not a ${file.provider} type`);
      if (mapped.has(type.type)) problems.push(`${path}: ${type.type} is already mapped in ${mapped.get(type.type)}`);
      mapped.set(type.type, path);
      if ((type.group_parent?.length ?? 0) > 0 !== (type.parent_ref?.length ?? 0) > 0) {
        problems.push(`${path}: ${type.type} needs group_parent and parent_ref together`);
      }
    }
  }
  for (const { path, entry } of files) {
    for (const type of catalogShape(entry, path).types ?? []) {
      for (const parent of type.group_parent ?? []) {
        if (!mapped.has(parent)) problems.push(`${path}: ${type.type} nests in ${parent}, which no file maps`);
      }
    }
  }
  return problems;
}

export const architectureFiles = () => entryFiles("architecture").map((path) => ({ path, entry: readYaml(path) }));

export function validateArchitecture({ problems }: { problems: string[] }) {
  problems.push(...architectureProblems(architectureFiles()));
  problems.push(...awsCoverage().problems);
}
