import { fileURLToPath } from "node:url";
import { readYaml } from "../lib.ts";
import { catalogShape } from "./shapes.ts";
import { generate, loadInput } from "./generate-google.ts";

export function coverageOf(input = loadInput(), file = catalogShape(readYaml("architecture/google.yaml"), "architecture/google.yaml")) {
  const rows = file.types!;
  const provider = Object.keys(input.types);
  const mapped = rows.map((entry) => entry.type);
  const problems = [
    ...provider.filter((type) => !mapped.includes(type)).map((type) => `${type} is in the provider but not in google.yaml`),
    ...mapped.filter((type) => !(type in input.types)).map((type) => `${type} is in google.yaml but not in provider ${input.provider_version}`),
  ];
  const regenerated = JSON.stringify(generate(input));
  if (regenerated !== JSON.stringify(rows)) problems.push("google.yaml differs from what generate-google.ts produces, run the generator");
  const counts = {
    provider: provider.length,
    mapped: mapped.length,
    containment: rows.filter((entry) => entry.group_parent?.length).length,
    containers: rows.filter((entry) => entry.group_level).length,
    compact: rows.filter((entry) => entry.compact).length,
  };
  return { problems, counts };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { problems, counts } = coverageOf();
  console.log(`google ${loadInput().provider_version}: ${Object.entries(counts).map(([name, value]) => `${name} ${value}`).join(", ")}`);
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
}
