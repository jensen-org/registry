import { LANGUAGE_VERSION, Language, MIN_COMPATIBLE_VERSION, Parser, Query } from "web-tree-sitter";
import { isGrammarMismatch, queryError } from "./compiles.mjs";
import { publishedDigest } from "../integrity.mjs";
import { SCHEMA_VERSION, getBytes, readYaml, sha256 } from "../lib.mjs";
import { PINS_FILE, pinsFileProblems } from "./pins.mjs";
import { BUILT_FILE, REGISTRY_REPO, UNBUILDABLE_FILE, isUnbuildable, loadLedger, loadUnbuildable } from "./built.mjs";
import { SOURCES_FILE } from "./discover.mjs";
import { bundleProblems, renderQueries, targetsOf } from "./render.mjs";
import { withUnavailable } from "./vendor.mjs";
import { GRAMMARS_FILE, installableEntry } from "./track.mjs";
import { upstreamBytes, upstreamProblems } from "./upstream.mjs";

const METRIC_CAPTURES = new Set(["function", "parameter", "branch", "loop", "boolean", "nesting"]);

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
  for (const capture of ["@import.statement", "@import.leaf"]) if (!text.includes(capture)) problems.push(`${label} has no ${capture} capture`);
  try {
    new Query(language, text).delete();
  } catch (error) {
    problems.push(`${label} does not compile: ${String(error.message ?? error).split("\n")[0]}`);
  }
  return problems;
}

export function compileProblems(text, language, label) {
  const error = queryError(text, language);
  return isGrammarMismatch(error) ? [`${label} does not compile: ${error}`] : [];
}

export function configProblems(text, language, label) {
  const error = queryError(text, language);
  return error ? [`${label} does not compile: ${error}`] : [];
}

const CHECKS = { tags: tagsProblems, imports: importsProblems, metrics: metricsProblems, highlights: compileProblems, indents: compileProblems, folds: compileProblems, config: configProblems };

function pinProblems(grammar, entry) {
  const problems = upstreamProblems(grammar);
  if (JSON.stringify({ ...withUnavailable(installableEntry(grammar, entry.queries)), unavailable: undefined }) !== JSON.stringify({ ...entry, unavailable: undefined })) problems.push(`${GRAMMARS_FILE}: ${grammar.id} differs from its pin in ${SOURCES_FILE}, run npm run track`);
  if (!Number.isInteger(grammar.upstream_wasm.abi) || grammar.upstream_wasm.abi < MIN_COMPATIBLE_VERSION || grammar.upstream_wasm.abi > LANGUAGE_VERSION) problems.push(`${SOURCES_FILE}: ${grammar.id} has tree-sitter abi ${grammar.upstream_wasm.abi}, outside ${MIN_COMPATIBLE_VERSION} to ${LANGUAGE_VERSION} that the runtime loads`);
  return problems;
}

export function injectionProblems(text, filetypes, grammar) {
  const targets = [...new Set([...text.matchAll(/#set!\s+"?(?:injection\.)?language"?\s+"([\w-]+)"/g)].map((match) => match[1]))];
  return filetypes
    .filter((filetype) => filetype.grammar === grammar && filetype.embeds)
    .flatMap((filetype) => targets.filter((target) => !filetype.embeds.includes(target)).map((target) => `${GRAMMARS_FILE}: ${grammar} injects ${target}, which the filetype ${filetype.id} does not embed`));
}

async function queryTexts(entry, problems, rendered) {
  const texts = new Map();
  for (const query of entry.queries) {
    const bytes = rendered.get(query.path);
    if (!bytes) continue;
    if (sha256(bytes) !== query.sha256) problems.push(`${GRAMMARS_FILE}: ${entry.id} ${query.name} does not match its sha256`);
    if (bytes.toString("utf8").trim() === "") problems.push(`${GRAMMARS_FILE}: ${entry.id} ${query.name} is empty`);
    texts.set(query.name, bytes.toString("utf8"));
  }
  if (texts.has("injections")) problems.push(...injectionProblems(texts.get("injections"), readYaml("tools/filetypes.yaml").filetypes, entry.id));
  return texts;
}

export async function validateGrammars({ check, problems, online }) {
  const published = readYaml(GRAMMARS_FILE);
  const pinned = readYaml(PINS_FILE);
  problems.push(...check("grammars", "installableFile")(published, GRAMMARS_FILE), ...check("grammars", "pinsFile")(pinned, PINS_FILE), ...check("grammars", "builtFile")(readYaml(BUILT_FILE), BUILT_FILE), ...check("grammars", "unbuildableFile")(readYaml(UNBUILDABLE_FILE), UNBUILDABLE_FILE));
  await Parser.init();
  const sources = readYaml(SOURCES_FILE);
  if (sources.schema_version !== SCHEMA_VERSION || published.schema_version !== SCHEMA_VERSION) problems.push("grammars: wrong schema_version");
  const entries = new Map((published.grammars ?? []).map((entry) => [entry.id, entry]));
  const ledger = loadLedger();
  const expected = new Set([...sources.grammars.map((grammar) => grammar.id), ...ledger.map((record) => record.id)]);
  if (entries.size !== expected.size || [...expected].some((id) => !entries.has(id))) problems.push(`${GRAMMARS_FILE}: lists other grammars than ${SOURCES_FILE} and ${BUILT_FILE}, run npm run track`);
  for (const record of ledger) problems.push(...(await builtProblems({ record, entry: entries.get(record.id), online })));
  for (const known of loadUnbuildable()) {
    if (!(pinned.grammars ?? []).some((pin) => pin.id === known.id && isUnbuildable([known], pin))) problems.push(`${UNBUILDABLE_FILE}: ${known.id} at ${known.revision} is not a pinned grammar, so the entry is stale, remove it or build the new pin`);
  }
  const targets = targetsOf({ entries, sources, pinned });
  const rendered = online ? await renderQueries({ targets }) : { files: new Map(), problems: [] };
  problems.push(...rendered.problems, ...bundleProblems({ published, files: online ? rendered.files : null }));
  const uncovered = { metrics: [], highlights: [] };
  for (const grammar of sources.grammars) {
    const entry = entries.get(grammar.id);
    if (!entry) continue;
    problems.push(...pinProblems(grammar, entry));
    const bytes = online ? await upstreamBytes(grammar, problems) : null;
    if (online) {
      const language = await Language.load(bytes);
      if (language.abiVersion !== grammar.upstream_wasm.abi) problems.push(`${SOURCES_FILE}: ${grammar.id} records abi ${grammar.upstream_wasm.abi} and its wasm loads as abi ${language.abiVersion}`);
      const texts = await queryTexts(entry, problems, rendered.files);
      for (const [name, text] of texts) if (CHECKS[name]) problems.push(...CHECKS[name](text, language, `${entry.id} ${name}`));
      language.delete?.();
    }
    for (const kind of Object.keys(uncovered)) if (!entry.queries.some((query) => query.name === kind)) uncovered[kind].push(grammar.id);
  }
  for (const [kind, ids] of Object.entries(uncovered)) console.log(`${kind} queries: ${sources.grammars.length - ids.length} of ${sources.grammars.length} installable grammars covered${ids.length ? `, missing ${ids.join(", ")}` : ""}`);
  problems.push(...pinsFileProblems({ published: pinned, installedIds: new Set(sources.grammars.map((grammar) => grammar.id)) }));
}

async function builtProblems({ record, entry, online }) {
  const label = `${BUILT_FILE}: ${record.id}`;
  if (!entry) return [`${label} has no entry in ${GRAMMARS_FILE}, run npm run track`];
  const problems = [];
  const { built } = entry;
  if (entry.provenance !== "jensen-built" || built?.revision !== record.revision || entry.sha256 !== record.sha256 || entry.url !== record.url) problems.push(`${GRAMMARS_FILE}: ${record.id} differs from its record in ${BUILT_FILE}, run npm run track`);
  if (record.abi < MIN_COMPATIBLE_VERSION || record.abi > LANGUAGE_VERSION) problems.push(`${label} has tree-sitter abi ${record.abi}, outside ${MIN_COMPATIBLE_VERSION} to ${LANGUAGE_VERSION} that the runtime loads`);
  if (!online) return problems;
  const [, tag, name] = /\/releases\/download\/([^/]+)\/([^/]+)$/.exec(record.url) ?? [];
  const bytes = await getBytes(record.url);
  if (sha256(bytes) !== record.sha256) problems.push(`${label} wasm at ${record.url} does not match its sha256`);
  else if ((await publishedDigest({ repo: REGISTRY_REPO, tag, name, bytes }))?.provenance !== "github-digest") problems.push(`${label} wasm carries no digest GitHub published for the registry release asset`);
  const language = await Language.load(bytes);
  if (language.abiVersion !== record.abi) problems.push(`${label} records abi ${record.abi} and its wasm loads as abi ${language.abiVersion}`);
  language.delete?.();
  return problems;
}
