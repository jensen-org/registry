import { fileURLToPath } from "node:url";
import { readYaml } from "../lib.mjs";
import { generate, loadInput } from "./generate-google.mjs";

export function coverageOf(input = loadInput(), file = readYaml("architecture/google.yaml")) {
  const provider = Object.keys(input.types);
  const mapped = file.types.map((entry) => entry.type);
  const problems = [
    ...provider.filter((type) => !mapped.includes(type)).map((type) => `${type} is in the provider but not in google.yaml`),
    ...mapped.filter((type) => !(type in input.types)).map((type) => `${type} is in google.yaml but not in provider ${input.provider_version}`),
  ];
  const regenerated = JSON.stringify(generate(input));
  if (regenerated !== JSON.stringify(file.types)) problems.push("google.yaml differs from what generate-google.mjs produces, run the generator");
  const counts = {
    provider: provider.length,
    mapped: mapped.length,
    containment: file.types.filter((entry) => entry.group_parent?.length).length,
    containers: file.types.filter((entry) => entry.group_level).length,
    compact: file.types.filter((entry) => entry.compact).length,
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
