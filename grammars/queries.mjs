//! Collects the queries of every grammar from its repository at the pinned revision and generates the ones it does not publish.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ROOT, getBytes, sha256 } from "../lib.mjs";
import { GENERATED_NAMES, generateQueries, isGenerated } from "./generate.mjs";
import { rawPrefix, rawUrl } from "./hosts.mjs";

export const QUERIES_DIR = "dist/queries";
export const QUERY_NAMES = ["highlights", "tags", "locals", "injections", "metrics", "imports", "folds", "indents"];
const UPSTREAM_QUERIES = ["tags", "locals", "injections", "imports"];

export const queryPath = (grammar, name) => `${grammar.id}/${grammar.version}/${name}.scm`;
export const hostedFile = (path) => join(ROOT, QUERIES_DIR, path);
const hosted = (grammar, name) => existsSync(hostedFile(queryPath(grammar, name)));

export function queryEntries(grammar) {
  return QUERY_NAMES.filter((name) => hosted(grammar, name)).map((name) => {
    const bytes = readFileSync(hostedFile(queryPath(grammar, name)));
    return { name, path: queryPath(grammar, name), sha256: sha256(bytes), ...(isGenerated(bytes.toString("utf8")) ? { generated: true } : {}) };
  });
}

export function writeQuery(grammar, name, text) {
  mkdirSync(dirname(hostedFile(queryPath(grammar, name))), { recursive: true });
  writeFileSync(hostedFile(queryPath(grammar, name)), text);
}

export const defaultIo = {
  url: (url) => getBytes(url),
  async raw(repo, revision, path) {
    try {
      return await getBytes(rawUrl(repo, revision, path));
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  },
};

const withLocation = (location, file) => [location, file].filter(Boolean).join("/");

async function upstreamQueries(source, io) {
  const found = [];
  for (const name of UPSTREAM_QUERIES) {
    for (const path of [source.location && `${source.location}/queries/${name}.scm`, `queries/${name}.scm`].filter(Boolean)) {
      const bytes = await io.raw(source.repo, source.revision, path);
      if (bytes === null) continue;
      if (bytes.toString("utf8").trim() !== "") found.push({ name, url: rawUrl(source.repo, source.revision, path), sha256: sha256(bytes) });
      break;
    }
  }
  return found;
}

export async function nodeTypesOf(source, io = defaultIo) {
  const bytes = await io.raw(source.repo, source.revision, withLocation(source.location, "src/node-types.json"));
  return bytes ? JSON.parse(bytes.toString("utf8")) : null;
}

export async function grammarJsonOf(source, io = defaultIo) {
  const bytes = await io.raw(source.repo, source.revision, withLocation(source.location, "src/grammar.json"));
  return bytes ? JSON.parse(bytes.toString("utf8")) : null;
}

async function generatedQueries(grammar, source, upstream, io, gaps) {
  const missing = GENERATED_NAMES.filter((name) => !upstream.some((query) => query.name === name));
  for (const name of GENERATED_NAMES.filter((candidate) => !missing.includes(candidate))) rmSync(hostedFile(queryPath(grammar, name)), { force: true });
  const fresh = missing.filter((name) => !hosted(grammar, name));
  const nodeTypes = fresh.length ? await nodeTypesOf(source, io) : null;
  if (fresh.length && !nodeTypes) gaps.push(`${grammar.id}: ${source.repo} publishes no src/node-types.json at ${source.revision}, so ${fresh.join(", ")} cannot be generated`);
  if (nodeTypes) for (const [name, text] of Object.entries(generateQueries(nodeTypes, fresh))) writeQuery(grammar, name, text);
  return queryEntries(grammar).filter((query) => missing.includes(query.name));
}

export async function collectQueries({ grammar, source, previous, io = defaultIo, gaps = [] }) {
  const prefix = rawPrefix(source.repo, source.revision);
  const kept = previous?.filter((query) => !query.generated);
  const upstream = kept?.every((query) => query.url?.startsWith(prefix)) ? kept : await upstreamQueries(source, io);
  return [...upstream, ...(await generatedQueries(grammar, source, upstream, io, gaps))];
}

const inputOf = (query) => {
  if (!query.url) throw new Error(`${query.name} is hosted, and a composed query can only read upstream files`);
  return { url: query.url, sha256: query.sha256 };
};
const textOf = async (query) => (await getBytes(inputOf(query).url)).toString("utf8");

export async function composeQueries({ grammar, queries, parents }) {
  const composed = [];
  for (const query of queries) {
    const inherited = parents.flatMap((parent) => parent.queries.filter((candidate) => candidate.name === query.name));
    writeQuery(grammar, query.name, [...(await Promise.all(inherited.map(textOf))), await textOf(query)].join("\n"));
    composed.push({ ...queryEntries(grammar).find((entry) => entry.name === query.name), compose: [...inherited.map(inputOf), inputOf(query)] });
  }
  return composed;
}
