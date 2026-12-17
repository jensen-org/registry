//! Brings the grammars that grammars/sources.yaml pins up to date: newer crate releases of the ones it lists and parsers it does not list yet.

import semver from "semver";
import { githubCommitLatest } from "../latest.mjs";
import { CRATES_PAUSE_MS, canonicalParser, defaultRepositories, pause, release, resolveCrates, wantedParsers } from "./discover.mjs";
import pMap from "p-map";
import { adoptUpstreamWasm, reclassify } from "./upstream.mjs";

const MINIMUM_PARSERS = 100;
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export async function latestParsersPin(sources, io = { head: githubCommitLatest }) {
  return { ...sources, upstream: { ...sources.upstream, sha: await io.head(sources.upstream.repo) } };
}

export function requireParsers(parsers, upstream) {
  if (parsers.size < MINIMUM_PARSERS) throw new Error(`${upstream.repo} at ${upstream.sha} lists ${parsers.size} parsers, fewer than the ${MINIMUM_PARSERS} expected, so its parsers file changed shape`);
}

export async function refreshSources({ sources, parsers, filetypes, lookup = release, resolve = resolveCrates, adopt = adoptUpstreamWasm, classify = reclassify, pauseMs = CRATES_PAUSE_MS, repositories = defaultRepositories, log = console.log, gaps = [] }) {
  const kept = [];
  const bumped = [];
  for (const grammar of sources.grammars) {
    const nvim = parsers.get(grammar.id);
    if (!nvim) {
      gaps.push(`${grammar.id}: nvim-treesitter no longer lists it, so it is not moved from ${grammar.version}`);
      kept.push(grammar);
      continue;
    }
    await pause(pauseMs);
    const latest = await lookup(grammar.crate, await canonicalParser(nvim, repositories));
    if (!latest) gaps.push(`${grammar.id}: crates.io lists no release of ${grammar.crate} published from its repository, so it stays at ${grammar.version}`);
    if (!latest || !semver.gt(latest, grammar.version)) {
      kept.push(grammar);
      continue;
    }
    const { upstream_wasm: previous, ...bare } = grammar;
    const { sources: next, adopted } = await adopt({ sources: { ...sources, grammars: [{ ...bare, version: latest }] }, parsers, log, gaps });
    if (adopted.length) {
      bumped.push(grammar.id);
      kept.push(next.grammars[0]);
    } else {
      kept.push({ ...grammar, upstream_wasm: previous });
    }
  }
  const known = new Set(kept.map((grammar) => grammar.id));
  const wanted = wantedParsers(parsers, filetypes).filter(([name]) => !known.has(name));
  const { added, skipped } = await resolve(wanted, { known, log, pauseMs, io: repositories });
  for (const { id, reason } of skipped) gaps.push(`${id}: ${reason}`);
  const { sources: withNew } = await adopt({ sources: { ...sources, grammars: added }, parsers, log, gaps });
  const fresh = withNew.grammars.filter((grammar) => grammar.upstream_wasm);
  const classified = await pMap(kept, (grammar) => (bumped.includes(grammar.id) ? grammar : classify({ grammar })), { concurrency: 8 });
  log(`${bumped.length} grammars moved to a newer release, ${fresh.length} parsers are installable for the first time`);
  return { ...sources, grammars: [...classified, ...fresh].sort(byId) };
}
