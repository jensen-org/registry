import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, readYaml } from "../lib.mjs";
import { AWS_FILE, awsYamlText, readSnapshot } from "./generate-aws.mjs";

export function awsCoverage(snapshot = readSnapshot(), entry = readYaml(AWS_FILE), text = readFileSync(join(ROOT, AWS_FILE), "utf8")) {
  const problems = [];
  const provider = new Map(snapshot.types.map((type) => [type.t, type]));
  const mapped = new Set(entry.types.map((type) => type.type));
  for (const type of provider.keys()) if (!mapped.has(type)) problems.push(`${AWS_FILE}: ${type} is in aws ${snapshot.provider_version} but not mapped`);
  for (const type of mapped) if (!provider.has(type)) problems.push(`${AWS_FILE}: ${type} is not an aws ${snapshot.provider_version} resource type`);
  for (const type of entry.types) {
    const known = provider.get(type.type)?.a ?? [];
    for (const attribute of type.parent_ref ?? []) if (!known.includes(attribute)) problems.push(`${AWS_FILE}: ${type.type} nests through ${attribute}, which its docs do not list`);
  }
  if (text !== awsYamlText(snapshot)) problems.push(`${AWS_FILE} differs from what generate-aws.mjs produces, run node architecture/generate-aws.mjs`);
  const counts = {
    provider_types: provider.size,
    mapped: entry.types.filter((type) => provider.has(type.type)).length,
    with_containment: entry.types.filter((type) => type.group_parent?.length).length,
    containers: entry.types.filter((type) => type.group_level).length,
    compact: entry.types.filter((type) => type.compact).length,
  };
  return { problems, counts };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { problems, counts } = awsCoverage();
  console.log(JSON.stringify({ aws: counts }));
  if (problems.length) {
    console.error(problems.slice(0, 50).join("\n"));
    process.exit(1);
  }
}
