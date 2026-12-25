import { entryFiles, matches, readYaml, schemaCheck } from "../lib.ts";
import type { Client } from "../types/clients.ts";
import { patternProblem } from "../rules/validate.ts";

const PLACEHOLDER = /\{([^{}]+)\}/g;
const KNOWN = new Set(["dir", "name", "version", "coordinate", "namespace", "leaf", "target", "rest", "url", "file", "script", "extra_packages", "bin_root"]);

export const loadClients = () => entryFiles("clients").map((path) => ({ path, client: readYaml(path) }));

function placeholdersOf(value: unknown): string[] {
  if (typeof value === "string") return [...value.matchAll(PLACEHOLDER)].map((match) => match[1]!);
  if (Array.isArray(value)) return value.flatMap(placeholdersOf);
  if (value && typeof value === "object") return Object.values(value).flatMap(placeholdersOf);
  return [];
}

const knownPlaceholder = (name: string) => KNOWN.has(name) || /^qualifier\.[a-z_]+$/.test(name) || /^bin_root:[a-z-]+$/.test(name);

type InterpreterClient = { id: string; kind: string; requires?: { program?: string }; dependency_dirs?: string[] };
type Interpreter = { id: string; programs?: string[] };
type UsingPackage = { id: string; source: string; runs_script?: boolean; bin?: Record<string, { client: string }> };

export function interpreterDirProblems(clients: InterpreterClient[], interpreters: Interpreter[]) {
  const problems: string[] = [];
  for (const interpreter of interpreters) {
    for (const client of clients) {
      if (client.kind === "package-manager" && interpreter.programs!.includes(client.requires?.program!) && !client.dependency_dirs?.length) {
        problems.push(`clients/${client.id}.yaml: the interpreter ${interpreter.id} runs ${client.requires!.program} environments, so the client must list their dependency_dirs`);
      }
    }
  }
  return problems;
}

export function validateClients({ problems, packages = [], interpreters = [] }: { problems: string[]; packages?: UsingPackage[]; interpreters?: Interpreter[] }) {
  const check = schemaCheck("clients/schema.json");
  const clients = loadClients();
  const byId = new Map<string, Client>();
  for (const { path, client } of clients) {
    const invalid = check(client, path);
    if (invalid.length || !matches("clients/schema.json", client)) {
      problems.push(...invalid);
      continue;
    }
    if (path !== `clients/${client.id}.yaml`) problems.push(`${path}: id ${client.id} does not match the file name`);
    for (const name of placeholdersOf([client.install, client.launcher, client.env, client.bin_root, client.locked_install?.steps, client.runner?.args])) {
      if (!knownPlaceholder(name)) problems.push(`${path}: unknown placeholder {${name}}`);
    }
    for (const key of ["name_pattern", "version_pattern"] as const) {
      if (client.runner) problems.push(...patternProblem(path, client.runner[key]));
    }
    const seenHosts = new Set<string>();
    for (const host of client.hosts ?? []) {
      if (host.includes("://")) problems.push(`${path}: host ${host} has a scheme`);
      else if (host.includes("/")) problems.push(`${path}: host ${host} has a path`);
      else if (host.includes(":")) problems.push(`${path}: host ${host} has a port`);
      if (seenHosts.has(host)) problems.push(`${path}: host ${host} is listed twice`);
      seenHosts.add(host);
    }
    byId.set(client.id, client);
  }
  problems.push(...interpreterDirProblems([...byId.values()], interpreters));
  for (const client of byId.values()) {
    if (client.uses && !byId.has(client.uses)) problems.push(`clients/${client.id}.yaml: uses ${client.uses}, which has no client file`);
  }
  const managers = new Map([...byId.values()].filter((client) => client.kind === "package-manager").map((client) => [client.source, client]));
  const used = new Set<string>();
  for (const pkg of packages) {
    if (!managers.has(pkg.source)) problems.push(`packages: ${pkg.id} has source ${pkg.source}, which has no client file`);
    if (pkg.runs_script && !byId.has("shell")) problems.push(`packages: ${pkg.id} runs a script and there is no shell client`);
    for (const [name, bin] of Object.entries(pkg.bin ?? {})) {
      used.add(bin.client);
      if (!byId.has(bin.client)) problems.push(`packages: ${pkg.id} bin ${name} names client ${bin.client}, which has no client file`);
    }
  }
  return { clients: byId, used };
}
