import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib.mjs";

export const AZURE_PROVIDER = { source: "hashicorp/azurerm", version: "5.15.0", docs_tag: "v5.15.0", licence: "MPL-2.0" };
export const AZURE_SNAPSHOT = "architecture/azure-input.json";

const REF_NAME = /_(ids?|names?)$/;
const SHOW_CANDIDATES = [
  "address_space", "address_prefixes", "address_prefix", "sku.name", "sku_name", "sku", "size", "vm_size", "default_node_pool.vm_size",
  "default_node_pool.node_count", "kubernetes_version", "account_tier", "account_replication_type", "kind", "tier", "version", "os_type",
  "direction", "access", "protocol", "priority", "destination_port_range", "ttl", "allocation_method", "capacity", "zones", "location",
];
const NESTED_SHOW = new Set(["sku", "default_node_pool"]);

const isWritable = (attribute) => attribute.required || attribute.optional;
const isString = (type) => type === "string" || (Array.isArray(type) && ["list", "set"].includes(type[0]) && type[1] === "string");
const isScalar = (type) => ["string", "number", "bool"].includes(type) || isString(type);

function walk(block, prefix, depth, visit) {
  for (const [name, attribute] of Object.entries(block.attributes ?? {})) visit(prefix ? `${prefix}.${name}` : name, attribute, prefix);
  if (depth === 0) return;
  for (const [name, nested] of Object.entries(block.block_types ?? {})) {
    if (name !== "timeouts") walk(nested.block, prefix ? `${prefix}.${name}` : name, depth - 1, visit);
  }
}

export function snapshotOf(schema, docs) {
  const resources = Object.values(schema.provider_schemas)[0].resource_schemas;
  const types = {};
  for (const name of Object.keys(resources).sort()) {
    const refs = [];
    const shows = new Map();
    walk(resources[name].block, "", 3, (path, attribute, prefix) => {
      if (!isWritable(attribute) || attribute.sensitive) return;
      const leaf = path.split(".").pop();
      if (REF_NAME.test(leaf) && !/_wo(_version)?$/.test(leaf) && isString(attribute.type)) refs.push(path);
      if ((!prefix || NESTED_SHOW.has(prefix)) && SHOW_CANDIDATES.includes(path) && isScalar(attribute.type)) shows.set(path, true);
    });
    types[name] = { c: docs[name].subcategory ?? "", d: docs[name].description, r: refs, s: SHOW_CANDIDATES.filter((path) => shows.has(path)) };
  }
  return { provider: AZURE_PROVIDER, types };
}

export const snapshotText = (snapshot) =>
  `{"provider":${JSON.stringify(snapshot.provider)},"types":{\n${Object.entries(snapshot.types).map(([name, value]) => `${JSON.stringify(name)}:${JSON.stringify(value)}`).join(",\n")}\n}}\n`;

export const readSnapshot = () => JSON.parse(readFileSync(join(ROOT, AZURE_SNAPSHOT), "utf8"));

async function docsOf(names) {
  const base = `https://raw.githubusercontent.com/hashicorp/terraform-provider-azurerm/${AZURE_PROVIDER.docs_tag}/website/docs/r`;
  const docs = {};
  const queue = [...names];
  await Promise.all(Array.from({ length: 16 }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) {
      const response = await fetch(`${base}/${name.replace(/^azurerm_/, "")}.html.markdown`);
      if (!response.ok) throw new Error(`${name}: docs answered ${response.status}`);
      const front = (await response.text()).split("---")[1] ?? "";
      const subcategory = front.match(/^subcategory:\s*"?(.*?)"?\s*$/m)?.[1];
      const description = front.match(/description:\s*\|-?\n([\s\S]*?)(?:\n\S|$)/)?.[1]?.trim().replace(/\s*\n\s*/g, " ") ?? front.match(/^description:\s*"?(.*?)"?\s*$/m)?.[1];
      if (!description) throw new Error(`${name}: docs carry no description`);
      docs[name] = { subcategory, description };
    }
  }));
  return docs;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const schemaPath = process.argv[2];
  if (!schemaPath) throw new Error("usage: node architecture/snapshot-azure.mjs <tofu providers schema -json output>");
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  const names = Object.keys(Object.values(schema.provider_schemas)[0].resource_schemas);
  writeFileSync(join(ROOT, AZURE_SNAPSHOT), snapshotText(snapshotOf(schema, await docsOf(names))));
}
