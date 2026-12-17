import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { parse, stringify } from "yaml";

export const ROOT = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_VERSION = 1;
export const TOOLS_SCHEMA_VERSION = 2;
export const RAW_BASE = "https://raw.githubusercontent.com/jensen-org/registry";
export const registryRef = () => {
  const ref = process.env.REGISTRY_REF;
  if (!ref) throw new Error("REGISTRY_REF is not set, so the branch the published urls point at is unknown");
  return ref;
};
export const SCHEMA_BASE = "https://github.com/jensen-org/registry";

export const schemaProblem = (label, error) => `${label}: ${error.instancePath === "" ? "/" : error.instancePath} ${error.message}`;

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export const readYaml = (path) => parse(readFileSync(join(ROOT, path), "utf8"));

export const dump = (value) => stringify(value, { lineWidth: 0, sortMapEntries: false });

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

const SCHEMA_ROOTS = ["skills", "mcp", "integrations", "agents", "runtimes", "grammars", "architecture", "clients", "plugins", "sandbox/schema", "tools", "tools/schema"];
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

export const FETCH_ATTEMPTS = 6;
export const LONGEST_WAIT_SECONDS = 15 * 60;

const rateLimited = (response) => response.status === 403 && retryAfterSeconds(response.headers) !== null;
const transientStatus = (response) => response.status === 429 || response.status >= 500 || rateLimited(response);

export function retryWaitSeconds(response, attempt) {
  const wait = retryAfterSeconds(response.headers) ?? 2 ** attempt / 2;
  return wait <= LONGEST_WAIT_SECONDS ? wait : null;
}

export async function fetchWithRetry(url, options, { attempts = FETCH_ATTEMPTS, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    let response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      if (attempt >= attempts) throw error;
      await sleep(2 ** attempt * 500);
      continue;
    }
    if (response.ok || !transientStatus(response) || attempt >= attempts) return response;
    const wait = retryWaitSeconds(response, attempt);
    if (wait === null) return response;
    await sleep(wait * 1000);
  }
}

export async function getJson(url, headers = {}, retry) {
  const response = await fetchWithRetry(url, { headers: { "user-agent": "registry", ...headers } }, retry);
  if (!response.ok) throw await answeredError(url, response);
  return response.json();
}

export async function getBytes(url, retry) {
  const response = await fetchWithRetry(url, { headers: { "user-agent": "registry" } }, retry);
  if (!response.ok) throw await answeredError(url, response);
  return Buffer.from(await response.arrayBuffer());
}

export async function hashUrl(url, retry) {
  const response = await fetchWithRetry(url, { headers: { "user-agent": "jensen-registry" } }, retry);
  if (!response.ok) throw await answeredError(url, response);
  const hash = createHash("sha256");
  for await (const chunk of response.body) hash.update(chunk);
  return hash.digest("hex");
}

export async function github(path) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error(`GITHUB_TOKEN is not set, so ${path} would be read anonymously at a rate limit that cannot finish a run`);
  return getJson(`https://api.github.com${path}`, { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" });
}
