import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Ajv2020, type ErrorObject, type SchemaObject, type ValidateFunction } from "ajv/dist/2020.js";
import { Ajv as AjvJtd, type JTDDataType } from "ajv/dist/jtd.js";
import pMapEach, { type Options as PMapOptions } from "p-map";
import pRetry from "p-retry";
import type { Client } from "./types/clients.ts";
import type { AgentEntry } from "./types/agents.ts";
import type { SkillEntry } from "./types/skills.ts";
import type { McpEntry } from "./types/mcp.ts";
import type { RuntimeEntry } from "./types/runtimes.ts";
import type { IntegrationEntry } from "./types/integrations.ts";
import type { HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson as PoliciesFile } from "./types/policies.ts";
import type { ArchitectureFile } from "./types/architecture.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaPackagesJson as PackagesFile } from "./types/packages.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaServersJson as ServersFile } from "./types/servers.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaFormattersJson as FormattersFile } from "./types/formatters.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaLintersJson as LintersFile } from "./types/linters.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson as DebuggersFile } from "./types/debuggers.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson as FiletypesFile } from "./types/filetypes.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaTestrunnersJson as TestrunnersFile } from "./types/testrunners.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaEntrypointsJson as EntrypointsFile } from "./types/entrypoints.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaToolchainsJson as ToolchainsFile } from "./types/toolchains.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaSchemasJson as SchemasFile } from "./types/schemas.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaCodeLoadingJson as CodeLoadingFile } from "./types/code_loading.ts";
import type { BuiltFile, InstallableFile, PinsFile, UnbuildableFile } from "./types/grammars.ts";
import { Document, isCollection, isSeq, parse, stringify } from "yaml";

export const ROOT = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_VERSION = 5;
export const RAW_BASE = "https://raw.githubusercontent.com/jensen-org/registry";
export const SCHEMA_BASE = "https://github.com/jensen-org/registry";

export const schemaProblem = (label: string, error: ErrorObject) => `${label}: ${error.instancePath === "" ? "/" : error.instancePath} ${error.message}`;

export const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export const readYaml = (path: string): unknown => parse(readFileSync(join(ROOT, path), "utf8"));

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export type Thrown = { message?: string; code?: string; status?: number; stderr?: unknown; cause?: unknown };

const isThrown = (error: unknown): error is Thrown => typeof error === "object" && error !== null;

export const thrown = (error: unknown): Thrown => (isThrown(error) ? error : {});

export type Shared = Record<string, Record<string, unknown>>;

export function expandShared<Doc extends object>(doc: Doc, listKey: string): Doc;
export function expandShared(doc: object, listKey: string): object {
  const { shared, ...rest } = record(doc, listKey);
  const list = rest[listKey];
  if (!Array.isArray(list)) throw new TypeError(`${listKey} is not a list`);
  const entries = list.map((entry: unknown) => {
    const out = { ...record(entry, listKey) };
    for (const [key, name] of Object.entries(out).filter(([key]) => key.endsWith("_ref"))) {
      const field = key.slice(0, -4);
      const values = isRecord(shared) ? shared[field] : undefined;
      const value = isRecord(values) ? values[String(name)] : undefined;
      if (value === undefined) throw new Error(`${listKey} entry ${String(out.id)} names the shared ${field} ${String(name)}, which the file does not define`);
      out[field] = structuredClone(value);
      delete out[key];
    }
    return out;
  });
  return { ...rest, [listKey]: entries };
}

export function factorShared<Key extends string, Doc extends Record<Key, object[]>>(doc: Doc, listKey: Key, fields: readonly string[]) {
  const shared: Shared = {};
  const entries: Record<string, unknown>[] = doc[listKey].map((entry) => ({ ...entry }));
  for (const field of fields) {
    const counts = new Map<string, number>();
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
    shared[field] = Object.fromEntries(repeated.map(([text]): [string, unknown] => [String(names.get(text)), parseJson(text)]));
  }
  return { ...doc, shared, [listKey]: entries };
}

export const dump = (value: unknown) => stringify(value, { lineWidth: 0, sortMapEntries: false, aliasDuplicateObjects: false });

export function dumpLines(value: object, listKey: string) {
  const doc = new Document(value, { aliasDuplicateObjects: false });
  const list = doc.get(listKey);
  if (!isSeq(list)) throw new Error(`${listKey} is not a list`);
  for (const item of list.items) if (isCollection(item)) item.flow = true;
  return doc.toString({ lineWidth: 0 });
}

const inlineJson = (value: unknown): string => {
  if (Array.isArray(value)) return value.length ? `[${value.map(inlineJson).join(", ")}]` : "[]";
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    return entries.length ? `{ ${entries.map(([key, item]) => `${JSON.stringify(key)}: ${inlineJson(item)}`).join(", ")} }` : "{}";
  }
  return JSON.stringify(value);
};

export function compactJson(value: unknown, width = 140, indent = ""): string {
  const flat = inlineJson(value);
  if (typeof value !== "object" || value === null || indent.length + flat.length <= width) return flat;
  const next = `${indent}  `;
  if (Array.isArray(value) && value.every((item) => typeof item !== "object" || item === null)) {
    const rows: string[] = [];
    for (const item of value.map((entry) => JSON.stringify(entry))) {
      if (rows.length && next.length + rows[rows.length - 1]!.length + item.length + 2 <= width) rows[rows.length - 1] += `, ${item}`;
      else rows.push(item);
    }
    return `[\n${rows.map((row) => next + row).join(",\n")}\n${indent}]`;
  }
  if (Array.isArray(value)) return `[\n${value.map((item) => next + compactJson(item, width, next)).join(",\n")}\n${indent}]`;
  return `{\n${Object.entries(value).map(([key, item]) => `${next}${JSON.stringify(key)}: ${compactJson(item, width, next)}`).join(",\n")}\n${indent}}`;
}

export const schemaHeader = (resource: string, def: string) => `# yaml-language-server: $schema=https://raw.githubusercontent.com/jensen-org/registry/develop/${resource}/schema.json#/$defs/${def}\n`;

export const checksummed = () => ["index.yaml"];

export function checksumsText(files = checksummed()) {
  return files.map((name) => `${sha256(readFileSync(join(ROOT, name)))}  ${name}\n`).join("");
}

export const writeText = (path: string, text: string) => writeFileSync(join(ROOT, path), text);

export function entryFiles(dir: string) {
  if (!existsSync(join(ROOT, dir))) throw new Error(`${dir} does not exist`);
  return readdirSync(join(ROOT, dir))
    .filter((name) => name.endsWith(".yaml"))
    .sort()
    .map((name) => `${dir}/${name}`);
}

export function loadEntries(dir: string) {
  return entryFiles(dir).map((path) => ({ path, entry: readYaml(path) }));
}

export function contentHash(files: Iterable<{ path: string; sha256: string }>) {
  const lines = [...files]
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)))
    .map((file) => `${file.path}\0${file.sha256}\n`)
    .join("");
  return sha256(lines);
}

export function purl(ecosystem: string, name: string, version: string) {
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
    for (const file of files) ajv.addSchema(record(parseJson(readFileSync(join(ROOT, file), "utf8")), file));
  }
  schemasLoaded = true;
}

const PROBLEM_LIMIT = 20;

export type Check = (value: unknown, label: string) => string[];
export type Validator = (folder: string, name: string) => Check;
export type Tracking = { check: Validator; problems: string[] };
export type Validation = Tracking & { index: Record<string, unknown>; same: (label: string, left: unknown, right: unknown) => void };

const problemsOf = (validate: ValidateFunction, label: string) => {
  if (!validate.errors) throw new Error(`${label}: the schema rejected it without saying why`);
  return validate.errors.slice(0, PROBLEM_LIMIT).map((error) => schemaProblem(label, error));
};

function compiled<T>(file: string, definition?: string) {
  loadSchemas();
  const validate = ajv.getSchema<T>(`${SCHEMA_BASE}/${file}${definition ? `#/$defs/${definition}` : ""}`);
  if (!validate) throw new Error(`${file} is not a registered schema${definition ? ` or has no ${definition}` : ""}`);
  return validate;
}

export function schemaCheck(file: string, definition?: string): Check {
  const validate = compiled(file, definition);
  return (value, label) => (validate(value) ? [] : problemsOf(validate, label));
}

export const validator = (): Validator => (folder, name) => schemaCheck(`${folder}/schema.json`, name);

const asserted = <T>(validate: ValidateFunction<T>, value: unknown, label: string): T => {
  if (validate(value)) return value;
  throw new Error(problemsOf(validate, label).join("\n"));
};

export function conforming<Key extends keyof Registered>(key: Key, value: unknown, label: string): Registered[Key] {
  const [file = "", definition] = String(key).split("#");
  return asserted(compiled<Registered[Key]>(file, definition), value, label);
}

const shapes = new AjvJtd({ allErrors: true });

export function shape<const Schema extends SchemaObject>(schema: Schema) {
  let validate: ValidateFunction<JTDDataType<Schema>> | undefined;
  return (value: unknown, label: string): JTDDataType<Schema> => asserted((validate ??= shapes.compile<JTDDataType<Schema>>(schema)), value, label);
}

export interface Registered {
  "clients/schema.json": Client;
  "agents/schema.json#agentEntry": AgentEntry;
  "skills/schema.json#skillEntry": SkillEntry;
  "mcp/schema.json#mcpEntry": McpEntry;
  "runtimes/schema.json#runtimeEntry": RuntimeEntry;
  "integrations/schema.json#integrationEntry": IntegrationEntry;
  "sandbox/schema/policies.json": PoliciesFile;
  "architecture/schema.json#architectureFile": ArchitectureFile;
  "tools/schema/packages.json": PackagesFile;
  "tools/schema/servers.json": ServersFile;
  "tools/schema/formatters.json": FormattersFile;
  "tools/schema/linters.json": LintersFile;
  "tools/schema/debuggers.json": DebuggersFile;
  "tools/schema/filetypes.json": FiletypesFile;
  "tools/schema/testrunners.json": TestrunnersFile;
  "tools/schema/entrypoints.json": EntrypointsFile;
  "tools/schema/toolchains.json": ToolchainsFile;
  "tools/schema/schemas.json": SchemasFile;
  "tools/schema/code_loading.json": CodeLoadingFile;
  "grammars/schema.json#installableFile": InstallableFile;
  "grammars/schema.json#pinsFile": PinsFile;
  "grammars/schema.json#builtFile": BuiltFile;
  "grammars/schema.json#unbuildableFile": UnbuildableFile;
}

export function matches<Key extends keyof Registered>(key: Key, value: unknown): value is Registered[Key] {
  const [file = "", definition] = String(key).split("#");
  return compiled<Registered[Key]>(file, definition)(value) === true;
}

export const parseJson = (text: string): unknown => JSON.parse(text);

export function record(value: unknown, label: string): Record<string, unknown> {
  if (isRecord(value)) return value;
  throw new TypeError(`${label} is not a map`);
}

export function retryAfterSeconds(headers: Pick<Headers, "get">, now = Date.now()) {
  const wait = Number(headers.get("retry-after"));
  if (Number.isFinite(wait) && wait > 0) return wait;
  const reset = Number(headers.get("x-ratelimit-reset"));
  if (headers.get("x-ratelimit-remaining") === "0" && Number.isFinite(reset)) return Math.max(1, Math.ceil(reset - now / 1000));
  return null;
}

const BODY_LIMIT = 240;

export async function answeredError(url: string, response: Response) {
  const retryAfter = retryAfterSeconds(response.headers);
  const detail = (await response.text()).replace(/\s+/g, " ").trim().slice(0, BODY_LIMIT);
  const remaining = response.headers.get("x-ratelimit-remaining");
  const hints = [
    retryAfter ? `retry in ${retryAfter}s` : null,
    remaining !== null ? `${remaining} requests left` : null,
    detail ? `said: ${detail}` : null,
  ].filter(Boolean);
  const error = new Error(`${url} answered ${response.status}${hints.length ? ` (${hints.join(", ")})` : ""}`);
  return Object.assign(error, { status: response.status, retryAfter });
}

export function describeError(error: unknown): string {
  const fields: { message?: unknown; code?: unknown; errors?: unknown; cause?: unknown } = thrown(error);
  const nested: unknown[] = Array.isArray(fields.errors) ? fields.errors : [];
  const parts = [fields.message, fields.code, ...nested.map(describeError), fields.cause && describeError(fields.cause)].filter(Boolean);
  return [...new Set(parts)].join(": ") || `${error?.constructor?.name ?? typeof error} with no message`;
}

export const FETCH_ATTEMPTS = 6;
export const LONGEST_WAIT_SECONDS = 15 * 60;

const rateLimited = (response: Response) => response.status === 403 && retryAfterSeconds(response.headers) !== null;
const transientStatus = (response: Response) => response.status === 429 || response.status >= 500 || rateLimited(response);

class TransientAnswer extends Error {
  response: Response;
  waitSeconds: number;

  constructor(response: Response) {
    super(`${response.url} answered ${response.status}`);
    this.response = response;
    this.waitSeconds = retryAfterSeconds(response.headers) ?? 0;
  }
}

class NetworkFailure extends Error {
  constructor(url: string, cause: unknown) {
    const failure = thrown(cause);
    const inner = thrown(failure.cause);
    super(`${url} failed before an answer was read: ${inner.code ?? inner.message ?? failure.message}`, { cause });
  }
}

export type Retry = { attempts?: number; minTimeout?: number };
type Read<T> = (response: Response) => Promise<T>;

const attemptOnce = async <T>(url: string, options: RequestInit | undefined, read: Read<T>): Promise<T> => {
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    throw new NetworkFailure(url, error);
  }
  if (!response.ok && transientStatus(response)) throw new TransientAnswer(response);
  return read(response);
};

const transientOnly = (error: unknown) => error instanceof NetworkFailure || (error instanceof TransientAnswer && error.waitSeconds <= LONGEST_WAIT_SECONDS);

async function requestWithRetry<T>(url: string, options: RequestInit | undefined, read: Read<T>, exhausted: (response: Response) => Promise<T>, { attempts = FETCH_ATTEMPTS, minTimeout = 1000 }: Retry = {}): Promise<T> {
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
    if (error instanceof TransientAnswer) return exhausted(error.response);
    throw error;
  }
}

const answered = (url: string) => async (response: Response): Promise<never> => {
  throw await answeredError(url, response);
};

const readWithRetry = <T>(url: string, options: RequestInit, read: Read<T>, retry?: Retry) =>
  requestWithRetry(
    url,
    options,
    async (response) => {
      if (!response.ok) throw await answeredError(url, response);
      try {
        return await read(response);
      } catch (error) {
        throw new NetworkFailure(url, error);
      }
    },
    answered(url),
    retry,
  );

export const fetchWithRetry = (url: string, options?: RequestInit, retry?: Retry) => requestWithRetry(url, options, async (response) => response, async (response) => response, retry);

export const getJson = (url: string, headers: Record<string, string> = {}, retry?: Retry): Promise<unknown> => readWithRetry(url, { headers: { "user-agent": "registry", ...headers } }, (response) => response.json(), retry);

export const getBytes = (url: string, retry?: Retry) => readWithRetry(url, { headers: { "user-agent": "registry" } }, async (response) => Buffer.from(await response.arrayBuffer()), retry);

export const hashUrl = (url: string, retry?: Retry) =>
  readWithRetry(
    url,
    { headers: { "user-agent": "jensen-registry" } },
    async (response) => {
      if (!response.body) throw new Error(`${url} answered with no body`);
      const hash = createHash("sha256");
      await response.body.pipeTo(new WritableStream<Uint8Array>({ write: (chunk) => void hash.update(chunk) }));
      return hash.digest("hex");
    },
    retry,
  );

export async function pMap<Item, Result>(items: Iterable<Item>, mapper: (item: Item, index: number) => Promise<Result> | Result, options?: PMapOptions): Promise<Result[]> {
  try {
    return await pMapEach(items, mapper, { ...options, stopOnError: false });
  } catch (error) {
    if (!(error instanceof AggregateError)) throw error;
    const failures = error.errors.map((failure: unknown) => thrown(failure).message);
    throw new Error(`${failures.length} of the parallel steps failed:\n${failures.join("\n")}`, { cause: error });
  }
}

export async function github(path: string) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error(`GITHUB_TOKEN is not set, so ${path} would be read anonymously at a rate limit that cannot finish a run`);
  return getJson(`https://api.github.com${path}`, { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" });
}
