import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validateClients } from "../clients/validate.mjs";
import { ROOT, SCHEMA_VERSION, expandShared, readYaml, schemaCheck } from "../lib.mjs";
import { npmPinProblems } from "./sources/npmpins.mjs";
import { releasePinProblems } from "./sources/releases.mjs";
import { interpreterKeyProblems } from "./interpreters.mjs";
import { evidenceProblems } from "./sources/evidence.mjs";
import { duplicationProblems, loadTables, readBaseline, repeatedBlocks } from "./duplication.mjs";
import { HELIX_LICENSE, HELIX_OUTPUTS } from "./generate.mjs";
import { REQUIRED, missingFields } from "./sources/langconfig.mjs";
import { codeLoadingProblems, interpreterTrustProblems, loadCodeLoading } from "./codeloading.mjs";
import { exceptionProblems, exceptionUrlProblems, loadExceptions } from "./exceptions.mjs";

const LEGACY = ["tools.yaml", "upstreams.yaml", "tools/tools.yaml"];
const FILES = { packages: "packages", servers: "servers", formatters: "formatters", linters: "linters", debuggers: "debuggers", filetypes: "filetypes", testrunners: "testrunners", entrypoints: "entrypoints", toolchains: "toolchains", schemas: "schemas" };
const FULL_SHA = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;

export function filetypeMarkerProblems(filetypes) {
  const problems = [];
  for (const entry of filetypes) for (const marker of entry.markers ?? []) if (!marker.trim()) problems.push(`tools/filetypes.yaml: ${entry.id} lists an empty marker`);
  return problems;
}

export function filetypeGrammarProblems(filetypes, grammarIds) {
  const problems = [];
  for (const entry of filetypes) {
    for (const id of [entry.grammar, ...(entry.embeds ?? [])].filter(Boolean)) {
      if (!grammarIds.has(id)) problems.push(`tools/filetypes.yaml: ${entry.id} names the grammar ${id}, which neither grammars/grammars.yaml nor grammars/pins.yaml publishes`);
    }
  }
  return problems;
}

export function configurationProblems(filetypes) {
  const configurations = new Map(filetypes.map((entry) => [entry.id, entry.configuration ?? {}]));
  return missingFields(configurations, [...configurations.keys()], REQUIRED).map((row) => `tools/filetypes.yaml: ${row.id} lacks ${row.fields.join(", ")} in its configuration, state it or add an exception with the fact`);
}

export function fenceProblems(filetypes) {
  const problems = [];
  const owner = new Map();
  for (const entry of filetypes) {
    if (!entry.fence_names.includes(entry.id)) problems.push(`tools/filetypes.yaml: ${entry.id} does not list its own id in fence_names`);
    for (const name of entry.fence_names) {
      if (owner.has(name) && owner.get(name) !== entry.id) problems.push(`tools/filetypes.yaml: the fence name ${name} is claimed by ${owner.get(name)} and ${entry.id}`);
      owner.set(name, entry.id);
    }
  }
  return problems;
}

export const CONFLICTS_FILE = "tools/conflicts.baseline.json";

export function claimConflicts(filetypes) {
  const claims = new Map();
  for (const entry of filetypes) for (const type of entry.file_types ?? []) claims.set(type, [...(claims.get(type) ?? []), entry]);
  return [...claims]
    .filter(([, owners]) => new Set(owners.map((entry) => entry.language_id)).size > 1)
    .map(([type, owners]) => `${type}: ${owners.map((entry) => entry.id).sort().join(", ")}`)
    .sort();
}

export function aliasProblems(filetypes) {
  const problems = [];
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

export function languageRuleProblems(filetypes, servedIds, baseline) {
  const problems = [];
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

export function licenceProblems(readHeader, outputs, license) {
  const problems = [];
  for (const path of outputs) {
    const upstream = readHeader(path);
    if (upstream?.license !== license) problems.push(`${path}: derived from ${upstream?.repo}, its upstream block must carry license ${license}`);
    if (!FULL_SHA.test(upstream?.sha ?? "")) problems.push(`${path}: its upstream block must pin a full commit sha`);
  }
  return problems;
}

export function peerProblems(servers, filetypes) {
  const problems = [];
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

export function interpreterProblems(servers, interpreters) {
  const problems = [];
  const table = new Map(interpreters.map((kind) => [kind.id, kind]));
  const used = new Set();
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

export function rootProblems(servers) {
  const problems = [];
  for (const server of servers) {
    if (server.root?.when_none === "not-offered" && !server.root.markers?.length) problems.push(`tools/servers.yaml: ${server.id} has when_none not-offered and lists no root marker`);
  }
  return problems;
}

export function packageDigestProblems(packages) {
  const problems = [];
  for (const pkg of packages) {
    for (const artifact of pkg.artifacts ?? []) {
      for (const file of artifact.files ?? []) {
        if (file.url && !SHA256.test(file.sha256 ?? "")) problems.push(`tools/packages.yaml: ${pkg.id} ${file.url} has no sha256`);
      }
    }
  }
  return problems;
}

export function packageRequirementProblems(packages, toolchains) {
  const problems = [];
  const known = new Map(toolchains.map((toolchain) => [toolchain.id, toolchain]));
  for (const pkg of packages) {
    const seen = new Set();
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

export function conventionProblems(conventions) {
  const invalid = schemaCheck("tools/schema/conventions.json")(conventions, "tools/conventions.yaml");
  for (const frame of invalid.length ? [] : conventions.logs.frames) {
    if (/\(\?<?[=!]|\\[1-9]|\\k</.test(frame)) invalid.push(`tools/conventions.yaml: the frame ${frame} uses lookaround or a backreference, which Rust regex refuses`);
    try {
      new RegExp(frame.replaceAll("(?P<", "(?<"));
    } catch (error) {
      invalid.push(`tools/conventions.yaml: the frame ${frame} is not a regex: ${error.message}`);
    }
  }
  return invalid;
}

export function validateOffline({ problems }) {
  const upstreams = readYaml("tools/upstreams.yaml");
  if (upstreams.schema_version !== SCHEMA_VERSION) problems.push(`tools/upstreams.yaml: schema_version must be ${SCHEMA_VERSION}`);
  if (!SHA256.test(upstreams.mason?.sha256 ?? "") || !upstreams.mason?.tag) problems.push("tools/upstreams.yaml: mason needs a tag and a sha256");
  for (const [name, pin] of Object.entries(upstreams.sources)) {
    if (!FULL_SHA.test(pin.sha ?? "")) problems.push(`tools/upstreams.yaml: ${name} must be pinned to a full commit sha`);
  }
  problems.push(...releasePinProblems(upstreams.releases), ...npmPinProblems(upstreams.npm));
  for (const name of LEGACY) if (existsSync(join(ROOT, name))) problems.push(`${name}: legacy file must not exist`);
  problems.push(...conventionProblems(readYaml("tools/conventions.yaml")));

  const data = {};
  for (const [name, key] of Object.entries(FILES)) {
    const file = `tools/${name}.yaml`;
    const value = readYaml(file);
    const invalid = schemaCheck(`tools/schema/${name}.json`)(value, file);
    if (invalid.length) {
      problems.push(...invalid);
      continue;
    }
    data[name] = (value.shared ? expandShared(value, key) : value)[key];
    if (name === "servers") data.interpreters = value.interpreters;
    const seen = new Set();
    for (const entry of value[key]) {
      const identity = entry.kind ? `${entry.kind}:${entry.id}` : entry.id;
      if (seen.has(identity)) problems.push(`${file}: duplicate id ${identity}`);
      seen.add(identity);
    }
  }
  if (Object.keys(FILES).some((name) => !data[name])) return;
  const packageIds = new Set(data.packages.map((pkg) => pkg.id));
  const filetypeIds = new Set(data.filetypes.map((entry) => entry.id));
  const grammarIds = new Set(["grammars/grammars.yaml", "grammars/pins.yaml"].flatMap((file) => readYaml(file).grammars).map((entry) => entry.id));
  const served = new Set([...data.filetypes.filter((entry) => entry.servers?.length).map((entry) => entry.id), ...["formatters", "linters", "debuggers"].flatMap((name) => data[name].flatMap((entry) => entry.filetypes ?? []))]);
  const conflictBaseline = JSON.parse(readFileSync(join(ROOT, CONFLICTS_FILE), "utf8"));
  problems.push(...languageRuleProblems(data.filetypes, served, conflictBaseline), ...licenceProblems((path) => readYaml(path).upstream, HELIX_OUTPUTS, HELIX_LICENSE));
  problems.push(...filetypeGrammarProblems(data.filetypes, grammarIds), ...aliasProblems(data.filetypes), ...fenceProblems(data.filetypes));
  problems.push(...configurationProblems(data.filetypes));
  problems.push(...filetypeMarkerProblems(data.filetypes));
  problems.push(...duplicationProblems(repeatedBlocks(loadTables()), readBaseline()));
  problems.push(...rootProblems(data.servers), ...peerProblems(data.servers, data.filetypes), ...interpreterProblems(data.servers, data.interpreters), ...interpreterKeyProblems(data.servers), ...packageRequirementProblems(data.packages, data.toolchains), ...packageDigestProblems(data.packages));
  for (const name of ["servers", "formatters", "linters", "debuggers", "testrunners"]) {
    for (const entry of data[name]) {
      if (entry.package && !packageIds.has(entry.package)) problems.push(`tools/${name}.yaml: ${entry.id} names package ${entry.package}, which does not exist`);
      for (const type of entry.filetypes ?? []) if (!filetypeIds.has(type)) problems.push(`tools/${name}.yaml: ${entry.id} names filetype ${type}, which does not exist`);
    }
  }
  for (const entry of data.testrunners) {
    try {
      new RegExp(entry.pattern.replaceAll("(?P<", "(?<"));
    } catch (error) {
      problems.push(`tools/testrunners.yaml: ${entry.id} has a pattern that is not a regex: ${error.message}`);
    }
    if (!/\(\?P<(file|name)>/.test(entry.pattern)) problems.push(`tools/testrunners.yaml: ${entry.id} has a pattern that names neither a file nor a name group`);
  }
  problems.push(...codeLoadingProblems(data, loadCodeLoading()), ...interpreterTrustProblems(data.interpreters));
  validateClients({ problems, packages: data.packages, interpreters: data.interpreters });
  const exceptions = loadExceptions();
  const tables = { server: data.servers, formatter: data.formatters, linter: data.linters, debugger: data.debuggers, interpreter: data.interpreters, toolchain: data.toolchains, language: data.filetypes };
  problems.push(...exceptionProblems(exceptions, { tables, provenance: readYaml("tools/provenance.yaml").entries }));
  return { data, exceptions, codeLoading: loadCodeLoading() };
}

export async function validateTools({ problems, online }) {
  const offline = validateOffline({ problems });
  if (!offline || !online) return;
  problems.push(...(await exceptionUrlProblems(offline.exceptions)), ...(await evidenceProblems([...offline.exceptions.entries, ...offline.codeLoading])));
}
