import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, parseJson } from "../lib.ts";
import { azureSnapshotShape, providerSchemaShape } from "./shapes.ts";
import type { Attribute, AzureSnapshot, Block, ProviderSchema } from "../interfaces/architecture.ts";

export const AZURE_PROVIDER = { source: "hashicorp/azurerm", version: "5.15.0", docs_tag: "v5.15.0", licence: "MPL-2.0" };
export const AZURE_SNAPSHOT = "architecture/azure-input.json";

const REF_NAME = /_(ids?|names?)$/;
const SHOW_CANDIDATES = [
  "address_space", "address_prefixes", "address_prefix", "sku.name", "sku_name", "sku", "size", "vm_size", "default_node_pool.vm_size",
  "default_node_pool.node_count", "kubernetes_version", "account_tier", "account_replication_type", "kind", "tier", "version", "os_type",
  "direction", "access", "protocol", "priority", "destination_port_range", "ttl", "allocation_method", "capacity", "zones", "location",
];
const NESTED_SHOW = new Set(["sku", "default_node_pool"]);

const isWritable = (attribute: Attribute) => attribute.required || attribute.optional;
const isString = (type: unknown) => type === "string" || (Array.isArray(type) && (type[0] === "list" || type[0] === "set") && type[1] === "string");
const isScalar = (type: unknown) => (typeof type === "string" && ["string", "number", "bool"].includes(type)) || isString(type);

type Docs = Partial<Record<string, { subcategory?: string | undefined; description: string }>>;

function walk(block: Block, prefix: string, depth: number, visit: (path: string, attribute: Attribute, prefix: string) => void) {
  for (const [name, attribute] of Object.entries(block.attributes ?? {})) visit(prefix ? `${prefix}.${name}` : name, attribute, prefix);
  if (depth === 0) return;
  for (const [name, nested] of Object.entries(block.block_types ?? {})) {
    if (name !== "timeouts") walk(nested.block, prefix ? `${prefix}.${name}` : name, depth - 1, visit);
  }
}

export function snapshotOf(schema: ProviderSchema, docs: Docs) {
  const resources = Object.values(schema.provider_schemas)[0]!.resource_schemas;
  const types: AzureSnapshot["types"] = {};
  for (const name of Object.keys(resources).sort()) {
    const refs: string[] = [];
    const shows = new Set<string>();
    walk(resources[name]!.block, "", 3, (path, attribute, prefix) => {
      if (!isWritable(attribute) || attribute.sensitive) return;
      const leaf = path.split(".").pop()!;
      if (REF_NAME.test(leaf) && !/_wo(_version)?$/.test(leaf) && isString(attribute.type)) refs.push(path);
      if ((!prefix || NESTED_SHOW.has(prefix)) && SHOW_CANDIDATES.includes(path) && isScalar(attribute.type)) shows.add(path);
    });
    types[name] = { c: docs[name]!.subcategory ?? "", d: docs[name]!.description, r: refs, s: SHOW_CANDIDATES.filter((path) => shows.has(path)) };
  }
  return { provider: AZURE_PROVIDER, types };
}

export const snapshotText = (snapshot: { provider: object; types: object }) =>
  `{"provider":${JSON.stringify(snapshot.provider)},"types":{\n${Object.entries(snapshot.types).map(([name, value]) => `${JSON.stringify(name)}:${JSON.stringify(value)}`).join(",\n")}\n}}\n`;

export const readSnapshot = () => azureSnapshotShape(parseJson(readFileSync(join(ROOT, AZURE_SNAPSHOT), "utf8")), AZURE_SNAPSHOT);

async function docsOf(names: string[]) {
  const base = `https://raw.githubusercontent.com/hashicorp/terraform-provider-azurerm/${AZURE_PROVIDER.docs_tag}/website/docs/r`;
  const docs: Docs = {};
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
  if (!schemaPath) throw new Error("usage: node architecture/snapshot-azure.ts <tofu providers schema -json output>");
  const schema = providerSchemaShape(parseJson(readFileSync(schemaPath, "utf8")), schemaPath);
  const names = Object.keys(Object.values(schema.provider_schemas)[0]!.resource_schemas);
  writeFileSync(join(ROOT, AZURE_SNAPSHOT), snapshotText(snapshotOf(schema, await docsOf(names))));
}
