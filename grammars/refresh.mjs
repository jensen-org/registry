//! Brings the pinned grammars up to date: the newest settled release of each that attaches a loadable wasm, and every catalog grammar not pinned yet.

import { pMap } from "../lib.mjs";
import { githubCommitLatest } from "../latest.mjs";
import { defaultRepositories, repositoriesOf } from "./discover.mjs";
import { repoAddress } from "./hosts.mjs";
import { defaultIo, newestWasm, reclassify, versionOf } from "./upstream.mjs";

const MINIMUM_CATALOG = 250;
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export async function latestParsersPin(sources, io = { head: githubCommitLatest }) {
  return {
    ...sources,
    upstream: { ...sources.upstream, sha: await io.head(sources.upstream.repo) },
    language_pack: { ...sources.language_pack, sha: await io.head(sources.language_pack.repo) },
  };
}

export function requireCatalog(catalog, upstreams) {
  if (catalog.size < MINIMUM_CATALOG) throw new Error(`${upstreams} list ${catalog.size} grammars, fewer than the ${MINIMUM_CATALOG} expected, so a parsers file changed shape`);
}

export async function refreshSources({ sources, catalog, io = defaultIo, repositories = defaultRepositories, classify = reclassify, log = console.log, gaps = [] }) {
  const pinned = new Map(sources.grammars.map((grammar) => [grammar.id, grammar]));
  const releases = new Map();
  const releasesOf = (repo) => {
    if (!releases.has(repo)) releases.set(repo, io.releases(repo));
    return releases.get(repo);
  };
  const moved = [];
  const resolved = await pMap(
    [...catalog].filter(([, source]) => repoAddress(source.url).host === "github.com"),
    async ([id, source]) => {
      const before = pinned.get(id);
      let repo = null;
      let found = null;
      for (const candidate of await repositoriesOf(source.url, repositories)) {
        found = await newestWasm({ id, repo: candidate, releases: await releasesOf(candidate), io, gaps });
        if (found) {
          repo = candidate;
          break;
        }
      }
      if (!found && !before) return null;
      repo ??= before.repo ?? new URL(before.upstream_wasm.url).pathname.split("/").slice(1, 3).join("/");
      if (!found) gaps.push(`${id}: ${repo} has no settled release with a loadable wasm any more, so it stays at ${before.version}`);
      const same = !found || before?.upstream_wasm.tag === found.tag;
      const upstreamWasm = same ? (await classify({ grammar: before, io })).upstream_wasm : found;
      if (!same) moved.push(id);
      return {
        id,
        repo,
        version: versionOf(upstreamWasm.tag),
        revision: same && before.revision ? before.revision : await io.tagCommit(repo, upstreamWasm.tag),
        ...(source.location ? { location: source.location } : {}),
        ...(before?.inherit_queries ? { inherit_queries: before.inherit_queries } : {}),
        upstream_wasm: upstreamWasm,
      };
    },
    { concurrency: 8 },
  );
  const left = [...pinned.values()].filter((grammar) => !catalog.has(grammar.id));
  if (left.length) throw new Error(`${left.map((grammar) => grammar.id).join(", ")} are pinned but no catalog upstream lists them any more, so their pins have no source to follow`);
  const grammars = resolved.filter(Boolean).sort(byId);
  log(`${moved.length} grammars moved or became installable, ${grammars.length} grammars carry an upstream wasm`);
  return { ...sources, grammars };
}
