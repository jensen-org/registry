import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { catalogShape } from "./architecture/shapes.ts";
import { architectureCheck, architectureFiles } from "./architecture/validate.ts";
import { rulesOf } from "./rules/validate.ts";
import { ROOT, SCHEMA_VERSION, entryFiles, expandShared, isRecord, parseJson, readYaml, record, sha256, shape } from "./lib.ts";
import type { Resource } from "./interfaces/report.ts";
import type { Bundle } from "./interfaces/report.ts";

export const DIST_DIR = "dist";
export const INDEX_FILE = "index.yaml";
export const RESOURCES = ["agents", "clients", "grammars", "integrations", "mcp", "plugins", "runtimes", "skills", "toolchains", "tools"] as const;
const TOOL_KINDS = ["packages", "servers", "formatters", "linters", "debuggers", "filetypes", "testrunners", "entrypoints", "schemas", "exceptions"];
const FIXED_TIME = new Date("2000-01-01T00:00:00Z");

const rowsShape = shape({ elements: { properties: {}, additionalProperties: true } });

const fileRecord = (path: string) => record(readYaml(path), path);

const readTool = (kind: string) => {
  const doc = fileRecord(`tools/${kind}.yaml`);
  return doc.shared ? expandShared(doc, kind) : doc;
};

const json = (value: object) => `${JSON.stringify(value)}\n`;
const fromIndex = (key: string) => () => {
  const list = fileRecord("index.yaml")[key];
  if (!Array.isArray(list)) throw new Error(`index.yaml has no ${key} list, so no ${key} bundle can be built`);
  return { [key]: list };
};

export const architectureOf = () => ({ schema_version: 1, types: architectureFiles().flatMap(({ path, entry }) => catalogShape(entry, path).types!) });

const SOURCES = {
  agents: fromIndex("agents"),
  skills: fromIndex("skills"),
  mcp: fromIndex("mcp"),
  integrations: fromIndex("integrations"),
  runtimes: fromIndex("runtimes"),
  plugins: () => record(parseJson(readFileSync(join(ROOT, "plugins/index.json"), "utf8")), "plugins/index.json"),
  toolchains: () => ({ toolchains: fileRecord("tools/toolchains.yaml").toolchains }),
  clients: () => ({ clients: entryFiles("clients").map((path) => readYaml(path)) }),
  grammars: () => ({ installable: readYaml("grammars/grammars.yaml") }),
  tools: () => ({ ...Object.fromEntries(TOOL_KINDS.map((kind) => [kind, readTool(kind)])), sandbox: readYaml("sandbox/policies.yaml"), architecture: architectureOf(), rules: rulesOf(), guards: readYaml("guards/guards.yaml") }),
} satisfies Record<Resource, () => object>;

type Data = { [Name in Resource]: ReturnType<(typeof SOURCES)[Name]> };
const READERS: { [Name in Resource]: () => Data[Name] } = SOURCES;

export function bundleOf<Name extends Resource>(resource: Name): Bundle<Name, Data[Name]> {
  return { schema_version: SCHEMA_VERSION, resource, data: READERS[resource]() };
}

export function buildBundles() {
  const files = new Map<string, Buffer>();
  for (const resource of RESOURCES) {
    const text = json(bundleOf(resource));
    const zip = zipSync({ [`${resource}.json`]: Buffer.from(text) }, { level: 9, mtime: FIXED_TIME });
    files.set(`${resource}.json.zip`, Buffer.from(zip));
  }
  files.set(INDEX_FILE, readFileSync(join(ROOT, INDEX_FILE)));
  const lines = [...files].map(([name, bytes]) => `${sha256(bytes)}  ${name}\n`).join("");
  files.set("checksums.txt", Buffer.from(lines));
  return files;
}

export function writeBundles(files = buildBundles()) {
  rmSync(join(ROOT, DIST_DIR), { recursive: true, force: true });
  mkdirSync(join(ROOT, DIST_DIR), { recursive: true });
  for (const [name, bytes] of files) writeFileSync(join(ROOT, DIST_DIR, name), bytes);
  return files;
}

const LISTS: Record<Resource, string[]> = {
  agents: ["agents"],
  skills: ["skills"],
  mcp: ["mcp"],
  integrations: ["integrations"],
  runtimes: ["runtimes"],
  plugins: ["plugins"],
  clients: ["clients"],
  toolchains: ["toolchains"],
  grammars: ["installable.grammars"],
  tools: ["packages.packages", "servers.servers", "formatters.formatters", "linters.linters", "debuggers.debuggers", "exceptions.entries"],
};

const at = (value: unknown, path: string) => path.split(".").reduce((found, key) => (isRecord(found) ? found[key] : undefined), value);

export function bundleProblems(files = buildBundles()) {
  const problems: string[] = [];
  for (const resource of RESOURCES) {
    if (!files.has(`${resource}.json.zip`)) problems.push(`${resource}.json.zip is not built`);
    const { data } = bundleOf(resource);
    for (const path of LISTS[resource]) {
      const list = at(data, path);
      if (!Array.isArray(list)) {
        problems.push(`${resource}.json: ${path} is not a list`);
        continue;
      }
      const ids = rowsShape(list, `${resource}.json ${path}`).map((entry) => entry.id);
      const seen = new Set();
      for (const id of ids) {
        if (seen.has(id)) problems.push(`${resource}.json: ${path} lists ${id} twice`);
        seen.add(id);
      }
    }
  }
  problems.push(...architectureCheck()("architectureBundle", bundleOf("tools").data.architecture, "tools.json architecture"));
  return problems;
}
