//! Lists the grammars of the catalog that no upstream release carries a wasm for, each pinned to a commit the registry builds from.

import { github, pMap, shape, thrown } from "../lib.ts";
import type { Pin, PinsFile, Query } from "../types/grammars.ts";
import type { CatalogSource } from "./discover.ts";
import { FULL_COMMIT, repoAddress } from "./hosts.ts";
import { collectQueries, defaultIo as queryIo, type QueriesIo } from "./queries.ts";

export const PINS_FILE = "grammars/pins.yaml";
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export type PinsIo = QueriesIo & { commit: (repo: string, ref: string) => Promise<string> };

const commitShape = shape({ properties: { sha: { type: "string" } }, additionalProperties: true });

export const defaultIo: PinsIo = {
  ...queryIo,
  commit: async (repo, ref) => commitShape(await github(`/repos/${repoAddress(repo).path}/commits/${encodeURIComponent(ref)}`), `${repo} commit ${ref}`).sha,
};

async function revisionOf(source: CatalogSource, io: PinsIo) {
  if (FULL_COMMIT.test(source.revision)) return source.revision;
  if (repoAddress(source.url).host !== "github.com") throw new Error(`${source.url} pins ${source.revision}, which is not a commit, and only github.com resolves a reference to one`);
  return io.commit(source.url, source.revision);
}

type Catalog = Map<string, CatalogSource>;

export async function pinSources({ catalog, installedIds, io = defaultIo, gaps = [] }: { catalog: Catalog; installedIds: Set<string>; io?: PinsIo; gaps?: string[] }) {
  const left: string[] = [];
  const found = await pMap(
    [...catalog].filter(([id]) => !installedIds.has(id)),
    async ([id, source]) => {
      try {
        const revision = await revisionOf(source, io);
        const pinned: Pin["source"] = { repo: source.url, revision, ...(source.location ? { location: source.location } : {}), ...(source.generate ? { generate: true } : {}) };
        return { id, revision, source: pinned };
      } catch (error) {
        return void left.push(`${id}: ${thrown(error).message}`);
      }
    },
    { concurrency: 8 },
  );
  gaps.push(...left);
  return { sources: found.filter((entry) => entry !== undefined).sort(byId), left };
}

type PinOptions = { catalog: Catalog; io?: PinsIo; log?: (line: string) => void; gaps?: string[] };

export async function pinEntries({ catalog, installedIds, io = defaultIo, log = console.log, gaps = [] }: PinOptions & { installedIds: Set<string> }): Promise<Pin[]> {
  const { sources, left } = await pinSources({ catalog, installedIds, io, gaps });
  const entries = await pMap(
    sources,
    async ({ id, revision, source }) => {
      const { queries } = await collectQueries({ grammar: { id, version: revision }, source: { repo: source.repo, revision, location: source.location }, io, gaps });
      return { id, version: revision, source, queries };
    },
    { concurrency: 8 },
  );
  log(`${entries.length} grammars are built from source, ${left.length} cannot be`);
  for (const line of left) log(`  ${line}`);
  return entries;
}

export async function trackPins({ catalog, installed, io = defaultIo, log = console.log, gaps = [] }: PinOptions & { installed: { id: string }[] }) {
  return pinEntries({ catalog, installedIds: new Set(installed.map((grammar) => grammar.id)), io, log, gaps });
}

type PublishedQuery = Partial<Omit<Query, "name">> & { name: string };
type PublishedPin = { id: string; version: string; source: { repo: string; revision: string }; queries: PublishedQuery[] };

export function pinsFileProblems({ published, installedIds }: { published: { grammars?: PublishedPin[] | PinsFile["grammars"] }; installedIds: Set<string> }) {
  const label = PINS_FILE;
  const problems: string[] = [];
  const grammars = published.grammars ?? [];
  const ids = grammars.map((entry) => entry.id);
  if (JSON.stringify(ids) !== JSON.stringify([...new Set(ids)].sort())) problems.push(`${label}: ids must be unique and sorted`);
  for (const entry of grammars) {
    if (installedIds.has(entry.id)) problems.push(`${label}: ${entry.id} is also an installable grammar`);
    if (!FULL_COMMIT.test(entry.source?.revision ?? "") || entry.version !== entry.source.revision) problems.push(`${label}: ${entry.id} is not pinned to a commit`);
    try {
      repoAddress(entry.source?.repo ?? "");
    } catch (error) {
      problems.push(`${label}: ${entry.id} ${thrown(error).message}`);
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
