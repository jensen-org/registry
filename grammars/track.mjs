//! Tracks every grammar of the catalog: the pinned upstream wasm of those a release carries, the source pin of the others, and the queries of both.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PINS_FILE, trackPins } from "./pins.mjs";
import { BUILT_FILE, builtEntry, loadLedger, recordFor } from "./built.mjs";
import { SOURCES_FILE, loadCatalog } from "./discover.mjs";
import { latestParsersPin, refreshSources, requireCatalog } from "./refresh.mjs";
import { QUERIES_DIR, collectQueries, composeQueries, hostedFile, queryPath, writeQuery } from "./queries.mjs";
import { bundleUrl, hostedQueries, queriesZip, sourceOf } from "./render.mjs";
import { compilerFor, languageOf } from "./compiles.mjs";
import { derivedText, readConfig } from "./config.mjs";
import { scopesOf, vendorEntries, withUnavailable } from "./vendor.mjs";
import { repoFiles } from "../tools/sources/fetch.mjs";
import { ROOT, SCHEMA_VERSION, dump, dumpLines, pMap, readYaml, schemaHeader, sha256, writeText } from "../lib.mjs";

export const GRAMMARS_FILE = "grammars/grammars.yaml";

export function installableEntry(grammar, queries) {
  const up = grammar.upstream_wasm;
  return { id: grammar.id, version: grammar.version, url: up.url, sha256: up.sha256, provenance: up.provenance, abi: up.abi, ...(up.attested ? { attested: up.attested } : {}), ...(up.computed ? { computed: up.computed } : {}), queries };
}

async function installableQueries({ sources, gaps }) {
  const done = new Map();
  const collected = new Map(await pMap(sources.grammars, async (grammar) => [grammar.id, await collectQueries({ grammar, source: sourceOf(grammar), gaps })], { concurrency: 8 }));
  const own = new Map([...collected].map(([id, found]) => [id, found.queries]));
  const ordered = [...sources.grammars].sort((a, b) => (a.inherit_queries ? 1 : 0) - (b.inherit_queries ? 1 : 0));
  for (const grammar of ordered) {
    const mine = own.get(grammar.id);
    const parents = (grammar.inherit_queries ?? []).map((id) => {
      if (!done.has(id)) throw new Error(`${grammar.id} inherits queries from ${id}, which grammars/sources.yaml does not list`);
      return { id, queries: done.get(id) };
    });
    const composed = parents.length ? composeQueries({ grammar, queries: mine.filter((query) => !query.generated), parents }) : [];
    done.set(grammar.id, [...mine.filter((query) => !composed.some((entry) => entry.name === query.name)), ...composed]);
  }
  return { done, unavailable: new Map([...collected].map(([id, found]) => [id, found.unavailable])) };
}

async function withDerived(config, entry) {
  const names = [config.grammars[entry.id] && "config", config.injections[entry.id] && "injections"].filter(Boolean);
  if (!names.length) return entry;
  const language = await languageOf(entry);
  const derived = names.map((name) => {
    const text = derivedText({ name, config, id: entry.id, language });
    writeQuery(entry, name, text);
    return { name, path: queryPath(entry, name), sha256: sha256(text), derived: true };
  });
  return { ...entry, queries: [...entry.queries.filter((query) => !names.includes(query.name)), ...derived] };
}

export async function trackGrammars({ log = console.log, move = true } = {}) {
  rmSync(join(ROOT, QUERIES_DIR), { recursive: true, force: true });
  const filetypes = readYaml("tools/filetypes.yaml");
  const pinned = move ? await latestParsersPin(readYaml(SOURCES_FILE)) : readYaml(SOURCES_FILE);
  const { catalog, conflicts } = await loadCatalog({ sources: pinned, filetypes });
  requireCatalog(catalog, `${pinned.upstream.repo}, ${filetypes.upstream.repo} and ${pinned.language_pack.repo}`);
  const gaps = [...conflicts];
  const sources = move ? await refreshSources({ sources: pinned, catalog, gaps }) : pinned;
  if (move) writeText(SOURCES_FILE, dumpLines(sources, "grammars"));
  const previous = new Map(existsSync(join(ROOT, GRAMMARS_FILE)) ? (readYaml(GRAMMARS_FILE).grammars ?? []).map((entry) => [entry.id, entry]) : []);
  const { done: queries, unavailable: leafless } = await installableQueries({ sources, gaps });
  const upstream = readYaml("tools/upstreams.yaml").sources;
  const trees = { helix: await repoFiles(upstream.helix.repo, upstream.helix.sha), nvimts: await repoFiles(upstream.nvimts.repo, upstream.nvimts.sha) };
  const vendor = { filetypes: filetypes.filetypes, trees, pins: upstream, scopes: scopesOf(trees.helix), gaps, report: { counts: {}, captures: {} } };
  const vendored = async (grammar, source, compile) => vendorEntries({ grammar, source, ...vendor, compile });
  const entries = await pMap(
    sources.grammars,
    async (grammar) => {
      const { entries: found, unavailable } = await vendored(grammar, sourceOf(grammar), await compilerFor({ id: grammar.id, url: grammar.upstream_wasm.url, sha256: grammar.upstream_wasm.sha256 }));
      const own = [...queries.get(grammar.id), ...found];
      const lacking = own.some((query) => query.name === "imports") ? [] : leafless.get(grammar.id);
      const reasons = [...lacking, ...(unavailable ?? [])];
      return { ...installableEntry(grammar, own), ...(reasons.length ? { unavailable: reasons } : {}) };
    },
    { concurrency: 8 },
  );
  const withoutHighlights = (grammars) => grammars.filter((grammar) => !grammar.queries.some((query) => query.name === "highlights")).length;
  log(`installable grammars with no highlights query: ${withoutHighlights([...previous.values()])} before, ${withoutHighlights(entries)} after`);
  const unfinished = await trackPins({ catalog, installed: entries, gaps });
  const sourceOnly = await pMap(unfinished, async (entry) => ({ ...entry, queries: [...entry.queries, ...(await vendored(entry, entry.source)).entries] }), { concurrency: 8 });
  const ledger = loadLedger();
  if (move) writeText(BUILT_FILE, schemaHeader("grammars", "builtFile") + dump({ schema_version: SCHEMA_VERSION, grammars: ledger }));
  const built = sourceOnly.filter((entry) => recordFor(ledger, entry)).map((entry) => builtEntry(recordFor(ledger, entry), entry));
  const pins = sourceOnly.map(withUnavailable);
  const config = readConfig();
  const installable = (await pMap([...entries, ...built], (entry) => withDerived(config, withUnavailable(entry)), { concurrency: 4 })).sort((a, b) => (a.id < b.id ? -1 : 1));
  const digest = sha256(queriesZip(new Map(installable.flatMap(hostedQueries).map((query) => [query.path, readFileSync(hostedFile(query.path))]))));
  writeText(GRAMMARS_FILE, schemaHeader("grammars", "installableFile") + dump({ schema_version: SCHEMA_VERSION, queries_bundle: { url: bundleUrl(digest), sha256: digest }, grammars: installable }));
  writeText(PINS_FILE, schemaHeader("grammars", "pinsFile") + dump({ schema_version: SCHEMA_VERSION, grammars: pins }));
  return { entries: installable, pins, gaps: [...new Set(gaps)].sort(), vendor: vendor.report };
}
