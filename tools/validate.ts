import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validateClients } from "../clients/validate.ts";
import { ROOT, SCHEMA_VERSION, expandShared, matches, parseJson, readYaml, schemaCheck, shape, thrown } from "../lib.ts";
import { declaredUpstreamsShape } from "./pins.ts";
import { npmPinProblems } from "./sources/npmpins.ts";
import { releasePinProblems } from "./sources/releases.ts";
import { interpreterKeyProblems } from "./interpreters.ts";
import { evidenceProblems } from "./sources/evidence.ts";
import { duplicationProblems, loadTables, readBaseline, repeatedBlocks } from "./duplication.ts";
import { HELIX_LICENSE, HELIX_OUTPUTS } from "./generate.ts";
import { REQUIRED, missingFields } from "./sources/langconfig.ts";
import { codeLoadingProblems, interpreterTrustProblems, loadCodeLoading } from "./codeloading.ts";
import { exceptionProblems, exceptionUrlProblems, loadExceptions } from "./exceptions.ts";
import type { Registered } from "../interfaces/validation.ts";

const LEGACY = ["tools.yaml", "upstreams.yaml", "tools/tools.yaml"];
const FULL_SHA = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const grammarListShape = shape({ properties: { grammars: { elements: { properties: { id: text }, ...open } } }, ...open });
const conflictsShape = shape({ elements: text });
const headerShape = shape({ optionalProperties: { upstream: { optionalProperties: { repo: text, sha: text, license: text }, ...open } }, ...open });
const provenanceShape = shape({ properties: { entries: { values: { values: { values: {} } } } }, ...open });

type Language = { id: string; language_id?: string | undefined; grammar?: string | undefined; embeds?: string[] | undefined; markers?: string[] | undefined; configuration?: object | undefined; fence_names?: string[] | undefined; aliases?: string[] | undefined; file_types?: string[] | undefined; globs?: string[] | undefined; shebangs?: string[] | undefined; servers?: string[] | undefined };
type Header = NonNullable<ReturnType<typeof headerShape>["upstream"]>;
type Server = {
  id: string;
  peers?: { language: string; init_options?: unknown }[] | undefined;
  interpreter?: { id: string; receives: { value?: string | undefined } } | undefined;
  root?: { when_none?: string | undefined; markers?: string[] | undefined } | undefined;
};
type InterpreterKind = { id: string; label?: string | undefined; programs?: string[] | undefined; marker?: string | undefined; active_env?: unknown[] | undefined; executable?: string[] | undefined };
type Packaged = {
  id: string;
  class?: string | undefined;
  qualifiers?: { integrity?: unknown; url?: unknown } | undefined;
  requires?: { runtime: string; programs: string[]; phase: string }[] | undefined;
  artifacts?: { files?: { url?: string | undefined; sha256?: string | undefined }[] | undefined }[] | undefined;
};

type SchemaKey = Extract<keyof Registered, `tools/schema/${string}`>;

function load<Key extends SchemaKey>(key: Key, file: string, rows: (document: Registered[Key]) => { id: string; kind?: string | undefined }[], problems: string[]): Registered[Key] | undefined {
  const value = readYaml(file);
  if (!matches(key, value)) {
    problems.push(...schemaCheck(key)(value, file));
    return undefined;
  }
  const seen = new Set<string>();
  for (const entry of rows(value)) {
    const identity = entry.kind ? `${entry.kind}:${entry.id}` : entry.id;
    if (seen.has(identity)) problems.push(`${file}: duplicate id ${identity}`);
    seen.add(identity);
  }
  return value;
}

const expanded = <Doc extends { shared?: object | undefined }>(document: Doc, key: string) => (document.shared ? expandShared(document, key) : document);

export function filetypeMarkerProblems(filetypes: Language[]) {
  const problems: string[] = [];
  for (const entry of filetypes) for (const marker of entry.markers ?? []) if (!marker.trim()) problems.push(`tools/filetypes.yaml: ${entry.id} lists an empty marker`);
  return problems;
}

export function filetypeGrammarProblems(filetypes: Language[], grammarIds: Set<string>) {
  const problems: string[] = [];
  for (const entry of filetypes) {
    for (const id of [entry.grammar, ...(entry.embeds ?? [])].filter((name) => name !== undefined && name !== "")) {
      if (!grammarIds.has(id!)) problems.push(`tools/filetypes.yaml: ${entry.id} names the grammar ${id}, which neither grammars/grammars.yaml nor grammars/pins.yaml publishes`);
    }
  }
  return problems;
}

export function configurationProblems(filetypes: Language[]) {
  const configurations = new Map(filetypes.map((entry) => [entry.id, entry.configuration ?? {}]));
  return missingFields(configurations, [...configurations.keys()], REQUIRED).map((row) => `tools/filetypes.yaml: ${row.id} lacks ${row.fields.join(", ")} in its configuration, state it or add an exception with the fact`);
}

export function fenceProblems(filetypes: Language[]) {
  const problems: string[] = [];
  const owner = new Map<string, string>();
  for (const entry of filetypes) {
    if (!entry.fence_names!.includes(entry.id)) problems.push(`tools/filetypes.yaml: ${entry.id} does not list its own id in fence_names`);
    for (const name of entry.fence_names!) {
      if (owner.has(name) && owner.get(name) !== entry.id) problems.push(`tools/filetypes.yaml: the fence name ${name} is claimed by ${owner.get(name)} and ${entry.id}`);
      owner.set(name, entry.id);
    }
  }
  return problems;
}

export const CONFLICTS_FILE = "tools/conflicts.baseline.json";

export function claimConflicts(filetypes: Language[]) {
  const claims = new Map<string, Language[]>();
  for (const entry of filetypes) for (const type of entry.file_types ?? []) claims.set(type, [...(claims.get(type) ?? []), entry]);
  return [...claims]
    .filter(([, owners]) => new Set(owners.map((entry) => entry.language_id)).size > 1)
    .map(([type, owners]) => `${type}: ${owners.map((entry) => entry.id).sort().join(", ")}`)
    .sort();
}

export function aliasProblems(filetypes: Language[]) {
  const problems: string[] = [];
  const owner = new Map(filetypes.map((entry) => [entry.id, entry.id]));
  for (const entry of filetypes) {
    for (const alias of entry.aliases ?? []) {
      const held = owner.get(alias);
      if (held && held !== entry.id) problems.push(`tools/filetypes.yaml: the alias ${alias} of ${entry.id} is already ${held}`);
      else owner.set(alias, entry.id);
    }
  }
  return problems;
}

export function languageRuleProblems(filetypes: Language[], servedIds: Set<string>, baseline: string[]) {
  const problems: string[] = [];
  for (const entry of filetypes) {
    const reachable = (entry.file_types ?? []).length + (entry.globs ?? []).length + (entry.shebangs ?? []).length;
    if (!reachable && servedIds.has(entry.id)) problems.push(`tools/filetypes.yaml: ${entry.id} has a tool but no file type, glob or shebang, so no file can reach it`);
  }
  const now = claimConflicts(filetypes);
  const known = new Set(baseline);
  for (const line of now) if (!known.has(line)) problems.push(`tools/filetypes.yaml: new file type claim conflict ${line}`);
  for (const line of baseline) if (!now.includes(line)) problems.push(`${CONFLICTS_FILE}: ${line} no longer conflicts, remove it from the list`);
  return problems;
}

export function licenceProblems(readHeader: (path: string) => Header | undefined, outputs: string[], license: string) {
  const problems: string[] = [];
  for (const path of outputs) {
    const upstream = readHeader(path);
    if (upstream?.license !== license) problems.push(`${path}: derived from ${upstream?.repo}, its upstream block must carry license ${license}`);
    if (!FULL_SHA.test(upstream?.sha ?? "")) problems.push(`${path}: its upstream block must pin a full commit sha`);
  }
  return problems;
}

export function peerProblems(servers: Server[], filetypes: Language[]) {
  const problems: string[] = [];
  const served = new Set(filetypes.filter((entry) => entry.servers?.length).map((entry) => entry.id));
  for (const server of servers) {
    for (const peer of server.peers ?? []) {
      if (!served.has(peer.language)) problems.push(`tools/servers.yaml: ${server.id} has a peer for the language ${peer.language}, which no server serves`);
      for (const name of JSON.stringify(peer.init_options ?? {}).matchAll(/\{([a-z_]+)\}/g)) {
        if (name[1] !== "package_dir") problems.push(`tools/servers.yaml: ${server.id} names the placeholder {${name[1]}} in a peer, only {package_dir} is filled`);
      }
    }
  }
  return problems;
}

export function interpreterProblems(servers: Server[], interpreters: InterpreterKind[]) {
  const problems: string[] = [];
  const table = new Map(interpreters.map((kind) => [kind.id, kind]));
  const used = new Set<string>();
  for (const server of servers) {
    const use = server.interpreter;
    if (!use) continue;
    used.add(use.id);
    const kind = table.get(use.id);
    if (!kind) problems.push(`tools/servers.yaml: ${server.id} uses the interpreter ${use.id}, which the interpreters table does not define`);
    else if (use.receives.value === "executable" && !kind.executable?.length && !kind.programs?.length) problems.push(`tools/servers.yaml: ${server.id} hands an executable to the server and ${kind.id} names none`);
  }
  for (const kind of interpreters) {
    if (!used.has(kind.id)) problems.push(`tools/servers.yaml: the interpreter ${kind.id} is used by no server`);
    if (!(kind.programs?.length || kind.marker || kind.active_env?.length)) problems.push(`tools/servers.yaml: the interpreter ${kind.id} has no programs, marker or active_env to find it`);
    if ((kind.marker || kind.active_env?.length) && !kind.executable?.length) problems.push(`tools/servers.yaml: the interpreter ${kind.id} finds environments but names no executable inside them`);
  }
  return problems;
}

export function rootProblems(servers: Server[]) {
  const problems: string[] = [];
  for (const server of servers) {
    if (server.root?.when_none === "not-offered" && !server.root.markers?.length) problems.push(`tools/servers.yaml: ${server.id} has when_none not-offered and lists no root marker`);
  }
  return problems;
}

export function packageDigestProblems(packages: Packaged[]) {
  const problems: string[] = [];
  for (const pkg of packages) {
    for (const artifact of pkg.artifacts ?? []) {
      for (const file of artifact.files ?? []) {
        if (file.url && !SHA256.test(file.sha256 ?? "")) problems.push(`tools/packages.yaml: ${pkg.id} ${file.url} has no sha256`);
      }
    }
  }
  return problems;
}

export function packageRequirementProblems(packages: Packaged[], toolchains: { id: string; programs: string[] }[]) {
  const problems: string[] = [];
  const known = new Map(toolchains.map((toolchain) => [toolchain.id, toolchain]));
  for (const pkg of packages) {
    const seen = new Set<string>();
    for (const need of pkg.requires ?? []) {
      const toolchain = known.get(need.runtime);
      if (!toolchain) problems.push(`tools/packages.yaml: ${pkg.id} requires the runtime ${need.runtime}, which tools/toolchains.yaml does not define`);
      else for (const program of need.programs) if (!toolchain.programs.includes(program)) problems.push(`tools/packages.yaml: ${pkg.id} requires ${program} of ${need.runtime}, which the toolchain does not list`);
      const key = `${need.runtime}:${need.phase}`;
      if (seen.has(key)) problems.push(`tools/packages.yaml: ${pkg.id} lists the ${need.phase} requirement of ${need.runtime} twice`);
      seen.add(key);
    }
    const sealed = pkg.qualifiers?.integrity !== undefined && pkg.qualifiers?.url !== undefined;
    if (pkg.class === "A" && !sealed) problems.push(`tools/packages.yaml: ${pkg.id} is class A and carries no integrity and url`);
    if (pkg.class !== "A" && pkg.class !== undefined && pkg.qualifiers?.url !== undefined) problems.push(`tools/packages.yaml: ${pkg.id} is class ${pkg.class} and carries an artifact url`);
  }
  return problems;
}

export function validateOffline({ problems }: { problems: string[] }) {
  const upstreams = declaredUpstreamsShape(readYaml("tools/upstreams.yaml"), "tools/upstreams.yaml");
  if (upstreams.schema_version !== SCHEMA_VERSION) problems.push(`tools/upstreams.yaml: schema_version must be ${SCHEMA_VERSION}`);
  if (!SHA256.test(upstreams.mason?.sha256 ?? "") || !upstreams.mason?.tag) problems.push("tools/upstreams.yaml: mason needs a tag and a sha256");
  for (const [name, pin] of Object.entries(upstreams.sources!)) {
    if (!FULL_SHA.test(pin.sha ?? "")) problems.push(`tools/upstreams.yaml: ${name} must be pinned to a full commit sha`);
  }
  problems.push(...releasePinProblems(upstreams.releases), ...npmPinProblems(upstreams.npm));
  for (const name of LEGACY) if (existsSync(join(ROOT, name))) problems.push(`${name}: legacy file must not exist`);

  const documents = {
    packages: load("tools/schema/packages.json", "tools/packages.yaml", (doc) => doc.packages, problems),
    servers: load("tools/schema/servers.json", "tools/servers.yaml", (doc) => doc.servers, problems),
    formatters: load("tools/schema/formatters.json", "tools/formatters.yaml", (doc) => doc.formatters, problems),
    linters: load("tools/schema/linters.json", "tools/linters.yaml", (doc) => doc.linters, problems),
    debuggers: load("tools/schema/debuggers.json", "tools/debuggers.yaml", (doc) => doc.debuggers, problems),
    filetypes: load("tools/schema/filetypes.json", "tools/filetypes.yaml", (doc) => doc.filetypes, problems),
    testrunners: load("tools/schema/testrunners.json", "tools/testrunners.yaml", (doc) => doc.testrunners, problems),
    entrypoints: load("tools/schema/entrypoints.json", "tools/entrypoints.yaml", (doc) => doc.entrypoints, problems),
    toolchains: load("tools/schema/toolchains.json", "tools/toolchains.yaml", (doc) => doc.toolchains, problems),
    schemas: load("tools/schema/schemas.json", "tools/schemas.yaml", (doc) => doc.schemas, problems),
  };
  const { packages, servers, formatters, linters, debuggers, filetypes, testrunners, entrypoints, toolchains, schemas } = documents;
  if (!packages || !servers || !formatters || !linters || !debuggers || !filetypes || !testrunners || !entrypoints || !toolchains || !schemas) return;
  const data = {
    packages: packages.packages,
    servers: expanded(servers, "servers").servers,
    interpreters: servers.interpreters,
    formatters: expanded(formatters, "formatters").formatters,
    linters: linters.linters,
    debuggers: debuggers.debuggers,
    filetypes: filetypes.filetypes,
    testrunners: testrunners.testrunners,
    entrypoints: entrypoints.entrypoints,
    toolchains: toolchains.toolchains,
    schemas: schemas.schemas,
  };
  const packageIds = new Set(data.packages.map((pkg) => pkg.id));
  const filetypeIds = new Set(data.filetypes.map((entry) => entry.id));
  const grammarIds = new Set(["grammars/grammars.yaml", "grammars/pins.yaml"].flatMap((file) => grammarListShape(readYaml(file), file).grammars).map((entry) => entry.id));
  const served = new Set([...data.filetypes.filter((entry) => entry.servers?.length).map((entry) => entry.id), ...[data.formatters, data.linters, data.debuggers].flatMap((list: { filetypes?: string[] | undefined }[]) => list.flatMap((entry) => entry.filetypes ?? []))]);
  const conflictBaseline = conflictsShape(parseJson(readFileSync(join(ROOT, CONFLICTS_FILE), "utf8")), CONFLICTS_FILE);
  problems.push(...languageRuleProblems(data.filetypes, served, conflictBaseline), ...licenceProblems((path) => headerShape(readYaml(path), path).upstream, HELIX_OUTPUTS, HELIX_LICENSE));
  problems.push(...filetypeGrammarProblems(data.filetypes, grammarIds), ...aliasProblems(data.filetypes), ...fenceProblems(data.filetypes));
  problems.push(...configurationProblems(data.filetypes));
  problems.push(...filetypeMarkerProblems(data.filetypes));
  problems.push(...duplicationProblems(repeatedBlocks(loadTables()), readBaseline()));
  problems.push(...rootProblems(data.servers), ...peerProblems(data.servers, data.filetypes), ...interpreterProblems(data.servers, data.interpreters), ...interpreterKeyProblems(data.servers), ...packageRequirementProblems(data.packages, data.toolchains), ...packageDigestProblems(data.packages));
  for (const name of ["servers", "formatters", "linters", "debuggers", "testrunners"] as const) {
    const list: { id: string; package?: string | undefined; filetypes?: string[] | undefined }[] = data[name];
    for (const entry of list) {
      if (entry.package && !packageIds.has(entry.package)) problems.push(`tools/${name}.yaml: ${entry.id} names package ${entry.package}, which does not exist`);
      for (const type of entry.filetypes ?? []) if (!filetypeIds.has(type)) problems.push(`tools/${name}.yaml: ${entry.id} names filetype ${type}, which does not exist`);
    }
  }
  for (const entry of data.testrunners) {
    try {
      new RegExp(entry.pattern.replaceAll("(?P<", "(?<"));
    } catch (error) {
      problems.push(`tools/testrunners.yaml: ${entry.id} has a pattern that is not a regex: ${thrown(error).message}`);
    }
    if (!/\(\?P<(file|name)>/.test(entry.pattern)) problems.push(`tools/testrunners.yaml: ${entry.id} has a pattern that names neither a file nor a name group`);
  }
  problems.push(...codeLoadingProblems(data, loadCodeLoading()), ...interpreterTrustProblems(data.interpreters));
  validateClients({ problems, packages: data.packages, interpreters: data.interpreters });
  const exceptions = loadExceptions();
  const tables = { server: data.servers, formatter: data.formatters, linter: data.linters, debugger: data.debuggers, interpreter: data.interpreters, toolchain: data.toolchains, language: data.filetypes, requirement: data.packages };
  problems.push(...exceptionProblems(exceptions, { tables, provenance: provenanceShape(readYaml("tools/provenance.yaml"), "tools/provenance.yaml").entries }));
  return { data, exceptions, codeLoading: loadCodeLoading() };
}

export async function validateTools({ problems, online }: { problems: string[]; online: boolean }) {
  const offline = validateOffline({ problems });
  if (!offline || !online) return;
  problems.push(...(await exceptionUrlProblems(offline.exceptions)), ...(await evidenceProblems([...offline.exceptions.entries, ...offline.codeLoading])));
}
