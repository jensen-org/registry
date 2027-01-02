import { readYaml, schemaCheck } from "../lib.ts";

export const GUARDS_FILE = "guards/guards.yaml";

export function validateGuards({ problems }: { problems: string[] }) {
  problems.push(...schemaCheck("guards/schema/guards.json")(readYaml(GUARDS_FILE), GUARDS_FILE));
}
