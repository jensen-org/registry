//! Renders each hosted query of a grammar from its pointer and packs the installable ones into the deterministic queries bundle.

import { zipSync } from "fflate";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, pMap, readYaml, sha256 } from "../lib.mjs";
import { REGISTRY_REPO } from "./built.mjs";
import { releaseDigests } from "../tools/sources/fetch.mjs";
import { joinChain } from "../tools/sources/editorqueries.mjs";
import { generateQueries } from "./generate.mjs";
import { defaultIo, nodeTypesOf } from "./queries.mjs";
import { languageOf } from "./compiles.mjs";
import { configText, readConfig } from "./config.mjs";

export const BUNDLE_NAME = "queries.zip";
const FIXED_TIME = new Date("2000-01-01T00:00:00Z");
const repoUrl = (repo) => (repo.startsWith("https://") ? repo : `https://github.com/${repo}`);

export const sourceOf = (grammar) => ({ repo: `https://github.com/${grammar.repo}`, revision: grammar.revision, location: grammar.location });

export const hostedQueries = (entry) => (entry.queries ?? []).filter((query) => query.path);

export const bundleUrl = (sha) => `https://github.com/jensen-org/registry/releases/download/queries-${sha.slice(0, 12)}/${BUNDLE_NAME}`;

export const queriesZip = (files) => Buffer.from(zipSync(Object.fromEntries([...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, bytes]) => [path, bytes])), { level: 9, mtime: FIXED_TIME }));

export async function renderQueries({ targets, io = defaultIo }) {
  const memo = new Map();
  const once = (key, make) => {
    if (!memo.has(key)) memo.set(key, make());
    return memo.get(key);
  };
  const bytesOf = async (repo, revision, path) => {
    const bytes = await io.raw(repoUrl(repo), revision, path);
    if (bytes === null) throw new Error(`${repo} holds no ${path} at ${revision}`);
    return bytes;
  };
  const raw = async (repo, revision, path) => (await bytesOf(repo, revision, path)).toString("utf8");
  const nodeTypes = (source) => once(`node-types:${source.repo}@${source.revision}/${source.location ?? ""}`, () => nodeTypesOf(source, io));
  const files = new Map();
  const problems = [];
  const keep = ({ entry, query }, text) => {
    const bytes = Buffer.from(text);
    if (sha256(bytes) !== query.sha256) problems.push(`${entry.id} ${query.name} renders to ${sha256(bytes)}, its pointer records ${query.sha256}`);
    else files.set(query.path, bytes);
  };
  const jobs = targets.flatMap(({ entry, source }) => hostedQueries(entry).map((query) => ({ entry, source, query })));
  await pMap(
    jobs,
    async (job) => {
      const { entry, source, query } = job;
      try {
        if (query.derived) return keep(job, configText({ config: readConfig(), id: entry.id, language: await languageOf(entry) }));
        if (query.local) return keep(job, readFileSync(join(ROOT, query.local)));
        if (query.vendor) return keep(job, `${joinChain(await Promise.all(query.vendor.paths.map((path) => raw(query.vendor.repo, query.vendor.revision, path))))}\n`);
        if (query.generated) {
          const types = await nodeTypes(source);
          if (!types) throw new Error(`${source.repo} publishes no src/node-types.json at ${source.revision}`);
          return keep(job, generateQueries(types, [query.name])[query.name] ?? "");
        }
        if (query.upstream) return keep(job, await bytesOf(query.upstream.repo, query.upstream.revision, query.upstream.path));
        const inputs = await Promise.all(
          query.compose.map(async (input) => {
            const bytes = await bytesOf(input.repo, input.revision, input.path);
            if (sha256(bytes) !== input.sha256) throw new Error(`${input.path} of ${input.repo} does not match its sha256`);
            return bytes.toString("utf8");
          }),
        );
        return keep(job, inputs.join("\n"));
      } catch (error) {
        problems.push(`${entry.id} ${query.name} cannot be rendered: ${error.message}`);
      }
    },
    { concurrency: 16 },
  );
  return { files, problems };
}

export const bundleFiles = (published, files) => new Map(published.grammars.flatMap(hostedQueries).map((query) => [query.path, files.get(query.path)]));

export function bundleProblems({ published, files }) {
  const bundle = published.queries_bundle;
  if (!bundle) return [`grammars/grammars.yaml: has no queries_bundle, run npm run track`];
  const problems = [];
  if (bundle.url !== bundleUrl(bundle.sha256)) problems.push(`grammars/grammars.yaml: queries_bundle url is not the queries release named by its sha256`);
  if (files) {
    const members = bundleFiles(published, files);
    if ([...members.values()].every(Boolean) && sha256(queriesZip(members)) !== bundle.sha256) problems.push(`grammars/grammars.yaml: the queries rendered from their pointers pack to another digest than queries_bundle, run npm run track`);
  }
  return problems;
}

export const targetsOf = ({ entries, sources, pinned }) => [
  ...sources.grammars.map((grammar) => ({ entry: entries.get(grammar.id), source: sourceOf(grammar) })).filter(({ entry }) => entry),
  ...[...(pinned.grammars ?? []), ...[...entries.values()].filter((entry) => entry.provenance === "jensen-built")].map((entry) => ({ entry, source: entry.source ?? entry.built })),
];

export async function buildBundle({ io = defaultIo } = {}) {
  const published = readYaml("grammars/grammars.yaml");
  const entries = new Map(published.grammars.map((entry) => [entry.id, entry]));
  const { files, problems } = await renderQueries({ targets: targetsOf({ entries, sources: readYaml("grammars/sources.yaml"), pinned: readYaml("grammars/pins.yaml") }), io });
  if (problems.length) throw new Error(problems.join("\n"));
  const zip = queriesZip(bundleFiles(published, files));
  if (sha256(zip) !== published.queries_bundle.sha256) throw new Error(`the queries pack to ${sha256(zip)}, grammars/grammars.yaml records ${published.queries_bundle.sha256}`);
  mkdirSync(join(ROOT, "dist"), { recursive: true });
  writeFileSync(join(ROOT, "dist", BUNDLE_NAME), zip);
  return { tag: `queries-${published.queries_bundle.sha256.slice(0, 12)}`, name: BUNDLE_NAME };
}

export async function verifyBundle({ published, digests = releaseDigests }) {
  const { sha256: expected, url } = published.queries_bundle;
  const tag = `queries-${expected.slice(0, 12)}`;
  const actual = (await digests(REGISTRY_REPO, tag)).get(BUNDLE_NAME);
  if (url !== bundleUrl(expected)) return { problems: [`queries_bundle url is not ${bundleUrl(expected)}`], tags: [] };
  if (actual !== expected) return { problems: [`release ${tag} publishes ${actual ?? "no queries.zip"} and grammars/grammars.yaml records ${expected}`], tags: [] };
  return { problems: [], tags: [tag] };
}
