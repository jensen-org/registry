//! Lists the grammars of the catalog that no upstream release carries a wasm for, each pinned to a commit the registry builds from.

import pMap from "p-map";
import { github } from "../lib.mjs";
import { FULL_COMMIT, repoAddress } from "./hosts.mjs";
import { collectQueries, defaultIo as queryIo } from "./queries.mjs";

export const PINS_FILE = "grammars/pins.yaml";
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const defaultIo = {
  ...queryIo,
  commit: async (repo, ref) => (await github(`/repos/${repoAddress(repo).path}/commits/${encodeURIComponent(ref)}`)).sha,
};

async function revisionOf(source, io) {
  if (FULL_COMMIT.test(source.revision)) return source.revision;
  if (repoAddress(source.url).host !== "github.com") throw new Error(`${source.url} pins ${source.revision}, which is not a commit, and only github.com resolves a reference to one`);
  return io.commit(source.url, source.revision);
}

export async function pinEntries({ catalog, installedIds, io = defaultIo, log = console.log, gaps = [] }) {
  const left = [];
  const entries = await pMap(
    [...catalog].filter(([id]) => !installedIds.has(id)),
    async ([id, source]) => {
      let revision;
      try {
        revision = await revisionOf(source, io);
      } catch (error) {
        return void left.push(`${id}: ${error.message}`);
      }
      const location = source.location;
      const { queries } = await collectQueries({ grammar: { id, version: revision }, source: { repo: source.url, revision, location }, io, gaps });
      return { id, version: revision, source: { repo: source.url, revision, ...(location ? { location } : {}), ...(source.generate ? { generate: true } : {}) }, queries };
    },
    { concurrency: 8 },
  );
  log(`${entries.length - left.length} grammars are built from source, ${left.length} cannot be`);
  for (const line of left) {
    log(`  ${line}`);
    gaps.push(line);
  }
  return entries.filter(Boolean).sort(byId);
}

export async function trackPins({ catalog, installed, io = defaultIo, log = console.log, gaps = [] }) {
  return pinEntries({ catalog, installedIds: new Set(installed.map((grammar) => grammar.id)), io, log, gaps });
}

export function pinsFileProblems({ published, installedIds }) {
  const label = PINS_FILE;
  const problems = [];
  const grammars = published.grammars ?? [];
  const ids = grammars.map((entry) => entry.id);
  if (JSON.stringify(ids) !== JSON.stringify([...new Set(ids)].sort())) problems.push(`${label}: ids must be unique and sorted`);
  for (const entry of grammars) {
    if (installedIds.has(entry.id)) problems.push(`${label}: ${entry.id} is also an installable grammar`);
    if (!FULL_COMMIT.test(entry.source?.revision ?? "") || entry.version !== entry.source.revision) problems.push(`${label}: ${entry.id} is not pinned to a commit`);
    try {
      repoAddress(entry.source?.repo ?? "");
    } catch (error) {
      problems.push(`${label}: ${entry.id} ${error.message}`);
    }
    for (const query of entry.queries) {
      if (!/^[0-9a-f]{64}$/.test(query.sha256 ?? "")) problems.push(`${label}: ${entry.id} ${query.name} has no sha256`);
      if (query.path !== `${entry.id}/${entry.version}/${query.name}.scm`) problems.push(`${label}: ${entry.id} ${query.name} is hosted at ${query.path}, not at its own id, version and name`);
      if ([query.vendor, query.upstream, query.generated, query.compose].filter(Boolean).length !== 1) problems.push(`${label}: ${entry.id} ${query.name} must name exactly one of vendor, upstream, generated or compose`);
      if (query.upstream && (query.upstream.repo !== entry.source?.repo || query.upstream.revision !== entry.source?.revision)) problems.push(`${label}: ${entry.id} ${query.name} does not come from its repository at the pinned commit`);
    }
  }
  return problems;
}
