import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONTAINERS, FACT_NAMES, IAM_BASE_ATTRS, IAM_FACTS, IAM_SUFFIX, PROVIDER_VERSION } from "./google.rules.mjs";

const REF_NAMES = new Set(CONTAINERS.flatMap((container) => container.aliases));
const MAX_DEPTH = 4;

const settable = (attribute) => attribute.required || attribute.optional;

function walk(block, prefix, depth, visit) {
  for (const [name, attribute] of Object.entries(block.attributes ?? {})) {
    visit(`${prefix}${name}`, attribute);
    if (attribute.nested_type && depth < MAX_DEPTH) walk(attribute.nested_type, `${prefix}${name}.`, depth + 1, visit);
  }
  if (depth >= MAX_DEPTH) return;
  for (const [name, nested] of Object.entries(block.block_types ?? {})) walk(nested.block, `${prefix}${name}.`, depth + 1, visit);
}

export function docsByType(docsDir) {
  const found = new Map();
  for (const file of readdirSync(docsDir).sort()) {
    const text = readFileSync(join(docsDir, file), "utf8");
    const front = text.match(/^---\n([\s\S]*?)\n---/m)?.[1] ?? "";
    const description = front.match(/description: \|?-?\s*\n?([\s\S]*?)(?:\n[a-z_]+:|$)/)?.[1]?.replace(/^["']|["']$/g, "").replace(/\s+/g, " ").trim();
    const subcategory = front.match(/subcategory: "(.*)"/)?.[1];
    for (const [, type] of text.matchAll(/^# (google_[a-z0-9_]+)/gm)) if (!found.has(type)) found.set(type, { description, subcategory });
  }
  return found;
}

export function snapshotOf(schema, docs) {
  const resources = Object.values(schema.provider_schemas)[0].resource_schemas;
  const types = {};
  for (const type of Object.keys(resources).sort()) {
    const block = resources[type].block;
    const refs = [];
    walk(block, "", 1, (path, attribute) => {
      if (settable(attribute) && attribute.type === "string" && REF_NAMES.has(path.split(".").pop())) refs.push(path);
    });
    const top = Object.entries(block.attributes ?? {}).filter(([, attribute]) => settable(attribute)).map(([name]) => name);
    const iam = IAM_SUFFIX.test(type);
    const entry = { sub: docs.get(type)?.subcategory ?? null, desc: docs.get(type)?.description ?? null };
    if (refs.length) entry.refs = refs;
    const facts = (iam ? IAM_FACTS : FACT_NAMES).filter((name) => top.includes(name));
    if (facts.length) entry.facts = facts;
    if (iam) entry.attrs = top.filter((name) => !IAM_BASE_ATTRS.has(name) || name === "project");
    types[type] = entry;
  }
  return { provider_version: PROVIDER_VERSION, types };
}

export const snapshotText = ({ provider_version, types }) =>
  `{"provider_version":${JSON.stringify(provider_version)},"types":{\n${Object.entries(types).map(([type, entry]) => `${JSON.stringify(type)}:${JSON.stringify(entry)}`).join(",\n")}\n}}\n`;

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [schemaPath, docsDir, out] = process.argv.slice(2);
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  const version = Object.values(schema.provider_schemas)[0].provider?.version;
  const text = snapshotText(snapshotOf(schema, docsByType(docsDir)));
  writeFileSync(out, text);
  console.log(`${Object.keys(JSON.parse(text).types).length} types, ${text.length} bytes${version ? `, provider schema version ${version}` : ""}`);
}
