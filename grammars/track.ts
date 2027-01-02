//! Tracks every grammar of the catalog: the pinned upstream wasm of those a release carries, the source pin of the others, and the queries of both.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PINS_FILE, trackPins } from "./pins.ts";
import { BUILT_FILE, UNBUILDABLE_FILE, builtEntry, isUnbuildable, loadLedger, loadUnbuildable, recordFor } from "./built.ts";
import { SOURCES_FILE, loadCatalog } from "./discover.ts";
import { readSources } from "./lock.ts";
import { latestParsersPin, refreshSources, requireCatalog } from "./refresh.ts";
import { QUERIES_DIR, collectQueries, composeQueries, hostedFile, queryPath, writeQuery } from "./queries.ts";
import { bundleUrl, hostedQueries, queriesZip, sourceOf } from "./render.ts";
import { compilerFor, languageOf } from "./compiles.ts";
import { derivedText, readConfig } from "./config.ts";
import { scopesOf, vendorEntries, withUnavailable } from "./vendor.ts";
import { repoFiles } from "../tools/sources/fetch.ts";
import { ROOT, SCHEMA_VERSION, dump, dumpLines, pMap, readYaml, schemaHeader, sha256, shape, writeText } from "../lib.ts";
import type { Installable, Query, UnavailableQuery } from "../types/grammars.ts";
import type { Config, QuerySource as Source, SourceGrammar, Sources, Versioned } from "../interfaces/grammars.ts";

export const GRAMMARS_FILE = "grammars/grammars.yaml";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const pinShape = { properties: { repo: text, sha: text }, ...open } as const;
const filetypesShape = shape({ properties: { filetypes: { elements: { properties: { id: text }, optionalProperties: { grammar: text }, ...open } }, upstream: pinShape }, ...open });
const upstreamsShape = shape({ properties: { sources: { properties: { helix: pinShape, nvimts: pinShape }, ...open } }, ...open });
const previousShape = shape({
  optionalProperties: { grammars: { elements: { properties: { id: text }, optionalProperties: { queries: { elements: { properties: { name: text }, ...open } } }, ...open } } },
  ...open,
});

export function installableEntry(grammar: SourceGrammar, queries: Query[]): Installable {
  const up = grammar.upstream_wasm;
  return { id: grammar.id, version: grammar.version, url: up.url, sha256: up.sha256, provenance: up.provenance, abi: up.abi!, ...(up.attested ? { attested: up.attested } : {}), ...(up.computed ? { computed: up.computed } : {}), queries };
}

async function installableQueries({ sources, gaps }: { sources: Sources; gaps: string[] }) {
  const done = new Map<string, Query[]>();
  const collected = new Map(await pMap(sources.grammars, async (grammar) => [grammar.id, await collectQueries({ grammar, source: sourceOf(grammar), gaps })], { concurrency: 8 }));
  const own = new Map([...collected].map(([id, found]) => [id, found.queries]));
  const ordered = [...sources.grammars].sort((a, b) => (a.inherit_queries ? 1 : 0) - (b.inherit_queries ? 1 : 0));
  for (const grammar of ordered) {
    const mine = own.get(grammar.id)!;
    const parents = (grammar.inherit_queries ?? []).map((id) => {
      if (!done.has(id)) throw new Error(`${grammar.id} inherits queries from ${id}, which grammars/sources.yaml does not list`);
      return { id, queries: done.get(id)! };
    });
    const composed = parents.length ? composeQueries({ grammar, queries: mine.filter((query) => !query.generated), parents }) : [];
    done.set(grammar.id, [...mine.filter((query) => !composed.some((entry) => entry.name === query.name)), ...composed]);
  }
  return { done, unavailable: new Map([...collected].map(([id, found]) => [id, found.unavailable])) };
}

async function withDerived(config: Config, entry: Installable): Promise<Installable> {
  const names = [config.grammars[entry.id] && "config", config.injections[entry.id] && "injections"].filter((name): name is string => Boolean(name));
  if (!names.length) return entry;
  const language = await languageOf(entry);
  const derived = names.map((name) => {
    const text = derivedText({ name, config, id: entry.id, language });
    writeQuery(entry, name, text);
    return { name: name === "config" ? ("config" as const) : ("injections" as const), path: queryPath(entry, name), sha256: sha256(text), derived: true as const };
  });
  return { ...entry, queries: [...entry.queries.filter((query) => !names.includes(query.name)), ...derived] };
}

export async function trackGrammars({ log = console.log, move = true }: { log?: (line: string) => void; move?: boolean } = {}) {
  rmSync(join(ROOT, QUERIES_DIR), { recursive: true, force: true });
  const filetypes = filetypesShape(readYaml("tools/filetypes.yaml"), "tools/filetypes.yaml");
  const pinned = move ? await latestParsersPin(readSources()) : readSources();
  const { catalog, conflicts } = await loadCatalog({ sources: pinned, filetypes });
  requireCatalog(catalog, `${pinned.upstream.repo}, ${filetypes.upstream.repo} and ${pinned.language_pack.repo}`);
  const gaps = [...conflicts];
  const sources = move ? await refreshSources({ sources: pinned, catalog, gaps }) : pinned;
  if (move) writeText(SOURCES_FILE, dumpLines(sources, "grammars"));
  const previous = new Map(existsSync(join(ROOT, GRAMMARS_FILE)) ? (previousShape(readYaml(GRAMMARS_FILE), GRAMMARS_FILE).grammars ?? []).map((entry): [string, { queries?: { name: string }[] }] => [entry.id, entry]) : []);
  const { done: queries, unavailable: leafless } = await installableQueries({ sources, gaps });
  const upstream = upstreamsShape(readYaml("tools/upstreams.yaml"), "tools/upstreams.yaml").sources;
  const trees = { helix: await repoFiles(upstream.helix.repo, upstream.helix.sha), nvimts: await repoFiles(upstream.nvimts.repo, upstream.nvimts.sha) };
  const report: { counts: Record<string, number>; captures: Record<string, string[]> } = { counts: {}, captures: {} };
  const vendor = { filetypes: filetypes.filetypes, trees, pins: upstream, scopes: scopesOf(trees.helix), gaps, report };
  const vendored = async (grammar: Versioned, source: Source, compile?: (text: string) => Promise<string | null>) => vendorEntries({ grammar, source, ...vendor, compile });
  const entries = await pMap(
    sources.grammars,
    async (grammar) => {
      const { entries: found, unavailable } = await vendored(grammar, sourceOf(grammar), await compilerFor({ id: grammar.id, url: grammar.upstream_wasm.url, sha256: grammar.upstream_wasm.sha256 }));
      const own = [...queries.get(grammar.id)!, ...found];
      const lacking = own.some((query) => query.name === "imports") ? [] : leafless.get(grammar.id);
      const reasons: UnavailableQuery[] = [...lacking!, ...(unavailable ?? [])];
      return { ...installableEntry(grammar, own), ...(reasons.length ? { unavailable: reasons } : {}) };
    },
    { concurrency: 8 },
  );
  const withoutHighlights = (grammars: { queries?: { name: string }[] }[]) => grammars.filter((grammar) => !grammar.queries!.some((query) => query.name === "highlights")).length;
  log(`installable grammars with no highlights query: ${withoutHighlights([...previous.values()])} before, ${withoutHighlights(entries)} after`);
  const unfinished = await trackPins({ catalog, installed: entries, gaps });
  const sourceOnly = await pMap(unfinished, async (entry) => ({ ...entry, queries: [...entry.queries, ...(await vendored(entry, entry.source)).entries] }), { concurrency: 8 });
  const ledger = loadLedger();
  if (move) {
    writeText(BUILT_FILE, schemaHeader("grammars", "builtFile") + dump({ schema_version: SCHEMA_VERSION, grammars: ledger }));
    const known = loadUnbuildable();
    const current = known.filter((entry) => sourceOnly.some((pin) => isUnbuildable([entry], pin)));
    if (current.length < known.length) writeText(UNBUILDABLE_FILE, schemaHeader("grammars", "unbuildableFile") + dumpLines({ schema_version: SCHEMA_VERSION, grammars: current }, "grammars"));
  }
  const built = sourceOnly.filter((entry) => recordFor(ledger, entry)).map((entry) => builtEntry(recordFor(ledger, entry)!, entry));
  const pins = sourceOnly.map(withUnavailable);
  const config = readConfig();
  const installable = (await pMap([...entries, ...built], (entry) => withDerived(config, withUnavailable(entry)), { concurrency: 4 })).sort((a, b) => (a.id < b.id ? -1 : 1));
  const digest = sha256(queriesZip(new Map(installable.flatMap((entry) => hostedQueries(entry)).map((query): [string, Buffer] => [query.path!, readFileSync(hostedFile(query.path!))]))));
  writeText(GRAMMARS_FILE, schemaHeader("grammars", "installableFile") + dump({ schema_version: SCHEMA_VERSION, queries_bundle: { url: bundleUrl(digest), sha256: digest }, grammars: installable }));
  writeText(PINS_FILE, schemaHeader("grammars", "pinsFile") + dump({ schema_version: SCHEMA_VERSION, grammars: pins }));
  return { entries: installable, pins, gaps: [...new Set(gaps)].sort(), vendor: vendor.report };
}
