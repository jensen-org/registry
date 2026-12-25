import { getBytes, github, isRecord, parseJson, record, shape, sha256, thrown } from "../../lib.ts";

export const HOIST_MIN_NODES = 6;

export const INDEX_PATH = "scripts/gen_json_schemas.lua";
export const DESCRIPTION_LIMIT = 300;

const KEPT = ["type", "default", "enum", "items", "properties", "additionalProperties", "oneOf", "anyOf", "required", "minimum", "maximum", "pattern", "format"];
const ENTRY = /^\s*([A-Za-z_][\w]*)\s*=\s*'(https:\/\/[^']+)'/;
const OVERRIDE = /^\s{2}([A-Za-z_]\w*)\s*=\s*\{\s*$/;
const FLAG = /^\s{4}(translate)\s*=\s*true/;
const PREFIX = /^\s{4}prefix\s*=\s*'([^']*)'/;

type Entry = { url: string; translate?: boolean; prefix?: string };
type Pin = { commit: string; sha256: string };
type Fetching = { fetchBytes: (url: string) => Promise<Buffer>; resolveCommit: (url: string) => Promise<string> };
type Schema = Record<string, unknown>;

const branchShape = shape({ properties: { commit: { properties: { sha: { type: "string" } }, additionalProperties: true } }, additionalProperties: true });

export function readIndex(lua: string) {
  const lines = lua.split("\n");
  const servers = new Map<string, Entry>();
  let section: string | null = null;
  let current: string | null = null;
  for (const line of lines) {
    if (/^local index = \{/.test(line)) section = "index";
    else if (/^local overrides = \{/.test(line)) section = "overrides";
    else if (/^\}/.test(line)) section = null;
    else if (section === "index") {
      const hit = ENTRY.exec(line);
      if (hit) servers.set(hit[1]!, { url: hit[2]! });
    } else if (section === "overrides") {
      const open = OVERRIDE.exec(line);
      if (open) current = open[1]!;
      else if (current && FLAG.test(line)) {
        const server = servers.get(current);
        if (server) server.translate = true;
      } else if (current && PREFIX.test(line)) {
        const server = servers.get(current);
        if (server) server.prefix = PREFIX.exec(line)![1]!;
      }
    }
  }
  if (!servers.size) throw new Error(`${INDEX_PATH} lists no servers, its format changed`);
  return servers;
}

const cut = (text: string) => {
  const flat = String(text).replace(/\s+/g, " ").trim();
  return flat.length > DESCRIPTION_LIMIT ? `${flat.slice(0, DESCRIPTION_LIMIT - 1)}…` : flat;
};

export function prune(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(prune);
  if (!isRecord(node)) return node;
  const out: Schema = {};
  const text = node.markdownDescription ?? node.description;
  if (typeof text === "string" && text) out.description = cut(text);
  for (const key of KEPT) {
    if (node[key] === undefined) continue;
    if (key === "properties") out.properties = Object.fromEntries(Object.entries(record(node.properties, "properties")).map(([name, child]): [string, unknown] => [name, prune(child)]));
    else if (key === "default" || key === "enum") out[key] = node[key];
    else out[key] = prune(node[key]);
  }
  return out;
}

const merged = (schema: Schema, existing: Schema) => ({ ...schema, ...existing, properties: { ...record(schema.properties ?? {}, "properties"), ...record(existing.properties, "properties") } });
const propertiesOf = (level: Schema) => record((level.properties ??= {}), "properties");
const emptyObject = (): Schema => ({ type: "object", properties: {} });

export function nest(properties: Record<string, unknown>) {
  const root = emptyObject();
  for (const [key, schema] of Object.entries(properties)) {
    const parts = key.split(".").filter(Boolean);
    if (!parts.length) continue;
    let level: Schema | undefined = root;
    for (const part of parts.slice(0, -1)) {
      const held = propertiesOf(level);
      // A segment naming an Object.prototype member has never been published, keeping it would change the catalog.
      if (!Object.hasOwn(held, part) && part in held) {
        level = undefined;
        break;
      }
      level = record((held[part] ??= emptyObject()), part);
      propertiesOf(level);
    }
    if (!level) continue;
    const leaf = parts.at(-1)!;
    const held = propertiesOf(level);
    const existing = held[leaf];
    held[leaf] = isRecord(existing) && existing.properties ? merged(record(schema, key), existing) : schema;
  }
  return root;
}

export function settingsSchema(document: unknown, { prefix = "", nls }: { prefix?: string | undefined; nls?: Record<string, unknown> | undefined } = {}) {
  const root = isRecord(document) ? document : undefined;
  const contributes = isRecord(root?.contributes) ? root.contributes : undefined;
  const sections = contributes?.configuration ?? (root?.properties ? root : null);
  if (!sections) throw new Error("it has no contributes.configuration and no properties");
  const properties: Record<string, unknown> = {};
  for (const section of Array.isArray(sections) ? sections : [sections]) {
    for (const [key, value] of Object.entries(record(record(section, "a configuration section").properties ?? {}, "properties"))) if (key !== "$schema") properties[`${prefix}${key}`] = nls ? localized(value, nls) : value;
  }
  if (!Object.keys(properties).length) throw new Error("it declares no settings");
  return hoistRepeats(record(prune(nest(Object.fromEntries(Object.entries(properties).map(([key, value]): [string, unknown] => [key, prune(value)])))), "settings schema"));
}

const nodeCount = (node: unknown): number => (node && typeof node === "object" ? 1 + Object.values(record(Array.isArray(node) ? { ...node } : node, "schema node")).reduce<number>((sum, child) => sum + nodeCount(child), 0) : 1);

export function hoistRepeats(schema: Schema): Schema {
  const counts = new Map<string, number>();
  const count = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const text = JSON.stringify(node);
    const seen = counts.get(text) ?? 0;
    if (nodeCount(node) >= HOIST_MIN_NODES) counts.set(text, seen + 1);
    if (!seen) for (const child of Object.values(record(Array.isArray(node) ? { ...node } : node, "schema node"))) count(child);
  };
  const top = record(schema.properties ?? {}, "properties");
  for (const child of Object.values(top)) count(child);
  const defs: Schema = {};
  const swapped = (node: object): Schema => Object.fromEntries(Object.entries(record(Array.isArray(node) ? { ...node } : node, "schema node")).map(([key, child]): [string, unknown] => [key, swap(child)]));
  const swap = (node: unknown): unknown => {
    if (!node || typeof node !== "object") return node;
    const text = JSON.stringify(node);
    if ((counts.get(text) ?? 0) > 1) {
      const name = sha256(Buffer.from(text)).slice(0, 12);
      defs[name] ??= swapped(node);
      return { $ref: `#/$defs/${name}` };
    }
    return Array.isArray(node) ? node.map(swap) : swapped(node);
  };
  const out = { ...schema, properties: swapped(top) };
  return Object.keys(defs).length ? { ...out, $defs: defs } : out;
}

export function localized(node: unknown, table: Record<string, unknown>): unknown {
  if (Array.isArray(node)) return node.map((item) => localized(item, table));
  if (!isRecord(node)) return node;
  const out: Schema = {};
  for (const [key, value] of Object.entries(node)) {
    if ((key === "description" || key === "markdownDescription") && typeof value === "string") {
      const hit = table[value.replaceAll("%", "")];
      const text = typeof hit === "string" ? hit : isRecord(hit) ? hit.message : undefined;
      if (typeof text !== "string" && /^%[^%]+%$/.test(value)) throw new Error(`${value} has no translation in the nls table`);
      out[key] = typeof text === "string" ? text : value;
    } else out[key] = localized(value, table);
  }
  return out;
}

const siblingNls = (url: string) => url.replace(/package\.json$/, "package.nls.json");

const RAW = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(?:refs\/heads\/)?([^/]+)\/(.+)$/;

export function pinnedUrl(url: string, commit: string) {
  const hit = RAW.exec(url);
  if (!hit) throw new Error(`${url} is not a raw.githubusercontent.com url`);
  return `https://raw.githubusercontent.com/${hit[1]}/${hit[2]}/${commit}/${hit[4]}`;
}

export async function headCommit(url: string) {
  const hit = RAW.exec(url);
  if (!hit) throw new Error(`${url} is not a raw.githubusercontent.com url`);
  return branchShape(await github(`/repos/${hit[1]}/${hit[2]}/branches/${encodeURIComponent(hit[3]!)}`), url).commit.sha;
}

async function download(url: string, known: Map<string, Pin>, repin: boolean, { fetchBytes, resolveCommit }: Fetching) {
  const pin = known.get(url);
  if (!pin && !repin) throw new Error(`${url} is not pinned, run npm run track`);
  const commit = repin ? await resolveCommit(url) : pin!.commit;
  const bytes = await fetchBytes(pinnedUrl(url, commit));
  const digest = sha256(bytes);
  if (pin && !repin && pin.sha256 !== digest) throw new Error(`${url} at ${commit} no longer matches its pinned sha256`);
  return { bytes, pin: { commit, sha256: digest } };
}

export async function readSettingsSchemas(lua: string, ids: Set<string>, { known = new Map<string, Pin>(), repin = false, fetchBytes = getBytes, resolveCommit = headCommit }: Partial<Fetching> & { known?: Map<string, Pin>; repin?: boolean } = {}) {
  const index = readIndex(lua);
  const wanted = [...index].filter(([id]) => ids.has(id)).sort(([a], [b]) => (a < b ? -1 : 1));
  const built = new Map<string, Schema>();
  const pins = new Map<string, Pin>();
  const failures: string[] = [];
  await Promise.all(
    wanted.map(async ([id, source]) => {
      try {
        const page = await download(source.url, known, repin, { fetchBytes, resolveCommit });
        pins.set(source.url, page.pin);
        let nls: Record<string, unknown> | undefined;
        if (source.translate) {
          const table = await download(siblingNls(source.url), known, repin, { fetchBytes, resolveCommit });
          pins.set(siblingNls(source.url), table.pin);
          nls = record(parseJson(table.bytes.toString("utf8")), siblingNls(source.url));
        }
        built.set(id, settingsSchema(parseJson(page.bytes.toString("utf8")), { prefix: source.prefix, nls }));
      } catch (error) {
        failures.push(`${id} (${source.url}): ${thrown(error).message}`);
      }
    }),
  );
  if (failures.length) throw new Error(`settings schemas could not be built:\n${failures.sort().join("\n")}`);
  const schemas = new Map(wanted.map(([id]): [string, Schema] => [id, built.get(id)!]));
  return { schemas, pins: new Map([...pins].sort(([a], [b]) => (a < b ? -1 : 1))), skipped: [...index.keys()].filter((id) => !ids.has(id)).sort() };
}
