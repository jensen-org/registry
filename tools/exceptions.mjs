import { fetchWithRetry, pMap, readYaml, schemaCheck } from "../lib.mjs";

export const EXCEPTIONS_FILE = "tools/exceptions.yaml";
export const PROVENANCE_KIND = { language: "filetype", requirement: "package" };
export const OUTPUT_GROUP = new Set(["args", "stdin", "stream", "append_file", "ignore_exitcode"]);
const asItem = (item) => (typeof item === "string" ? { name: item } : item);
const plainItem = (item) => (Object.keys(item).length === 1 ? item.name : item);

function mergeConfig(entry, items, label, problems) {
  const merged = entry.config.map(asItem);
  for (const item of items.map((raw) => structuredClone(asItem(raw)))) {
    const at = merged.findIndex((held) => held.name === item.name);
    if (at < 0) merged.push(item);
    else if (Object.keys(item).length === 1) problems.push(`${label} lists the config name ${item.name} of ${entry.id}, which upstream now carries, remove it`);
    else merged[at] = { ...merged[at], ...item };
  }
  entry.config = merged.map(plainItem);
}

const PACKAGE_KINDS = ["formatter", "linter"];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const source = (id) => `exception:${id}`;

export const loadExceptions = () => readYaml(EXCEPTIONS_FILE);

function hitsOf({ kind, id }, tables) {
  if (kind === "package") return PACKAGE_KINDS.flatMap((table) => tables[table].filter((entry) => entry.package === id).map((entry) => ({ table, entry })));
  return (tables[kind] ?? []).filter((entry) => entry.id === id).map((entry) => ({ table: kind, entry }));
}

export function listServers(languages, exceptions) {
  for (const { id, target, set } of exceptions.entries.filter((entry) => entry.target.kind === "language" && entry.set?.servers)) {
    const language = languages.find((candidate) => candidate.id === target.id);
    if (!language) throw new Error(`${EXCEPTIONS_FILE}: ${id} targets the language ${target.id}, which upstream no longer generates`);
    const links = language.servers ?? [];
    const listed = set.servers.filter((server) => links.some((link) => link.id === server));
    if (listed.length) throw new Error(`${EXCEPTIONS_FILE}: ${id} lists ${listed.join(", ")} for ${target.id}, which upstream now lists, remove them`);
    language.servers = [...links, ...set.servers.map((server) => ({ id: server }))];
  }
}

const needKey = (need) => `${need.runtime}:${need.phase}`;

export function applyExceptions(tables, exceptions, kinds) {
  const problems = [];
  const notes = [];
  const out = Object.fromEntries(Object.entries(tables).map(([name, list]) => [name, list.map((entry) => ({ ...entry }))]));
  const note = (table, id, field, exceptionId) => notes.push({ table: PROVENANCE_KIND[table] ?? table, id, field, source: source(exceptionId) });
  for (const exception of exceptions.entries.filter((entry) => kinds.includes(entry.target.kind))) {
    const { id, target, set, exclude } = exception;
    const label = `${EXCEPTIONS_FILE}: ${id}`;
    if (target.kind === "interpreter") {
      if (out.interpreter.some((entry) => entry.id === target.id)) problems.push(`${label} defines the interpreter ${target.id}, which upstream now generates, remove the entry`);
      else {
        out.interpreter.push({ id: target.id, ...structuredClone(set) });
        for (const field of Object.keys(set)) note("interpreter", target.id, field, id);
      }
      continue;
    }
    const hits = hitsOf(target, out);
    if (!hits.length) {
      problems.push(`${label} targets the ${target.kind} ${target.id}, which upstream no longer generates, remove or retarget the entry`);
      continue;
    }
    for (const { table, entry } of hits) {
      if (exclude) {
        if (entry.runnable !== false) problems.push(`${label} excludes ${table} ${entry.id}, which upstream now resolves in full, remove the entry`);
        out[table] = out[table].filter((candidate) => candidate !== entry);
        note(table, entry.id, "excluded", id);
        continue;
      }
      const parsed = entry.parser !== undefined;
      const unpackaged = table === "debugger" && entry.package === undefined;
      const replaces = (field) => (table === "linter" && set.parser !== undefined && !parsed && OUTPUT_GROUP.has(field)) || (unpackaged && ["adapter", "configurations"].includes(field));
      for (const [field, value] of Object.entries(set)) {
        if (field === "configuration" && table === "language") {
          entry.configuration = { ...entry.configuration };
          for (const [part, fact] of Object.entries(value)) {
            if (entry.configuration[part] !== undefined && !entry.configuration[part].not_applicable) problems.push(`${label} sets configuration.${part} of ${entry.id}, which upstream now carries, remove the field or the entry`);
            else entry.configuration[part] = structuredClone(fact);
            note(table, entry.id, `configuration.${part}`, id);
          }
          continue;
        }
        if (field === "servers" && table === "language") {
          const dropped = value.filter((server) => !entry.servers.includes(server));
          if (dropped.length) problems.push(`${label} lists ${dropped.join(", ")} for ${entry.id}, which is not generated as a server`);
        } else if (field === "requires" && table === "requirement") {
          const held = entry.requires ?? [];
          const stated = value.filter((need) => held.some((other) => needKey(other) === needKey(need)));
          if (stated.length) problems.push(`${label} adds ${stated.map(needKey).join(", ")} to ${entry.id}, which upstream now states, remove it`);
          else entry.requires = [...held, ...structuredClone(value)].sort((a, b) => (needKey(a) < needKey(b) ? -1 : 1));
        } else if (field === "config" && entry.config !== undefined) mergeConfig(entry, value, label, problems);
        else if (entry[field] !== undefined && !replaces(field)) problems.push(`${label} sets ${field} of ${table} ${entry.id}, which upstream now carries, remove the field or the entry`);
        else entry[field] = structuredClone(value);
        note(table, entry.id, field, id);
      }
    }
  }
  return { tables: out, notes, problems };
}

export function exceptionProblems(file, outputs) {
  const problems = schemaCheck("tools/schema/exceptions.json")(file, EXCEPTIONS_FILE);
  if (problems.length) return problems;
  const seen = new Set();
  for (const entry of file.entries) {
    const label = `${EXCEPTIONS_FILE}: ${entry.id}`;
    if (seen.has(entry.id)) problems.push(`${label} is declared twice`);
    seen.add(entry.id);
    if (entry.set && !(entry.remove_when.generated_has in entry.set)) problems.push(`${label} names ${entry.remove_when.generated_has} in remove_when, which its set does not hold`);
    const stated = entry.target.kind === "toolchain" || (entry.target.kind === "language" && entry.set?.configuration);
    if (stated && !entry.evidence?.length) problems.push(`${label} states a fact and quotes no evidence, add the sentence of the source that says it`);
    problems.push(...outputProblems(entry, outputs, label));
  }
  const count = file.entries.length;
  if (count > file.max_entries) problems.push(`${EXCEPTIONS_FILE}: ${count} entries exceed max_entries ${file.max_entries}, remove one first`);
  if (count < file.max_entries) problems.push(`${EXCEPTIONS_FILE}: max_entries ${file.max_entries} is above the ${count} entries, lower it`);
  return problems;
}

const holds = (found, wanted, field) =>
  field === "servers" || field === "requires" ? wanted.every((item) => (found ?? []).some((held) => same(held, item))) : field === "config" ? wanted.every((item) => (found ?? []).some((held) => Object.entries(asItem(item)).every(([key, part]) => same(asItem(held)[key], part)))) : same(found, wanted);

function outputProblems({ id, target, set, exclude }, { tables, provenance }, label) {
  const hits = hitsOf(target, tables);
  if (exclude) return hits.length ? [`${label} excludes ${target.id}, which the output still carries`] : [];
  if (!hits.length) return [`${label} targets the ${target.kind} ${target.id}, which the output no longer carries`];
  const problems = [];
  for (const { table, entry } of hits) {
    for (const [field, value] of Object.entries(set)) {
      if (field === "configuration" && table === "language") {
        for (const [part, fact] of Object.entries(value)) {
          if (!same(entry.configuration?.[part], fact)) problems.push(`${label} sets configuration.${part} of ${entry.id}, but the output differs, run npm run track`);
          if (provenance.filetype?.[entry.id]?.[`configuration.${part}`] !== source(id)) problems.push(`${label} sets configuration.${part} of ${entry.id} without the provenance tag ${source(id)}`);
        }
        continue;
      }
      if (!holds(entry[field], value, field)) problems.push(`${label} sets ${field} of ${entry.id}, but the output differs, run npm run track`);
      if (provenance[PROVENANCE_KIND[table] ?? table]?.[entry.id]?.[field] !== source(id)) problems.push(`${label} sets ${field} of ${entry.id} without the provenance tag ${source(id)}`);
    }
  }
  return problems;
}

export async function exceptionUrlProblems(file) {
  const problems = [];
  const urls = [...new Set(file.entries.map((entry) => entry.upstream_to_ask))];
  await pMap(
    urls,
    async (url) => {
      const response = await fetchWithRetry(url, { method: "HEAD", headers: { "user-agent": "registry" } });
      if (!response.ok) for (const entry of file.entries.filter((candidate) => candidate.upstream_to_ask === url)) problems.push(`${EXCEPTIONS_FILE}: ${entry.id} asks ${url}, which answers ${response.status}`);
    },
    { concurrency: 16 },
  );
  return problems;
}
