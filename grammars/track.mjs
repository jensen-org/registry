import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { trackBuildable } from "./buildable.mjs";
import { SOURCES_FILE, loadParsers } from "./discover.mjs";
import { generateQueries, isGenerated } from "./generate.mjs";
import { latestParsersPin, refreshSources, requireParsers } from "./refresh.mjs";
import { RAW_BASE, ROOT, SCHEMA_VERSION, dump, getBytes, getJson, readYaml, registryRef, sha256, schemaHeader, writeText } from "../lib.mjs";

export const GRAMMARS_FILE = "grammars/grammars.yaml";
export const GAPS_FILE = "grammars/gaps.yaml";
export const QUERIES_DIR = "grammars/queries";
export const QUERY_NAMES = ["tags", "locals", "injections", "metrics", "imports"];
const MAX_QUERY_BYTES = 256 * 1024;
const MAX_NODE_TYPES_BYTES = 8 * 1024 * 1024;
export const queryPath = (grammar, name) => `${QUERIES_DIR}/${grammar.id}-${grammar.version}/${name}.scm`;
export const queryUrl = (grammar, name) => `${RAW_BASE}/${registryRef()}/${queryPath(grammar, name)}`;

export function queryEntries(grammar) {
  return QUERY_NAMES.filter((name) => existsSync(join(ROOT, queryPath(grammar, name)))).map((name) => {
    const bytes = readFileSync(join(ROOT, queryPath(grammar, name)));
    return { name, url: queryUrl(grammar, name), path: queryPath(grammar, name), sha256: sha256(bytes), ...(isGenerated(bytes.toString("utf8")) ? { generated: true } : {}) };
  });
}

export function expectedEntries() {
  const sources = readYaml(SOURCES_FILE);
  return sources.grammars.map((grammar) => {
    const up = grammar.upstream_wasm;
    return { grammar, entry: { id: grammar.id, version: grammar.version, url: up.url, sha256: up.sha256, provenance: up.provenance, abi: up.abi, ...(up.attested ? { attested: up.attested } : {}), ...(up.computed ? { computed: up.computed } : {}), queries: queryEntries(grammar) } };
  });
}

export async function fetchCrate(grammar) {
  const published = await getJson(`https://crates.io/api/v1/crates/${grammar.crate}/${grammar.version}`);
  const archive = await getBytes(`https://static.crates.io/crates/${grammar.crate}/${grammar.crate}-${grammar.version}.crate`);
  if (sha256(archive) !== published.version.checksum) {
    throw new Error(`${grammar.crate} ${grammar.version} does not match the checksum crates.io publishes`);
  }
  const work = mkdtempSync(join(tmpdir(), "grammar-"));
  writeFileSync(join(work, "crate.tar.gz"), archive);
  execFileSync("tar", ["-xzf", "crate.tar.gz"], { cwd: work });
  return { work, source: join(work, `${grammar.crate}-${grammar.version}`) };
}

export function regularFileWithin(file, crateRoot, maxBytes = MAX_QUERY_BYTES) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${file} is not a regular file, refusing to publish it`);
  if (stat.size > maxBytes) throw new Error(`${file} is larger than ${maxBytes} bytes`);
  if (!realpathSync(file).startsWith(realpathSync(crateRoot) + sep)) throw new Error(`${file} resolves outside the crate`);
}

function inheritedQueries(grammar, name) {
  const sources = readYaml("grammars/sources.yaml");
  return (grammar.inherit_queries ?? [])
    .map((id) => {
      const parent = sources.grammars.find((candidate) => candidate.id === id);
      if (!parent) throw new Error(`${grammar.id} inherits queries from ${id}, which grammars/sources.yaml does not list`);
      return existsSync(join(ROOT, queryPath(parent, name))) ? readFileSync(join(ROOT, queryPath(parent, name)), "utf8") : "";
    })
    .filter((text) => text !== "");
}

export function readNodeTypes(file, crateRoot) {
  if (!existsSync(file)) return null;
  regularFileWithin(file, crateRoot, MAX_NODE_TYPES_BYTES);
  return JSON.parse(readFileSync(file, "utf8"));
}

export function writeQuery(grammar, name, text) {
  mkdirSync(dirname(join(ROOT, queryPath(grammar, name))), { recursive: true });
  writeFileSync(join(ROOT, queryPath(grammar, name)), text);
}

function copyCrateQueries(grammar, source) {
  const folders = grammar.path ? [join(source, grammar.path, "queries"), join(source, "queries")] : [join(source, "queries")];
  const folder = folders.find((candidate) => existsSync(candidate));
  if (!folder) return;
  if (lstatSync(folder).isSymbolicLink() || !realpathSync(folder).startsWith(realpathSync(source) + sep)) {
    throw new Error(`${folder} is not a folder inside the crate, refusing to publish it`);
  }
  for (const name of QUERY_NAMES) {
    const from = join(folder, `${name}.scm`);
    if (!existsSync(from)) continue;
    regularFileWithin(from, source);
    const inherited = inheritedQueries(grammar, name);
    writeQuery(grammar, name, inherited.length === 0 ? readFileSync(from, "utf8") : `${inherited.join("\n")}\n${readFileSync(from, "utf8")}`);
  }
}

async function extractQueries(grammar) {
  const { work, source } = await fetchCrate(grammar);
  try {
    copyCrateQueries(grammar, source);
    const nodeTypes = readNodeTypes(join(source, grammar.path ?? ".", "src/node-types.json"), source);
    if (!nodeTypes) return;
    for (const [name, text] of Object.entries(generateQueries(nodeTypes))) {
      if (!existsSync(join(ROOT, queryPath(grammar, name)))) writeQuery(grammar, name, text);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function pruneQueries(published) {
  const keep = new Set(published.map((grammar) => `${grammar.id}-${grammar.version}`));
  const dir = join(ROOT, QUERIES_DIR);
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) if (!keep.has(name)) rmSync(join(dir, name), { recursive: true, force: true });
}

export async function trackGrammars() {
  const filetypes = readYaml("tools/filetypes.yaml");
  const pinned = await latestParsersPin(readYaml(SOURCES_FILE));
  const parsers = await loadParsers(pinned);
  requireParsers(parsers, pinned.upstream);
  const gaps = [];
  const sources = await refreshSources({ sources: pinned, parsers, filetypes, gaps });
  writeText(SOURCES_FILE, dump(sources));
  const ordered = expectedEntries().sort((a, b) => (a.grammar.inherit_queries ? 1 : 0) - (b.grammar.inherit_queries ? 1 : 0));
  for (const { grammar } of ordered) {
    if (!QUERY_NAMES.some((name) => existsSync(join(ROOT, queryPath(grammar, name))))) await extractQueries(grammar);
  }
  const entries = expectedEntries().map(({ entry }) => entry);
  writeText(GRAMMARS_FILE, schemaHeader("grammars", "installableFile") + dump({ schema_version: SCHEMA_VERSION, grammars: entries }));
  const buildable = await trackBuildable({ parsers, installed: entries, filetypes, gaps });
  writeText(GAPS_FILE, dump({ schema_version: SCHEMA_VERSION, gaps: [...new Set(gaps)].sort() }));
  pruneQueries([...entries, ...buildable]);
  return entries;
}
