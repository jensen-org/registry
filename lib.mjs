import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import pMapEach from "p-map";
import pRetry from "p-retry";
import { Document, parse, stringify } from "yaml";

export const ROOT = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_VERSION = 5;
export const RAW_BASE = "https://raw.githubusercontent.com/jensen-org/registry";
export const SCHEMA_BASE = "https://github.com/jensen-org/registry";

export const schemaProblem = (label, error) => `${label}: ${error.instancePath === "" ? "/" : error.instancePath} ${error.message}`;

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export const readYaml = (path) => parse(readFileSync(join(ROOT, path), "utf8"));

export function expandShared(doc, listKey) {
  const { shared, ...rest } = doc;
  const entries = doc[listKey].map((entry) => {
    const out = { ...entry };
    for (const [key, name] of Object.entries(entry).filter(([key]) => key.endsWith("_ref"))) {
      const field = key.slice(0, -4);
      if (shared?.[field]?.[name] === undefined) throw new Error(`${listKey} entry ${entry.id} names the shared ${field} ${name}, which the file does not define`);
      out[field] = structuredClone(shared[field][name]);
      delete out[key];
    }
    return out;
  });
  return { ...rest, [listKey]: entries };
}

export function factorShared(doc, listKey, fields) {
  const shared = {};
  const entries = doc[listKey].map((entry) => ({ ...entry }));
  for (const field of fields) {
    const counts = new Map();
    for (const entry of entries) if (entry[field] !== undefined) counts.set(JSON.stringify(entry[field]), (counts.get(JSON.stringify(entry[field])) ?? 0) + 1);
    const repeated = [...counts].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const names = new Map(repeated.map(([text], index) => [text, `${field}-${index + 1}`]));
    for (const entry of entries) {
      const name = entry[field] === undefined ? undefined : names.get(JSON.stringify(entry[field]));
      if (name) {
        entry[`${field}_ref`] = name;
        delete entry[field];
      }
    }
    shared[field] = Object.fromEntries(repeated.map(([text]) => [names.get(text), JSON.parse(text)]));
  }
  return { ...doc, shared, [listKey]: entries };
}

export const dump = (value) => stringify(value, { lineWidth: 0, sortMapEntries: false, aliasDuplicateObjects: false });

export function dumpLines(value, listKey) {
  const doc = new Document(value, { aliasDuplicateObjects: false });
  for (const item of doc.get(listKey).items) item.flow = true;
  return doc.toString({ lineWidth: 0 });
}

const inlineJson = (value) => {
  if (Array.isArray(value)) return value.length ? `[${value.map(inlineJson).join(", ")}]` : "[]";
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    return entries.length ? `{ ${entries.map(([key, item]) => `${JSON.stringify(key)}: ${inlineJson(item)}`).join(", ")} }` : "{}";
  }
  return JSON.stringify(value);
};

export function compactJson(value, width = 140, indent = "") {
  const flat = inlineJson(value);
  if (typeof value !== "object" || value === null || indent.length + flat.length <= width) return flat;
  const next = `${indent}  `;
  if (Array.isArray(value) && value.every((item) => typeof item !== "object" || item === null)) {
    const rows = [];
    for (const item of value.map((entry) => JSON.stringify(entry))) {
      if (rows.length && next.length + rows.at(-1).length + item.length + 2 <= width) rows[rows.length - 1] += `, ${item}`;
      else rows.push(item);
    }
    return `[\n${rows.map((row) => next + row).join(",\n")}\n${indent}]`;
  }
  if (Array.isArray(value)) return `[\n${value.map((item) => next + compactJson(item, width, next)).join(",\n")}\n${indent}]`;
  return `{\n${Object.entries(value).map(([key, item]) => `${next}${JSON.stringify(key)}: ${compactJson(item, width, next)}`).join(",\n")}\n${indent}}`;
}

export const schemaHeader = (resource, def) => `# yaml-language-server: $schema=https://raw.githubusercontent.com/jensen-org/registry/develop/${resource}/schema.json#/$defs/${def}\n`;

export const checksummed = () => ["index.yaml"];

export function checksumsText(files = checksummed()) {
  return files.map((name) => `${sha256(readFileSync(join(ROOT, name)))}  ${name}\n`).join("");
}

export const writeText = (path, text) => writeFileSync(join(ROOT, path), text);

export function entryFiles(dir) {
  if (!existsSync(join(ROOT, dir))) throw new Error(`${dir} does not exist`);
  return readdirSync(join(ROOT, dir))
    .filter((name) => name.endsWith(".yaml"))
    .sort()
    .map((name) => `${dir}/${name}`);
}

export function loadEntries(dir) {
  return entryFiles(dir).map((path) => ({ path, entry: readYaml(path) }));
}

export function contentHash(files) {
  const lines = [...files]
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)))
    .map((file) => `${file.path}\0${file.sha256}\n`)
    .join("");
  return sha256(lines);
}

export function purl(ecosystem, name, version) {
  const encoded = name.startsWith("@") ? `%40${name.slice(1)}` : name;
  return `pkg:${ecosystem}/${encoded}@${version}`;
}

const SCHEMA_ROOTS = ["skills", "mcp", "integrations", "agents", "runtimes", "playbooks", "vocabulary", "grammars", "architecture", "clients", "plugins", "sandbox/schema", "tools", "tools/schema"];
const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
let schemasLoaded = false;

function loadSchemas() {
  if (schemasLoaded) return;
  for (const folder of SCHEMA_ROOTS) {
    const files = folder.endsWith("schema") ? readdirSync(join(ROOT, folder)).filter((name) => name.endsWith(".json")).map((name) => `${folder}/${name}`) : [`${folder}/schema.json`];
    for (const file of files) ajv.addSchema(JSON.parse(readFileSync(join(ROOT, file), "utf8")));
  }
  schemasLoaded = true;
}

const PROBLEM_LIMIT = 20;

export function schemaCheck(file, definition) {
  loadSchemas();
  const validate = ajv.getSchema(`${SCHEMA_BASE}/${file}${definition ? `#/$defs/${definition}` : ""}`);
  if (!validate) throw new Error(`${file} is not a registered schema${definition ? ` or has no ${definition}` : ""}`);
  return (value, label) => (validate(value) ? [] : validate.errors.slice(0, PROBLEM_LIMIT).map((error) => schemaProblem(label, error)));
}

export const validator = () => (folder, name) => schemaCheck(`${folder}/schema.json`, name);

export function retryAfterSeconds(headers, now = Date.now()) {
  const wait = Number(headers.get("retry-after"));
  if (Number.isFinite(wait) && wait > 0) return wait;
  const reset = Number(headers.get("x-ratelimit-reset"));
  if (headers.get("x-ratelimit-remaining") === "0" && Number.isFinite(reset)) return Math.max(1, Math.ceil(reset - now / 1000));
  return null;
}

const BODY_LIMIT = 240;

export async function answeredError(url, response) {
  const retryAfter = retryAfterSeconds(response.headers);
  const detail = (await response.text()).replace(/\s+/g, " ").trim().slice(0, BODY_LIMIT);
  const remaining = response.headers.get("x-ratelimit-remaining");
  const hints = [
    retryAfter ? `retry in ${retryAfter}s` : null,
    remaining !== null ? `${remaining} requests left` : null,
    detail ? `said: ${detail}` : null,
  ].filter(Boolean);
  const error = new Error(`${url} answered ${response.status}${hints.length ? ` (${hints.join(", ")})` : ""}`);
  error.status = response.status;
  error.retryAfter = retryAfter;
  return error;
}

export function describeError(error) {
  const parts = [error?.message, error?.code, ...(error?.errors ?? []).map(describeError), error?.cause && describeError(error.cause)].filter(Boolean);
  return [...new Set(parts)].join(": ") || `${error?.constructor?.name ?? typeof error} with no message`;
}

export const FETCH_ATTEMPTS = 6;
export const LONGEST_WAIT_SECONDS = 15 * 60;

const rateLimited = (response) => response.status === 403 && retryAfterSeconds(response.headers) !== null;
const transientStatus = (response) => response.status === 429 || response.status >= 500 || rateLimited(response);

class TransientAnswer extends Error {
  constructor(response) {
    super(`${response.url} answered ${response.status}`);
    this.response = response;
    this.waitSeconds = retryAfterSeconds(response.headers) ?? 0;
  }
}

class NetworkFailure extends Error {
  constructor(url, cause) {
    super(`${url} failed before an answer was read: ${cause.cause?.code ?? cause.cause?.message ?? cause.message}`, { cause });
  }
}

const attemptOnce = async (url, options, read) => {
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    throw new NetworkFailure(url, error);
  }
  if (!response.ok && transientStatus(response)) throw new TransientAnswer(response);
  if (!read) return response;
  if (!response.ok) throw await answeredError(url, response);
  try {
    return await read(response);
  } catch (error) {
    throw new NetworkFailure(url, error);
  }
};

const transientOnly = (error) => error instanceof NetworkFailure || (error instanceof TransientAnswer && error.waitSeconds <= LONGEST_WAIT_SECONDS);

async function requestWithRetry(url, options, read, { attempts = FETCH_ATTEMPTS, minTimeout = 1000 } = {}) {
  try {
    return await pRetry(() => attemptOnce(url, options, read), {
      retries: attempts - 1,
      minTimeout,
      factor: 2,
      shouldRetry: ({ error }) => transientOnly(error),
      onFailedAttempt: async ({ error, retryDelay }) => {
        if (error instanceof TransientAnswer && error.waitSeconds <= LONGEST_WAIT_SECONDS) await sleep(Math.max(0, error.waitSeconds * 1000 - retryDelay));
      },
    });
  } catch (error) {
    if (error instanceof TransientAnswer) {
      if (read) throw await answeredError(url, error.response);
      return error.response;
    }
    throw error;
  }
}

export const fetchWithRetry = (url, options, retry) => requestWithRetry(url, options, null, retry);

export const getJson = (url, headers = {}, retry) => requestWithRetry(url, { headers: { "user-agent": "registry", ...headers } }, (response) => response.json(), retry);

export const getBytes = (url, retry) => requestWithRetry(url, { headers: { "user-agent": "registry" } }, async (response) => Buffer.from(await response.arrayBuffer()), retry);

export const hashUrl = (url, retry) =>
  requestWithRetry(
    url,
    { headers: { "user-agent": "jensen-registry" } },
    async (response) => {
      const hash = createHash("sha256");
      for await (const chunk of response.body) hash.update(chunk);
      return hash.digest("hex");
    },
    retry,
  );

export async function pMap(items, mapper, options) {
  try {
    return await pMapEach(items, mapper, { ...options, stopOnError: false });
  } catch (error) {
    if (!(error instanceof AggregateError)) throw error;
    const failures = error.errors.map((failure) => failure.message);
    throw new Error(`${failures.length} of the parallel steps failed:\n${failures.join("\n")}`, { cause: error });
  }
}

export async function github(path) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error(`GITHUB_TOKEN is not set, so ${path} would be read anonymously at a rate limit that cannot finish a run`);
  return getJson(`https://api.github.com${path}`, { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" });
}
