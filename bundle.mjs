import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { architectureCheck, architectureFiles } from "./architecture/validate.mjs";
import { rulesOf } from "./rules/validate.mjs";
import { ROOT, SCHEMA_VERSION, entryFiles, expandShared, readYaml, sha256 } from "./lib.mjs";

export const DIST_DIR = "dist";
export const INDEX_FILE = "index.yaml";
export const RESOURCES = ["agents", "clients", "grammars", "integrations", "mcp", "plugins", "runtimes", "skills", "toolchains", "tools"];
const TOOL_KINDS = ["packages", "servers", "formatters", "linters", "debuggers", "filetypes", "testrunners", "entrypoints", "schemas", "exceptions"];
const FIXED_TIME = new Date("2000-01-01T00:00:00Z");

const readTool = (kind) => {
  const doc = readYaml(`tools/${kind}.yaml`);
  return doc.shared ? expandShared(doc, kind) : doc;
};

const json = (value) => `${JSON.stringify(value)}\n`;
const fromIndex = (key) => () => {
  const list = readYaml("index.yaml")[key];
  if (!Array.isArray(list)) throw new Error(`index.yaml has no ${key} list, so no ${key} bundle can be built`);
  return { [key]: list };
};

export const architectureOf = () => ({ schema_version: 1, types: architectureFiles().flatMap(({ entry }) => entry.types) });

const SOURCES = {
  agents: fromIndex("agents"),
  skills: fromIndex("skills"),
  mcp: fromIndex("mcp"),
  integrations: fromIndex("integrations"),
  runtimes: fromIndex("runtimes"),
  plugins: () => JSON.parse(readFileSync(join(ROOT, "plugins/index.json"), "utf8")),
  toolchains: () => ({ toolchains: readYaml("tools/toolchains.yaml").toolchains }),
  clients: () => ({ clients: entryFiles("clients").map((path) => readYaml(path)) }),
  grammars: () => ({ installable: readYaml("grammars/grammars.yaml") }),
  tools: () => ({ ...Object.fromEntries(TOOL_KINDS.map((kind) => [kind, readTool(kind)])), sandbox: readYaml("sandbox/policies.yaml"), architecture: architectureOf(), rules: rulesOf() }),
};

export function bundleOf(resource) {
  return { schema_version: SCHEMA_VERSION, resource, data: SOURCES[resource]() };
}

export function buildBundles() {
  const files = new Map();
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

const LISTS = {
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

const at = (value, path) => path.split(".").reduce((found, key) => found?.[key], value);

export function bundleProblems(files = buildBundles()) {
  const problems = [];
  for (const resource of RESOURCES) {
    if (!files.has(`${resource}.json.zip`)) problems.push(`${resource}.json.zip is not built`);
    const { data } = bundleOf(resource);
    for (const path of LISTS[resource]) {
      const list = at(data, path);
      if (!Array.isArray(list)) {
        problems.push(`${resource}.json: ${path} is not a list`);
        continue;
      }
      const ids = list.map((entry) => entry.id);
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
