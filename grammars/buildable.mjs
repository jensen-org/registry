import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import pMap from "p-map";
import { ROOT, SCHEMA_VERSION, dump, getBytes, github, readYaml, sha256, writeText, schemaHeader } from "../lib.mjs";
import { canonical, loadParsers, repoPath } from "./discover.mjs";
import { GENERATED_NAMES, generateQueries } from "./generate.mjs";
import { queryEntries, queryPath, writeQuery } from "./track.mjs";

export const BUILDABLE_FILE = "grammars/buildable.yaml";
export const BUILDABLE_REASON = /^no wasm published upstream|^no crates\.io release|has no grammar at|above the \d+ MB/;
const UPSTREAM_QUERIES = ["tags", "locals", "injections", "imports"];
const FULL_SHA = /^[0-9a-f]{40}$/;
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const isBuildable = (skipped) => BUILDABLE_REASON.test(skipped.reason);

export const defaultIo = {
  commit: async (repo, ref) => (await github(`/repos/${repo}/commits/${encodeURIComponent(ref)}`)).sha,
  async raw(repo, revision, path) {
    try {
      return await getBytes(`https://raw.githubusercontent.com/${repo}/${revision}/${path}`);
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  },
};

async function generatedQueries(grammar, repo, location, upstream, io) {
  const missing = GENERATED_NAMES.filter((name) => !upstream.some((query) => query.name === name));
  for (const name of GENERATED_NAMES.filter((candidate) => !missing.includes(candidate))) rmSync(join(ROOT, queryPath(grammar, name)), { force: true });
  const fresh = missing.filter((name) => !existsSync(join(ROOT, queryPath(grammar, name))));
  const bytes = fresh.length ? await io.raw(repo, grammar.version, [location, "src/node-types.json"].filter(Boolean).join("/")) : null;
  if (bytes) for (const [name, text] of Object.entries(generateQueries(JSON.parse(bytes.toString("utf8")), fresh))) writeQuery(grammar, name, text);
  return queryEntries(grammar).filter((query) => missing.includes(query.name));
}

async function upstreamQueries(repo, revision, location, io) {
  const found = [];
  for (const name of UPSTREAM_QUERIES) {
    for (const path of [location && `${location}/queries/${name}.scm`, `queries/${name}.scm`].filter(Boolean)) {
      const bytes = await io.raw(repo, revision, path);
      if (bytes === null) continue;
      if (bytes.toString("utf8").trim() !== "") found.push({ name, url: `https://raw.githubusercontent.com/${repo}/${revision}/${path}`, sha256: sha256(bytes) });
      break;
    }
  }
  return found;
}

export async function buildableEntries({ skipped, parsers, previous = new Map(), io = defaultIo, log = console.log }) {
  const left = [];
  const entries = await pMap(
    skipped.filter(isBuildable),
    async ({ id }) => {
      const nvim = parsers.get(id);
      if (!nvim?.revision) return void left.push(`${id}: nvim-treesitter lists no revision`);
      const parser = canonical(id, nvim);
      let repo;
      try {
        repo = repoPath(parser.url);
      } catch (error) {
        return void left.push(`${id}: ${error.message}`);
      }
      const revision = FULL_SHA.test(parser.revision ?? nvim.revision) ? (parser.revision ?? nvim.revision) : await io.commit(repo, nvim.revision);
      const before = previous.get(id);
      const upstream = before?.source.revision === revision && before.source.repo === parser.url ? before.queries.filter((query) => query.url.startsWith(`https://raw.githubusercontent.com/${repo}/${revision}/`)) : await upstreamQueries(repo, revision, nvim.location, io);
      const queries = [...upstream, ...(await generatedQueries({ id, version: revision }, repo, nvim.location, upstream, io))];
      return {
        id,
        version: revision,
        source: { repo: parser.url, revision, ...(nvim.location ? { location: nvim.location } : {}), ...(nvim.generate ? { generate: true } : {}) },
        queries,
      };
    },
    { concurrency: 8 },
  );
  const grammars = entries.filter(Boolean).sort(byId);
  log(`${grammars.length} grammars are built by the client from source, ${left.length} cannot be`);
  for (const line of left) log(`  ${line}`);
  return grammars;
}

export async function trackBuildable({ sources, installed, io = defaultIo, log = console.log }) {
  const parsers = await loadParsers(sources);
  const taken = new Set(installed.map((grammar) => grammar.id));
  const skipped = (sources.skip ?? []).filter((entry) => !taken.has(entry.id));
  const previous = new Map((existsSync(join(ROOT, BUILDABLE_FILE)) ? (readYaml(BUILDABLE_FILE).grammars ?? []) : []).map((entry) => [entry.id, entry]));
  const grammars = await buildableEntries({ skipped, parsers, previous, io, log });
  writeText(BUILDABLE_FILE, schemaHeader("grammars", "buildableFile") + dump({ schema_version: SCHEMA_VERSION, grammars }));
  return grammars;
}

export function buildableProblems({ published, installedIds }) {
  const label = BUILDABLE_FILE;
  const problems = [];
  const grammars = published.grammars ?? [];
  const ids = grammars.map((entry) => entry.id);
  if (JSON.stringify(ids) !== JSON.stringify([...new Set(ids)].sort())) problems.push(`${label}: ids must be unique and sorted`);
  for (const entry of grammars) {
    if (installedIds.has(entry.id)) problems.push(`${label}: ${entry.id} is also an installable grammar`);
    if (!FULL_SHA.test(entry.source?.revision ?? "") || entry.version !== entry.source.revision) problems.push(`${label}: ${entry.id} is not pinned to a commit`);
    try {
      repoPath(entry.source?.repo ?? "");
    } catch (error) {
      problems.push(`${label}: ${entry.id} ${error.message}`);
    }
    for (const query of entry.queries) {
      if (!/^[0-9a-f]{64}$/.test(query.sha256 ?? "")) problems.push(`${label}: ${entry.id} ${query.name} has no sha256`);
      const generated = queryEntries(entry).find((candidate) => candidate.name === query.name && candidate.generated);
      if (generated ? generated.url !== query.url || generated.sha256 !== query.sha256 : !query.url.startsWith(`https://raw.githubusercontent.com/${repoPath(entry.source.repo)}/${entry.source.revision}/`)) problems.push(`${label}: ${entry.id} ${query.name} does not come from its repository at the pinned commit or from a generated query`);
    }
  }
  return problems;
}

export async function buildableOnlineProblems({ published }) {
  const problems = [];
  await pMap(
    (published.grammars ?? []).flatMap((entry) => entry.queries.filter((query) => !query.generated).map((query) => ({ entry, query }))),
    async ({ entry, query }) => {
      if (sha256(await getBytes(query.url)) !== query.sha256) problems.push(`${BUILDABLE_FILE}: ${entry.id} ${query.name} at ${query.url} does not match its sha256`);
    },
    { concurrency: 8 },
  );
  return problems;
}
