import { execFileSync, spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { trackBuildable } from "./buildable.mjs";
import { adoptUpstreamWasm } from "./upstream.mjs";
import { loadParsers } from "./discover.mjs";
import { generateQueries, isGenerated } from "./generate.mjs";
import { RAW_BASE, REF, ROOT, SCHEMA_VERSION, dump, getBytes, getJson, readYaml, sha256, schemaHeader, writeText } from "../lib.mjs";

export const GRAMMARS_FILE = "grammars/grammars.yaml";
export const WASM_DIR = "grammars/wasm";
export const QUERIES_DIR = "grammars/queries";
export const QUERY_NAMES = ["tags", "locals", "injections", "metrics", "imports"];
const MAX_QUERY_BYTES = 256 * 1024;
const MAX_NODE_TYPES_BYTES = 8 * 1024 * 1024;
export const BUILD_TIMEOUT_MS = 5 * 60 * 1000;
export const MAX_WASM_BYTES = 5 * 1024 * 1024;

export const oversize = (bytes) => (bytes > MAX_WASM_BYTES ? `its wasm is ${(bytes / 1024 / 1024).toFixed(1)} MB, above the ${MAX_WASM_BYTES / 1024 / 1024} MB the repository accepts` : null);

export const wasmFile = (grammar) => `${grammar.id}-${grammar.version}.wasm`;
export const wasmUrl = (grammar) => `${RAW_BASE}/${REF}/${WASM_DIR}/${wasmFile(grammar)}`;
export const wasmPath = (grammar) => `${WASM_DIR}/${wasmFile(grammar)}`;

export const queryPath = (grammar, name) => `${QUERIES_DIR}/${grammar.id}-${grammar.version}/${name}.scm`;
export const queryUrl = (grammar, name) => `${RAW_BASE}/${REF}/${queryPath(grammar, name)}`;

export function queryEntries(grammar) {
  return QUERY_NAMES.filter((name) => existsSync(join(ROOT, queryPath(grammar, name)))).map((name) => {
    const bytes = readFileSync(join(ROOT, queryPath(grammar, name)));
    return { name, url: queryUrl(grammar, name), path: queryPath(grammar, name), sha256: sha256(bytes), ...(isGenerated(bytes.toString("utf8")) ? { generated: true } : {}) };
  });
}

export function expectedEntries() {
  const sources = readYaml("grammars/sources.yaml");
  return sources.grammars.map((grammar) => {
    const file = join(ROOT, WASM_DIR, wasmFile(grammar));
    const up = grammar.upstream_wasm;
    const wasm = up
      ? { url: up.url, sha256: up.sha256, provenance: up.provenance }
      : { url: wasmUrl(grammar), path: wasmPath(grammar), sha256: existsSync(file) ? sha256(readFileSync(file)) : null };
    return { grammar, file, entry: { id: grammar.id, version: grammar.version, ...wasm, queries: queryEntries(grammar) } };
  });
}

function cliVersion() {
  try {
    return execFileSync("tree-sitter", ["--version"], { encoding: "utf8" }).trim().split(" ").at(-1);
  } catch {
    return null;
  }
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
    .map((id) => sources.grammars.find((candidate) => candidate.id === id))
    .map((parent) => (parent && existsSync(join(ROOT, queryPath(parent, name))) ? readFileSync(join(ROOT, queryPath(parent, name)), "utf8") : ""))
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

export function runWithTimeout(command, args, { cwd, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, stdio: "inherit", detached: true });
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
      resolve({ ok: false, reason: `timed out after ${Math.round(timeoutMs / 1000)}s` });
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ ok: false, reason: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? { ok: true } : { ok: false, reason: `exited with ${code}` });
    });
  });
}

export async function attemptBuild(grammar, wanted, { timeoutMs = BUILD_TIMEOUT_MS } = {}) {
  const found = cliVersion();
  if (found !== wanted) {
    throw new Error(`${wasmFile(grammar)} is not built and needs tree-sitter ${wanted}, found ${found ?? "none"}`);
  }
  const started = Date.now();
  const { work, source } = await fetchCrate(grammar);
  const output = join(ROOT, WASM_DIR, wasmFile(grammar));
  try {
    mkdirSync(join(ROOT, WASM_DIR), { recursive: true });
    let result = await runWithTimeout("tree-sitter", ["build", "--wasm", "-o", output, grammar.path ?? "."], { cwd: source, timeoutMs });
    const seconds = Math.round((Date.now() - started) / 1000);
    const tooBig = result.ok ? oversize(statSync(output).size) : null;
    if (tooBig) result = { ok: false, reason: tooBig };
    if (result.ok) console.log(`  built ${grammar.id} in ${seconds}s`);
    else {
      rmSync(output, { force: true });
      console.log(`  skipped ${grammar.id} after ${seconds}s: ${result.reason}`);
    }
    return result;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function build(grammar, wanted) {
  const result = await attemptBuild(grammar, wanted);
  if (!result.ok) throw new Error(`${wasmFile(grammar)} ${result.reason}`);
}

export async function trackGrammars() {
  const adopted = await adoptUpstreamWasm({ sources: readYaml("grammars/sources.yaml"), parsers: await loadParsers(readYaml("grammars/sources.yaml")) });
  if (adopted.adopted.length) writeText("grammars/sources.yaml", dump(adopted.sources));
  const sources = readYaml("grammars/sources.yaml");
  const ordered = expectedEntries().sort((a, b) => (a.grammar.inherit_queries ? 1 : 0) - (b.grammar.inherit_queries ? 1 : 0));
  for (const { grammar, file } of ordered) {
    if (grammar.upstream_wasm) rmSync(file, { force: true });
    else if (!existsSync(file)) await build(grammar, sources.tree_sitter_cli);
    if (!QUERY_NAMES.some((name) => existsSync(join(ROOT, queryPath(grammar, name))))) await extractQueries(grammar);
  }
  const entries = expectedEntries().map(({ entry }) => entry);
  writeText(GRAMMARS_FILE, schemaHeader("grammars", "installableFile") + dump({ schema_version: SCHEMA_VERSION, grammars: entries }));
  pruneQueries([...entries, ...(await trackBuildable({ sources, installed: entries }))]);
  return entries;
}
