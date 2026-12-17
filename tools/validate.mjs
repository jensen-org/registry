import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { validateClients } from "../clients/validate.mjs";
import { ROOT, readYaml } from "../lib.mjs";
import { npmPinProblems } from "./sources/npmpins.mjs";
import { releasePinProblems } from "./sources/releases.mjs";
import { HELIX_LICENSE, HELIX_OUTPUTS, KINDS, LANGUAGES_FILE, OUTPUTS, generate, loadOverrides } from "./generate.mjs";

const POLICY = new Set(["config", "priority", "root", "remedies", "filetypes", "roles", "peers", "interpreter"]);
const WITH_PARSER = new Set(["args", "stdin", "stream", "append_file", "ignore_exitcode"]);
const LEGACY = ["tools.yaml", "upstreams.yaml", "tools/tools.yaml"];
const FILES = { packages: "packages", servers: "servers", formatters: "formatters", linters: "linters", debuggers: "debuggers", filetypes: "filetypes", testrunners: "testrunners", entrypoints: "entrypoints", noise: "noise" };
const FULL_SHA = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;

const schemaOf = (name) => JSON.parse(readFileSync(join(ROOT, `tools/schema/${name}.json`), "utf8"));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function leaves(value, path = []) {
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.entries(value).flatMap(([key, item]) => leaves(item, [...path, key]));
  return [{ path, value }];
}

const at = (object, path) => path.reduce((node, key) => (node && typeof node === "object" ? node[key] : undefined), object);

export function filetypeMarkerProblems(filetypes) {
  const problems = [];
  for (const entry of filetypes) for (const marker of entry.markers ?? []) if (!marker.trim()) problems.push(`tools/filetypes.yaml: ${entry.id} lists an empty marker`);
  return problems;
}

export function filetypeGrammarProblems(filetypes, grammarIds) {
  const problems = [];
  for (const entry of filetypes) {
    for (const id of [entry.grammar, ...(entry.embeds ?? [])].filter(Boolean)) {
      if (!grammarIds.has(id)) problems.push(`tools/filetypes.yaml: ${entry.id} names the grammar ${id}, which neither grammars/grammars.yaml nor grammars/buildable.yaml publishes`);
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

export function noiseProblems(groups) {
  const problems = [];
  const seen = new Set();
  for (const group of groups) {
    if (seen.has(group.id)) problems.push(`tools/noise.yaml: ${group.id} is listed twice`);
    seen.add(group.id);
    for (const dir of group.editor ?? []) if (!group.dirs.includes(dir)) problems.push(`tools/noise.yaml: ${group.id} hides ${dir} from the editor but does not list it in dirs`);
    for (const key of ["inherit", "outputs"]) for (const dir of group[key] ?? []) if (!group.dirs.includes(dir)) problems.push(`tools/noise.yaml: ${group.id} lists ${dir} under ${key} but not in dirs`);
    for (const dir of group.dirs) if (dir.includes("/")) problems.push(`tools/noise.yaml: ${group.id} names ${dir}, a folder name never holds a slash`);
  }
  return problems;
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

export function languageFileProblems(languages, filetypeIds) {
  const problems = [];
  for (const [id, language] of Object.entries(languages ?? {})) {
    if (!filetypeIds.has(id)) problems.push(`${LANGUAGES_FILE}: ${id} names no filetype in tools/filetypes.yaml`);
    for (const marker of language.markers ?? []) if (typeof marker !== "string" || !marker.trim()) problems.push(`${LANGUAGES_FILE}: ${id} lists an empty marker`);
  }
  return problems;
}

export function peerProblems(servers) {
  const problems = [];
  const held = new Set(servers.flatMap((server) => server.roles ?? []));
  for (const server of servers) {
    for (const peer of server.peers ?? []) {
      if (!held.has(peer.target)) problems.push(`tools/servers.yaml: ${server.id} has a peer for the role ${peer.target}, which no server holds`);
      for (const name of JSON.stringify(peer.init_options ?? {}).matchAll(/\{([a-z_]+)\}/g)) {
        if (name[1] !== "package_dir") problems.push(`tools/servers.yaml: ${server.id} names the placeholder {${name[1]}} in a peer, only {package_dir} is filled`);
      }
    }
  }
  return problems;
}

export function interpreterProblems(servers) {
  const problems = [];
  const declared = new Map();
  for (const server of servers) {
    const kind = server.interpreter;
    if (!kind) continue;
    const found = [...(kind.programs ?? []), ...(kind.environments ?? []), ...(kind.active_env ?? [])];
    if (!found.length) problems.push(`tools/servers.yaml: ${server.id} declares the interpreter ${kind.id} with no programs, environments or active_env to find it`);
    if ((kind.environments?.length || kind.active_env?.length) && !kind.executable) problems.push(`tools/servers.yaml: ${server.id} lists environments for ${kind.id} but no executable inside them`);
    if (kind.marker && !kind.environments?.length && !kind.active_env?.length) problems.push(`tools/servers.yaml: ${server.id} names the marker ${kind.marker} for ${kind.id} but lists no environment to hold it`);
    const previous = declared.get(kind.id);
    if (previous && JSON.stringify({ ...previous.kind, receives: 0 }) !== JSON.stringify({ ...kind, receives: 0 })) problems.push(`tools/servers.yaml: ${server.id} and ${previous.server} declare the interpreter ${kind.id} differently`);
    declared.set(kind.id, previous ?? { server: server.id, kind });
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

const RUNTIME_NAME =/^[a-z0-9][a-z0-9._+-]*$/;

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

export function packageRequirementProblems(packages) {
  const problems = [];
  for (const pkg of packages) {
    if (pkg.requires === undefined) continue;
    if (!pkg.requires.length) problems.push(`tools/packages.yaml: ${pkg.id} lists an empty requires`);
    const seen = new Set();
    for (const name of pkg.requires) {
      if (!RUNTIME_NAME.test(name)) problems.push(`tools/packages.yaml: ${pkg.id} requires ${name}, which is not a lowercase program name`);
      else if (seen.has(name)) problems.push(`tools/packages.yaml: ${pkg.id} lists requirement ${name} twice`);
      seen.add(name);
    }
  }
  return problems;
}

export function checkOverrides({ generated, overrides, problems, allowed }) {
  for (const [kind, table] of Object.entries(overrides)) {
    for (const [id, { path, value }] of table) {
      const entry = generated[kind].find((candidate) => candidate.id === id);
      if (!entry) {
        problems.push(`${path}: names no generated ${kind}`);
        continue;
      }
      for (const field of Object.keys(value)) {
        if (!allowed[kind].has(field)) problems.push(`${path}: ${field} is not an allowed override field`);
        else if (!POLICY.has(field) && entry[field] !== undefined && !(kind === "linter" && value.parser && entry.parser === undefined && WITH_PARSER.has(field))) {
          problems.push(`${path}: ${field} is already provided by upstream`);
        }
      }
      for (const leaf of leaves(value)) {
        if (leaf.value !== undefined && same(at(entry, leaf.path), leaf.value)) problems.push(`${path}: ${leaf.path.join(".")} repeats the generated value`);
      }
    }
  }
}

export function validateOffline({ problems }) {
  const upstreams = readYaml("tools/upstreams.yaml");
  if (upstreams.schema_version !== 3) problems.push("tools/upstreams.yaml: schema_version must be 3");
  if (!SHA256.test(upstreams.mason?.sha256 ?? "") || !upstreams.mason?.tag) problems.push("tools/upstreams.yaml: mason needs a tag and a sha256");
  for (const [name, pin] of Object.entries(upstreams.sources ?? {})) {
    if (!FULL_SHA.test(pin.sha ?? "")) problems.push(`tools/upstreams.yaml: ${name} must be pinned to a full commit sha`);
  }
  problems.push(...releasePinProblems(upstreams.releases), ...npmPinProblems(upstreams.npm));
  for (const name of LEGACY) if (existsSync(join(ROOT, name))) problems.push(`${name}: legacy file must not exist`);

  const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
  const data = {};
  for (const [name, key] of Object.entries(FILES)) {
    const file = `tools/${name}.yaml`;
    const schema = schemaOf(name);
    const validate = ajv.compile(schema);
    const value = readYaml(file);
    if (!validate(value)) {
      for (const error of validate.errors.slice(0, 20)) problems.push(`${file}: ${error.instancePath || "/"} ${error.message}`);
      continue;
    }
    data[name] = value[key];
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
  const grammarIds = new Set(["grammars/grammars.yaml", "grammars/buildable.yaml"].flatMap((file) => readYaml(file).grammars ?? []).map((entry) => entry.id));
  const served = new Set(["servers", "formatters", "linters", "debuggers"].flatMap((name) => data[name].flatMap((entry) => entry.filetypes ?? [])));
  const conflictBaseline = existsSync(join(ROOT, CONFLICTS_FILE)) ? JSON.parse(readFileSync(join(ROOT, CONFLICTS_FILE), "utf8")) : [];
  problems.push(...languageRuleProblems(data.filetypes, served, conflictBaseline), ...licenceProblems((path) => readYaml(path).upstream, HELIX_OUTPUTS, HELIX_LICENSE));
  problems.push(...filetypeGrammarProblems(data.filetypes, grammarIds), ...aliasProblems(data.filetypes), ...noiseProblems(data.noise));
  problems.push(...filetypeMarkerProblems(data.filetypes), ...languageFileProblems(readYaml(LANGUAGES_FILE).filetypes, filetypeIds));
  problems.push(...rootProblems(data.servers), ...peerProblems(data.servers), ...interpreterProblems(data.servers), ...packageRequirementProblems(data.packages), ...packageDigestProblems(data.packages));
  for (const name of ["servers", "formatters", "linters", "debuggers", "testrunners"]) {
    for (const entry of data[name] ?? []) {
      if (entry.package && !packageIds.has(entry.package)) problems.push(`tools/${name}.yaml: ${entry.id} names package ${entry.package}, which does not exist`);
      for (const type of entry.filetypes ?? []) if (!filetypeIds.has(type)) problems.push(`tools/${name}.yaml: ${entry.id} names filetype ${type}, which does not exist`);
    }
  }
  for (const entry of data.testrunners ?? []) {
    try {
      new RegExp(entry.pattern.replaceAll("(?P<", "(?<"));
    } catch (error) {
      problems.push(`tools/testrunners.yaml: ${entry.id} has a pattern that is not a regex: ${error.message}`);
    }
    if (!/\(\?P<(file|name)>/.test(entry.pattern)) problems.push(`tools/testrunners.yaml: ${entry.id} has a pattern that names neither a file nor a name group`);
  }
  validateClients({ problems, packages: data.packages });
  const allowed = {};
  for (const [kind, plural] of Object.entries(KINDS)) allowed[kind] = new Set(Object.keys(schemaOf(plural).$defs.entry.properties));
  return { data, allowed };
}

export async function validateTools({ problems, online }) {
  const offline = validateOffline({ problems });
  if (!offline) return;
  const overrides = loadOverrides();
  for (const [kind, plural] of Object.entries(KINDS)) {
    const ids = new Set(offline.data[plural].map((entry) => entry.id));
    for (const [id, { path, value }] of overrides[kind]) {
      if (!ids.has(id) && !online) problems.push(`${path}: names no ${kind} in tools/${plural}.yaml`);
      for (const field of Object.keys(value)) if (!offline.allowed[kind].has(field)) problems.push(`${path}: ${field} is not an allowed override field`);
    }
  }
  if (!online) return;
  const { files, generated } = await generate(readYaml("tools/upstreams.yaml"));
  checkOverrides({ generated, overrides, problems, allowed: offline.allowed });
  for (const path of OUTPUTS) {
    if (readFileSync(join(ROOT, path), "utf8") !== files.get(path)) problems.push(`${path}: differs from what its pinned upstreams generate, run npm run track`);
  }
}
