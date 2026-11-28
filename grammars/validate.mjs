import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import pMap from "p-map";
import { ROOT, SCHEMA_VERSION, getBytes, readYaml } from "../lib.mjs";
import { Language, Parser, Query } from "web-tree-sitter";
import { upstreamBytes, upstreamProblems } from "./upstream.mjs";
import { BUILDABLE_FILE, buildableOnlineProblems, buildableProblems } from "./buildable.mjs";
import { repoPath } from "./discover.mjs";
import { generateQueries } from "./generate.mjs";
import { GRAMMARS_FILE, QUERIES_DIR, expectedEntries, fetchCrate, queryPath, readNodeTypes, wasmFile } from "./track.mjs";

const METRIC_CAPTURES = new Set(["function", "parameter", "branch", "loop", "boolean", "nesting"]);

const WASM_MAGIC = Buffer.from([0x00, 0x61, 0x73, 0x6d]);

export function metricsProblems(text, language, label) {
  const problems = [];
  for (const [, capture] of text.matchAll(/@([A-Za-z_][\w.-]*)/g)) {
    if (!METRIC_CAPTURES.has(capture) && !capture.startsWith("_")) problems.push(`${label} captures @${capture}, which is not a metrics capture`);
  }
  try {
    new Query(language, text).delete();
  } catch (error) {
    problems.push(`${label} does not compile: ${String(error.message ?? error).split("\n")[0]}`);
  }
  return problems;
}

export function tagsProblems(text, language, label) {
  const problems = [];
  try {
    const query = new Query(language, text);
    const names = query.captureNames;
    query.delete();
    if (!names.includes("name")) problems.push(`${label} has no @name capture, so no symbol would be named`);
    if (!names.some((capture) => capture.startsWith("definition."))) problems.push(`${label} has no @definition.* capture, so no symbol would be defined`);
  } catch (error) {
    problems.push(`${label} does not compile: ${String(error.message ?? error).split("\n")[0]}`);
  }
  return problems;
}

export function importsProblems(text, language, label) {
  const problems = [];
  if (!/@import\b/.test(text)) problems.push(`${label} has no @import capture`);
  try {
    new Query(language, text).delete();
  } catch (error) {
    problems.push(`${label} does not compile: ${String(error.message ?? error).split("\n")[0]}`);
  }
  return problems;
}

export async function validateGrammars({ check, problems, online }) {
  problems.push(...check("grammars", "installableFile")(readYaml(GRAMMARS_FILE), GRAMMARS_FILE), ...check("grammars", "buildableFile")(readYaml(BUILDABLE_FILE), BUILDABLE_FILE));
  await Parser.init();
  const uncovered = [];
  const sources = readYaml("grammars/sources.yaml");
  if (sources.schema_version !== SCHEMA_VERSION) problems.push("grammars/sources.yaml: wrong schema_version");
  const ids = new Set();
  for (const { grammar, file, entry } of expectedEntries()) {
    if (ids.has(grammar.id)) problems.push(`grammars/sources.yaml: ${grammar.id} is listed twice`);
    ids.add(grammar.id);
    let bytes = null;
    if (grammar.upstream_wasm) {
      problems.push(...upstreamProblems(grammar));
      if (existsSync(file)) problems.push(`grammars/wasm/${wasmFile(grammar)} duplicates the upstream wasm, run npm run track`);
      if (online) bytes = await upstreamBytes(grammar, problems);
    } else {
      if (entry.sha256 === null) {
        problems.push(`grammars/wasm/${wasmFile(grammar)} is missing, run npm run track`);
        continue;
      }
      bytes = readFileSync(file);
      if (!bytes.subarray(0, 4).equals(WASM_MAGIC)) problems.push(`grammars/wasm/${wasmFile(grammar)} is not a wasm module`);
    }
    const language = bytes && entry.queries.length ? await Language.load(bytes) : null;
    for (const query of entry.queries) {
      const text = readFileSync(join(ROOT, queryPath(grammar, query.name)), "utf8");
      if (text.trim() === "") problems.push(`${queryPath(grammar, query.name)} is empty`);
      if (!language) continue;
      const checks = { tags: tagsProblems, imports: importsProblems, metrics: metricsProblems };
      if (checks[query.name]) problems.push(...checks[query.name](text, language, queryPath(grammar, query.name)));
    }
    language?.delete?.();
    if (!entry.queries.some((query) => query.name === "metrics")) uncovered.push(grammar.id);
  }
  console.log(`metrics queries: ${ids.size - uncovered.length} of ${ids.size} grammars covered${uncovered.length ? `, missing ${uncovered.join(", ")}` : ""}`);
  const published = readYaml(GRAMMARS_FILE);
  if (published.schema_version !== SCHEMA_VERSION) problems.push(`${GRAMMARS_FILE}: wrong schema_version`);
  const expected = JSON.stringify(expectedEntries().map(({ entry }) => entry));
  if (JSON.stringify(published.grammars ?? []) !== expected) problems.push(`${GRAMMARS_FILE}: differs from grammars/sources.yaml, grammars/wasm and the upstream wasm, run npm run track`);
  const buildable = readYaml(BUILDABLE_FILE);
  problems.push(...buildableProblems({ published: buildable, installedIds: ids }));
  problems.push(...orphanQueryProblems([...expectedEntries().map(({ entry }) => entry), ...(buildable.grammars ?? [])]));
  if (online) {
    problems.push(...(await buildableOnlineProblems({ published: buildable })));
    problems.push(...(await generatedProblems({ installable: expectedEntries(), buildable: buildable.grammars ?? [] })));
  }
}

export function orphanQueryProblems(entries) {
  const keep = new Set(entries.map((entry) => `${entry.id}-${entry.version}`));
  const dir = join(ROOT, QUERIES_DIR);
  return existsSync(dir) ? readdirSync(dir).filter((name) => !keep.has(name)).map((name) => `${QUERIES_DIR}/${name} belongs to no published grammar, run npm run track`) : [];
}

const generatedNames = (entry) => (entry.queries ?? []).filter((query) => query.generated).map((query) => query.name);

function regenerated(grammar, names, nodeTypes, problems) {
  const wanted = nodeTypes ? generateQueries(nodeTypes, names) : {};
  for (const name of names) {
    if (wanted[name] !== readFileSync(join(ROOT, queryPath(grammar, name)), "utf8")) problems.push(`${queryPath(grammar, name)} differs from what its node-types.json generates, run npm run queries`);
  }
}

export async function generatedProblems({ installable, buildable }) {
  const problems = [];
  await pMap(
    installable.filter(({ entry }) => generatedNames(entry).length),
    async ({ grammar, entry }) => {
      const { work, source } = await fetchCrate(grammar);
      try {
        regenerated(grammar, generatedNames(entry), readNodeTypes(join(source, grammar.path ?? ".", "src/node-types.json"), source), problems);
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    },
    { concurrency: 4 },
  );
  await pMap(
    buildable.filter((entry) => generatedNames(entry).length),
    async (entry) => {
      const location = [entry.source.location, "src/node-types.json"].filter(Boolean).join("/");
      const bytes = await getBytes(`https://raw.githubusercontent.com/${repoPath(entry.source.repo)}/${entry.source.revision}/${location}`);
      regenerated({ id: entry.id, version: entry.version }, generatedNames(entry), JSON.parse(bytes.toString("utf8")), problems);
    },
    { concurrency: 8 },
  );
  return problems;
}
