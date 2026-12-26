import { LANGUAGE_VERSION, Language, MIN_COMPATIBLE_VERSION, Parser, Query } from "web-tree-sitter";
import { isGrammarMismatch, queryError } from "./compiles.ts";
import { publishedDigest } from "../integrity.ts";
import { SCHEMA_VERSION, getBytes, matches, readYaml, sha256, thrown } from "../lib.ts";
import type { Installable, Record as BuiltRecord } from "../types/grammars.ts";
import { PINS_FILE, pinsFileProblems } from "./pins.ts";
import { BUILT_FILE, REGISTRY_REPO, UNBUILDABLE_FILE, isUnbuildable, loadLedger, loadUnbuildable } from "./built.ts";
import { SOURCES_FILE } from "./discover.ts";
import { readSources } from "./lock.ts";
import { bundleProblems, renderQueries, targetsOf } from "./render.ts";
import { withUnavailable } from "./vendor.ts";
import { GRAMMARS_FILE, installableEntry } from "./track.ts";
import { upstreamBytes, upstreamProblems } from "./upstream.ts";
import type { Validator } from "../interfaces/validation.ts";
import type { SourceGrammar } from "../interfaces/grammars.ts";

const METRIC_CAPTURES = new Set(["function", "parameter", "branch", "loop", "boolean", "nesting"]);

export function metricsProblems(text: string, language: Language, label: string) {
  const problems: string[] = [];
  for (const [, capture] of text.matchAll(/@([A-Za-z_][\w.-]*)/g)) {
    if (!METRIC_CAPTURES.has(capture!) && !capture!.startsWith("_")) problems.push(`${label} captures @${capture}, which is not a metrics capture`);
  }
  try {
    new Query(language, text).delete();
  } catch (error) {
    problems.push(`${label} does not compile: ${String(thrown(error).message ?? error).split("\n")[0]}`);
  }
  return problems;
}

export function tagsProblems(text: string, language: Language, label: string) {
  const problems: string[] = [];
  try {
    const query = new Query(language, text);
    const names = query.captureNames;
    query.delete();
    if (!names.includes("name")) problems.push(`${label} has no @name capture, so no symbol would be named`);
    if (!names.some((capture) => capture.startsWith("definition."))) problems.push(`${label} has no @definition.* capture, so no symbol would be defined`);
  } catch (error) {
    problems.push(`${label} does not compile: ${String(thrown(error).message ?? error).split("\n")[0]}`);
  }
  return problems;
}

export function importsProblems(text: string, language: Language, label: string) {
  const problems: string[] = [];
  for (const capture of ["@import.statement", "@import.leaf"]) if (!text.includes(capture)) problems.push(`${label} has no ${capture} capture`);
  try {
    new Query(language, text).delete();
  } catch (error) {
    problems.push(`${label} does not compile: ${String(thrown(error).message ?? error).split("\n")[0]}`);
  }
  return problems;
}

export function compileProblems(text: string, language: Language, label: string) {
  const error = queryError(text, language);
  return isGrammarMismatch(error) ? [`${label} does not compile: ${error}`] : [];
}

export function configProblems(text: string, language: Language, label: string) {
  const error = queryError(text, language);
  return error ? [`${label} does not compile: ${error}`] : [];
}

const CHECKS: Record<string, (text: string, language: Language, label: string) => string[]> = { tags: tagsProblems, imports: importsProblems, metrics: metricsProblems, highlights: compileProblems, indents: compileProblems, folds: compileProblems, config: configProblems };

function pinProblems(grammar: SourceGrammar, entry: Installable) {
  const problems = upstreamProblems(grammar);
  if (JSON.stringify({ ...withUnavailable(installableEntry(grammar, entry.queries)), unavailable: undefined }) !== JSON.stringify({ ...entry, unavailable: undefined })) problems.push(`${GRAMMARS_FILE}: ${grammar.id} differs from its pin in ${SOURCES_FILE}, run npm run track`);
  if (!Number.isInteger(grammar.upstream_wasm.abi) || grammar.upstream_wasm.abi! < MIN_COMPATIBLE_VERSION || grammar.upstream_wasm.abi! > LANGUAGE_VERSION) problems.push(`${SOURCES_FILE}: ${grammar.id} has tree-sitter abi ${grammar.upstream_wasm.abi}, outside ${MIN_COMPATIBLE_VERSION} to ${LANGUAGE_VERSION} that the runtime loads`);
  return problems;
}

async function queryTexts(entry: Installable, problems: string[], rendered: Map<string, Buffer>) {
  const texts = new Map<string, string>();
  for (const query of entry.queries) {
    const bytes = rendered.get(query.path);
    if (!bytes) continue;
    if (sha256(bytes) !== query.sha256) problems.push(`${GRAMMARS_FILE}: ${entry.id} ${query.name} does not match its sha256`);
    if (bytes.toString("utf8").trim() === "") problems.push(`${GRAMMARS_FILE}: ${entry.id} ${query.name} is empty`);
    texts.set(query.name, bytes.toString("utf8"));
  }
  return texts;
}

export async function validateGrammars({ check, problems, online }: { check: Validator; problems: string[]; online: boolean }) {
  const published = readYaml(GRAMMARS_FILE);
  const pinned = readYaml(PINS_FILE);
  problems.push(...check("grammars", "installableFile")(published, GRAMMARS_FILE), ...check("grammars", "pinsFile")(pinned, PINS_FILE), ...check("grammars", "builtFile")(readYaml(BUILT_FILE), BUILT_FILE), ...check("grammars", "unbuildableFile")(readYaml(UNBUILDABLE_FILE), UNBUILDABLE_FILE));
  if (!matches("grammars/schema.json#installableFile", published) || !matches("grammars/schema.json#pinsFile", pinned) || !matches("grammars/schema.json#builtFile", readYaml(BUILT_FILE)) || !matches("grammars/schema.json#unbuildableFile", readYaml(UNBUILDABLE_FILE))) return;
  await Parser.init();
  const sources = readSources();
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
  const rendered = online ? await renderQueries({ targets }) : { files: new Map<string, Buffer>(), problems: [] };
  problems.push(...rendered.problems, ...bundleProblems({ published, files: online ? rendered.files : null }));
  const uncovered: Record<"metrics" | "highlights", string[]> = { metrics: [], highlights: [] };
  for (const grammar of sources.grammars) {
    const entry = entries.get(grammar.id);
    if (!entry) continue;
    problems.push(...pinProblems(grammar, entry));
    const bytes = online ? await upstreamBytes(grammar, problems) : null;
    if (online) {
      const language = await Language.load(bytes!);
      if (language.abiVersion !== grammar.upstream_wasm.abi) problems.push(`${SOURCES_FILE}: ${grammar.id} records abi ${grammar.upstream_wasm.abi} and its wasm loads as abi ${language.abiVersion}`);
      const texts = await queryTexts(entry, problems, rendered.files);
      for (const [name, text] of texts) if (CHECKS[name]) problems.push(...CHECKS[name](text, language, `${entry.id} ${name}`));
    }
    for (const kind of ["metrics", "highlights"] as const) if (!entry.queries.some((query) => query.name === kind)) uncovered[kind].push(grammar.id);
  }
  for (const [kind, ids] of Object.entries(uncovered)) console.log(`${kind} queries: ${sources.grammars.length - ids.length} of ${sources.grammars.length} installable grammars covered${ids.length ? `, missing ${ids.join(", ")}` : ""}`);
  problems.push(...pinsFileProblems({ published: pinned, installedIds: new Set(sources.grammars.map((grammar) => grammar.id)) }));
}

async function builtProblems({ record, entry, online }: { record: BuiltRecord; entry: Installable | undefined; online: boolean }) {
  const label = `${BUILT_FILE}: ${record.id}`;
  if (!entry) return [`${label} has no entry in ${GRAMMARS_FILE}, run npm run track`];
  const problems: string[] = [];
  const { built } = entry;
  if (entry.provenance !== "jensen-built" || built?.revision !== record.revision || entry.sha256 !== record.sha256 || entry.url !== record.url) problems.push(`${GRAMMARS_FILE}: ${record.id} differs from its record in ${BUILT_FILE}, run npm run track`);
  if (record.abi < MIN_COMPATIBLE_VERSION || record.abi > LANGUAGE_VERSION) problems.push(`${label} has tree-sitter abi ${record.abi}, outside ${MIN_COMPATIBLE_VERSION} to ${LANGUAGE_VERSION} that the runtime loads`);
  if (!online) return problems;
  const [, tag, name] = /\/releases\/download\/([^/]+)\/([^/]+)$/.exec(record.url) ?? [];
  const bytes = await getBytes(record.url);
  if (sha256(bytes) !== record.sha256) problems.push(`${label} wasm at ${record.url} does not match its sha256`);
  else if ((await publishedDigest({ repo: REGISTRY_REPO, tag: tag!, name: name!, bytes }))?.provenance !== "github-digest") problems.push(`${label} wasm carries no digest GitHub published for the registry release asset`);
  const language = await Language.load(bytes);
  if (language.abiVersion !== record.abi) problems.push(`${label} records abi ${record.abi} and its wasm loads as abi ${language.abiVersion}`);
  return problems;
}
