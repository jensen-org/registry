//! Renders each hosted query of a grammar from its pointer and packs the installable ones into the deterministic queries bundle.

import { zipSync } from "fflate";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, conforming, pMap, readYaml, sha256, thrown } from "../lib.ts";
import type { Query } from "../types/grammars.ts";
import type { SourceGrammar } from "./discover.ts";
import { readSources } from "./lock.ts";
import { REGISTRY_REPO } from "./built.ts";
import { releaseDigests } from "../tools/sources/fetch.ts";
import { joinChain } from "../tools/sources/editorqueries.ts";
import { generateQueries } from "./generate.ts";
import { defaultIo, nodeTypesOf, type QueriesIo, type Source } from "./queries.ts";
import { languageOf } from "./compiles.ts";
import { derivedText, readConfig } from "./config.ts";

export const BUNDLE_NAME = "queries.zip";
const FIXED_TIME = new Date("2000-01-01T00:00:00Z");
type RenderQuery = Omit<Query, "name"> & { name: string };
export type RenderEntry = { id: string; url?: string; sha256?: string; queries?: RenderQuery[]; source?: Source; built?: Source };
export type Target = { entry: RenderEntry; source: Source };
type Bundle = { url: string; sha256: string };
type Published = { queries_bundle?: Bundle; grammars: { id: string; queries?: RenderQuery[] }[] };

const repoUrl = (repo: string) => (repo.startsWith("https://") ? repo : `https://github.com/${repo}`);

export const sourceOf = (grammar: Pick<SourceGrammar, "repo" | "revision" | "location">): Source => ({ repo: `https://github.com/${grammar.repo}`, revision: grammar.revision!, location: grammar.location });

export const hostedQueries = <Hosted extends { path?: string }>(entry: { queries?: Hosted[] }) => (entry.queries ?? []).filter((query) => query.path);

export const bundleUrl = (sha: string) => `https://github.com/jensen-org/registry/releases/download/queries-${sha.slice(0, 12)}/${BUNDLE_NAME}`;

export const queriesZip = (files: Map<string, Uint8Array | undefined>) => Buffer.from(zipSync(Object.fromEntries([...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, bytes]): [string, Uint8Array] => [path, bytes!])), { level: 9, mtime: FIXED_TIME }));

export async function renderQueries({ targets, io = defaultIo }: { targets: Target[]; io?: QueriesIo }) {
  const memo = new Map<string, ReturnType<typeof nodeTypesOf>>();
  const once = (key: string, make: () => ReturnType<typeof nodeTypesOf>) => {
    if (!memo.has(key)) memo.set(key, make());
    return memo.get(key)!;
  };
  const bytesOf = async (repo: string, revision: string, path: string) => {
    const bytes = await io.raw(repoUrl(repo), revision, path);
    if (bytes === null) throw new Error(`${repo} holds no ${path} at ${revision}`);
    return bytes;
  };
  const raw = async (repo: string, revision: string, path: string) => (await bytesOf(repo, revision, path)).toString("utf8");
  const nodeTypes = (source: Source) => once(`node-types:${source.repo}@${source.revision}/${source.location ?? ""}`, () => nodeTypesOf(source, io));
  const files = new Map<string, Buffer>();
  const problems: string[] = [];
  type Job = Target & { query: RenderQuery };
  const keep = ({ entry, query }: Job, text: string | Buffer) => {
    const bytes = Buffer.from(text);
    if (sha256(bytes) !== query.sha256) problems.push(`${entry.id} ${query.name} renders to ${sha256(bytes)}, its pointer records ${query.sha256}`);
    else files.set(query.path!, bytes);
  };
  const jobs = targets.flatMap(({ entry, source }) => hostedQueries(entry).map((query) => ({ entry, source, query })));
  await pMap(
    jobs,
    async (job) => {
      const { entry, source, query } = job;
      try {
        if (query.derived) return keep(job, derivedText({ name: query.name, config: readConfig(), id: entry.id, language: await languageOf({ id: entry.id, url: entry.url!, sha256: entry.sha256! }) }));
        const vendor = query.vendor;
        if (vendor) return keep(job, `${joinChain(await Promise.all(vendor.paths.map((path) => raw(vendor.repo, vendor.revision, path))))}\n`);
        if (query.generated) {
          const types = await nodeTypes(source);
          if (!types) throw new Error(`${source.repo} publishes no src/node-types.json at ${source.revision}`);
          return keep(job, generateQueries(types, [query.name])[query.name] ?? "");
        }
        if (query.upstream) return keep(job, await bytesOf(query.upstream.repo, query.upstream.revision, query.upstream.path));
        const inputs = await Promise.all(
          query.compose!.map(async (input) => {
            const bytes = await bytesOf(input.repo, input.revision, input.path);
            if (sha256(bytes) !== input.sha256) throw new Error(`${input.path} of ${input.repo} does not match its sha256`);
            return bytes.toString("utf8");
          }),
        );
        return keep(job, inputs.join("\n"));
      } catch (error) {
        problems.push(`${entry.id} ${query.name} cannot be rendered: ${thrown(error).message}`);
      }
    },
    { concurrency: 16 },
  );
  return { files, problems };
}

export const bundleFiles = (published: Published, files: Map<string, Buffer>) => new Map(published.grammars.flatMap((grammar) => hostedQueries(grammar)).map((query): [string, Buffer | undefined] => [query.path!, files.get(query.path!)]));

export function bundleProblems({ published, files }: { published: Published; files: Map<string, Buffer> | null }) {
  const bundle = published.queries_bundle;
  if (!bundle) return [`grammars/grammars.yaml: has no queries_bundle, run npm run track`];
  const problems: string[] = [];
  if (bundle.url !== bundleUrl(bundle.sha256)) problems.push(`grammars/grammars.yaml: queries_bundle url is not the queries release named by its sha256`);
  if (files) {
    const members = bundleFiles(published, files);
    if ([...members.values()].every(Boolean) && sha256(queriesZip(members)) !== bundle.sha256) problems.push(`grammars/grammars.yaml: the queries rendered from their pointers pack to another digest than queries_bundle, run npm run track`);
  }
  return problems;
}

export const targetsOf = ({ entries, sources, pinned }: { entries: Map<string, RenderEntry>; sources: { grammars: SourceGrammar[] }; pinned: { grammars?: (RenderEntry & { source: Source })[] } }): Target[] => [
  ...sources.grammars.map((grammar) => ({ entry: entries.get(grammar.id)!, source: sourceOf(grammar) })).filter(({ entry }) => entry),
  ...[...(pinned.grammars ?? []), ...[...entries.values()].filter((entry) => "provenance" in entry && entry.provenance === "jensen-built")].map((entry) => ({ entry, source: (entry.source ?? entry.built)! })),
];

export async function buildBundle({ io = defaultIo }: { io?: QueriesIo } = {}) {
  const published = conforming("grammars/schema.json#installableFile", readYaml("grammars/grammars.yaml"), "grammars/grammars.yaml");
  const entries = new Map(published.grammars.map((entry) => [entry.id, entry]));
  const { files, problems } = await renderQueries({ targets: targetsOf({ entries, sources: readSources(), pinned: conforming("grammars/schema.json#pinsFile", readYaml("grammars/pins.yaml"), "grammars/pins.yaml") }), io });
  if (problems.length) throw new Error(problems.join("\n"));
  const zip = queriesZip(bundleFiles(published, files));
  if (sha256(zip) !== published.queries_bundle.sha256) throw new Error(`the queries pack to ${sha256(zip)}, grammars/grammars.yaml records ${published.queries_bundle.sha256}`);
  mkdirSync(join(ROOT, "dist"), { recursive: true });
  writeFileSync(join(ROOT, "dist", BUNDLE_NAME), zip);
  return { tag: `queries-${published.queries_bundle.sha256.slice(0, 12)}`, name: BUNDLE_NAME };
}

export async function verifyBundle({ published, digests = releaseDigests }: { published: { queries_bundle: Bundle }; digests?: typeof releaseDigests }) {
  const { sha256: expected, url } = published.queries_bundle;
  const tag = `queries-${expected.slice(0, 12)}`;
  const actual = (await digests(REGISTRY_REPO, tag)).get(BUNDLE_NAME);
  if (url !== bundleUrl(expected)) return { problems: [`queries_bundle url is not ${bundleUrl(expected)}`], tags: [] };
  if (actual !== expected) return { problems: [`release ${tag} publishes ${actual ?? "no queries.zip"} and grammars/grammars.yaml records ${expected}`], tags: [] };
  return { problems: [], tags: [tag] };
}
