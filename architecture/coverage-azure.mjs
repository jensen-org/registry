import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, readYaml } from "../lib.mjs";
import { AZURE_FILE, azureText, generate } from "./generate-azure.mjs";
import { readSnapshot } from "./snapshot-azure.mjs";

export function azureCoverage() {
  const provider = new Set(Object.keys(readSnapshot().types));
  const types = readYaml(AZURE_FILE).types;
  const mapped = new Set(types.map((row) => row.type));
  const problems = [];
  for (const type of provider) if (!mapped.has(type)) problems.push(`${type} is in the provider and not in ${AZURE_FILE}`);
  for (const type of mapped) if (!provider.has(type)) problems.push(`${type} is in ${AZURE_FILE} and not in the provider snapshot`);
  if (readFileSync(join(ROOT, AZURE_FILE), "utf8") !== azureText(generate())) problems.push(`${AZURE_FILE} differs from what generate-azure.mjs produces`);
  const counts = {
    provider: provider.size,
    mapped: mapped.size,
    withContainment: types.filter((row) => row.group_parent?.length).length,
    compact: types.filter((row) => row.compact).length,
  };
  return { counts, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { counts, problems } = azureCoverage();
  console.log(JSON.stringify(counts));
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
}
