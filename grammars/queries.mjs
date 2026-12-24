//! Collects the queries of every grammar from its repository at the pinned revision and generates the ones it does not publish.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { gunzipSync } from "fflate";
import pRetry from "p-retry";
import { FETCH_ATTEMPTS, ROOT, describeError, getBytes, sha256 } from "../lib.mjs";
import { untar } from "../tools/sources/fetch.mjs";
import { GENERATED_NAMES, generateImports, generateQueries, hasImportLeaf, isGenerated } from "./generate.mjs";
import { get } from "node:https";
import { setTimeout as sleep } from "node:timers/promises";
import { archiveUrl } from "./hosts.mjs";

export const QUERIES_DIR = "dist/queries";
export const QUERY_NAMES = ["highlights", "tags", "locals", "injections", "metrics", "imports", "folds", "indents", "config"];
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

const WANTED = /\.scm$|(^|\/)(node-types|grammar|tree-sitter)\.json$/;
const trees = new Map();
// GitLab answers 406 to the sec-fetch-mode header fetch always sends, and allows 5 archive downloads a minute: every host but GitHub is read with node:https, one at a time, 13 s apart
const queues = new Map();
const ARCHIVE_SPACING_MS = 13000;

const viaHttps = (url) =>
  new Promise((resolve, reject) => {
    get(url, { headers: { "user-agent": "registry" } }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => (response.statusCode === 200 ? resolve(Buffer.concat(chunks)) : reject(Object.assign(new Error(`${url} answered ${response.statusCode}`), { status: response.statusCode }))));
    }).on("error", (error) => reject(new Error(`${url} failed before an answer was read: ${describeError(error)}`, { cause: error })));
  });

const transient = ({ error }) => error.status === undefined || error.status === 429 || error.status >= 500;
const intact = async (get) => {
  const bytes = await get();
  gunzipSync(bytes);
  return bytes;
};
const withRetry = (url) => pRetry(() => intact(() => viaHttps(url)), { retries: FETCH_ATTEMPTS - 1, minTimeout: 5000, factor: 2, shouldRetry: transient });

export const archiveBytes = (url) => {
  const { host } = new URL(url);
  if (host === "codeload.github.com") return pRetry(() => intact(() => getBytes(url)), { retries: FETCH_ATTEMPTS - 1, minTimeout: 2000, factor: 2 });
  const turn = (queues.get(host) ?? Promise.resolve()).then(() => withRetry(url));
  queues.set(host, turn.then(() => sleep(ARCHIVE_SPACING_MS), () => sleep(ARCHIVE_SPACING_MS)));
  return turn;
};

export const treeOf = (repo, revision) => {
  const key = `${repo}@${revision}`;
  if (!trees.has(key)) trees.set(key, archiveBytes(archiveUrl(repo, revision)).then((archive) => untar(gunzipSync(archive), (name) => WANTED.test(name))));
  return trees.get(key);
};

export const defaultIo = {
  async raw(repo, revision, path) {
    return (await treeOf(repo, revision)).get(posix.normalize(path)) ?? null;
  },
};

const withLocation = (location, file) => [location, file].filter(Boolean).join("/");

async function upstreamQueries(grammar, source, io) {
  const found = [];
  for (const name of UPSTREAM_QUERIES) {
    for (const path of [source.location && `${source.location}/queries/${name}.scm`, `queries/${name}.scm`].filter(Boolean)) {
      const bytes = await io.raw(source.repo, source.revision, path);
      if (bytes === null) continue;
      if (bytes.toString("utf8").trim() !== "") {
        writeQuery(grammar, name, bytes);
        found.push({ name, path: queryPath(grammar, name), sha256: sha256(bytes), upstream: { repo: source.repo, revision: source.revision, path } });
      }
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
  const unavailable = [];
  const missing = GENERATED_NAMES.filter((name) => !upstream.some((query) => query.name === name));
  const nodeTypes = missing.length ? await nodeTypesOf(source, io) : null;
  if (missing.length && !nodeTypes) gaps.push(`${grammar.id}: ${source.repo} publishes no src/node-types.json at ${source.revision}, so ${missing.join(", ")} cannot be generated`);
  if (nodeTypes) for (const [name, text] of Object.entries(generateQueries(nodeTypes, missing))) writeQuery(grammar, name, text);
  if (nodeTypes && missing.includes("imports") && generateImports(nodeTypes) && !hasImportLeaf(generateImports(nodeTypes))) {
    const detail = `node-types.json of ${grammar.id} has import statements but no shape that yields one imported name node per capture, so no imports query is published`;
    gaps.push(`${grammar.id}: ${detail}`);
    unavailable.push({ name: "imports", cause: "missing_field", detail });
  }
  return { queries: queryEntries(grammar).filter((query) => missing.includes(query.name)), unavailable };
}

function localQueries(grammar) {
  const local = [grammar.id, ...(grammar.inherit_queries ?? [])].map((id) => `grammars/config/${id}.scm`).find((path) => existsSync(join(ROOT, path)));
  if (!local) return [];
  const bytes = readFileSync(join(ROOT, local));
  writeQuery(grammar, "config", bytes);
  return [{ name: "config", path: queryPath(grammar, "config"), sha256: sha256(bytes), local }];
}

export async function collectQueries({ grammar, source, io = defaultIo, gaps = [] }) {
  const upstream = await upstreamQueries(grammar, source, io);
  const generated = await generatedQueries(grammar, source, upstream, io, gaps);
  return { queries: [...upstream, ...generated.queries, ...localQueries(grammar)], unavailable: generated.unavailable };
}

const inputOf = (query) => {
  if (!query.upstream) throw new Error(`${query.name} is not an upstream file, and a composed query can only read upstream files`);
  return { ...query.upstream, sha256: query.sha256 };
};
const textOf = (query) => readFileSync(hostedFile(query.path)).toString("utf8");

export function composeQueries({ grammar, queries, parents }) {
  return queries.map((query) => {
    const inherited = parents.flatMap((parent) => parent.queries.filter((candidate) => candidate.name === query.name));
    const compose = [...inherited.map(inputOf), inputOf(query)];
    writeQuery(grammar, query.name, [...inherited.map(textOf), textOf(query)].join("\n"));
    return { ...queryEntries(grammar).find((entry) => entry.name === query.name), compose };
  });
}
