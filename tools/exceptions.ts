import { fetchWithRetry, isRecord, pMap, readYaml, record, schemaCheck, shape } from "../lib.ts";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const exceptionsShape = shape({
  properties: {
    entries: {
      elements: {
        properties: { id: text, target: { properties: { kind: text, id: text } } },
        optionalProperties: {
          set: { values: {} },
          exclude: {},
          remove_when: { optionalProperties: { generated_has: text }, ...open },
          evidence: { elements: { properties: { url: text, quote: text }, ...open } },
          upstream_to_ask: text,
        },
        ...open,
      },
    },
  },
  optionalProperties: { max_entries: { type: "uint32" } },
  ...open,
});
const needsShape = shape({ elements: { properties: { runtime: text, phase: text }, ...open } });
const stringsShape = shape({ elements: text });

export type Exceptions = ReturnType<typeof exceptionsShape>;
type Exception = Exceptions["entries"][number];
type Row = { id: string };
type Tables = Record<string, Row[]>;
type Hit = { table: string; entry: Row };
type Note = { table: string; id: string; field: string; source: string };
type Language = { id: string; servers?: { id?: string | undefined }[] | undefined };
type Provenance = Partial<Record<string, Partial<Record<string, Partial<Record<string, unknown>>>>>>;

export const EXCEPTIONS_FILE = "tools/exceptions.yaml";
export const PROVENANCE_KIND: Record<string, string> = { language: "filetype", requirement: "package" };
export const OUTPUT_GROUP = new Set(["args", "stdin", "stream", "append_file", "ignore_exitcode"]);
const asItem = (item: unknown) => (typeof item === "string" ? { name: item } : record(item, "a config entry"));
const plainItem = (item: Record<string, unknown>) => (Object.keys(item).length === 1 ? item.name : item);
const itemsOf = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new TypeError("a config list is not a list");
  return value;
};

function mergeConfig(entry: Row, items: unknown, label: string, problems: string[]) {
  const merged = itemsOf(Reflect.get(entry, "config")).map(asItem);
  for (const item of itemsOf(items).map((raw) => structuredClone(asItem(raw)))) {
    const at = merged.findIndex((held) => held.name === item.name);
    if (at < 0) merged.push(item);
    else if (Object.keys(item).length === 1) problems.push(`${label} lists the config name ${String(item.name)} of ${entry.id}, which upstream now carries, remove it`);
    else merged[at] = { ...merged[at], ...item };
  }
  Reflect.set(entry, "config", merged.map(plainItem));
}

const PACKAGE_KINDS = ["formatter", "linter"];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const source = (id: string) => `exception:${id}`;

export const loadExceptions = () => exceptionsShape(readYaml(EXCEPTIONS_FILE), EXCEPTIONS_FILE);

function hitsOf({ kind, id }: Exception["target"], tables: Tables): Hit[] {
  if (kind === "package") return PACKAGE_KINDS.flatMap((table) => tables[table]!.filter((entry) => Reflect.get(entry, "package") === id).map((entry) => ({ table, entry })));
  return (tables[kind] ?? []).filter((entry) => entry.id === id).map((entry) => ({ table: kind, entry }));
}

export function listServers(languages: Language[], exceptions: Exceptions) {
  for (const { id, target, set } of exceptions.entries.filter((entry) => entry.target.kind === "language" && entry.set?.servers)) {
    const language = languages.find((candidate) => candidate.id === target.id);
    if (!language) throw new Error(`${EXCEPTIONS_FILE}: ${id} targets the language ${target.id}, which upstream no longer generates`);
    const links = language.servers ?? [];
    const servers = stringsShape(set!.servers, `${id} servers`);
    const listed = servers.filter((server) => links.some((link) => link.id === server));
    if (listed.length) throw new Error(`${EXCEPTIONS_FILE}: ${id} lists ${listed.join(", ")} for ${target.id}, which upstream now lists, remove them`);
    language.servers = [...links, ...servers.map((server) => ({ id: server }))];
  }
}

const needKey = (need: { runtime: string; phase: string }) => `${need.runtime}:${need.phase}`;

function copied<Held extends Tables>(tables: Held): Held;
function copied(tables: Tables): Tables {
  return Object.fromEntries(Object.entries(tables).map(([name, list]): [string, Row[]] => [name, list.map((entry) => ({ ...entry }))]));
}

export function applyExceptions<Held extends Tables>(tables: Held, exceptions: Exceptions, kinds: string[]) {
  const problems: string[] = [];
  const notes: Note[] = [];
  const out = copied(tables);
  const note = (table: string, id: string, field: string, exceptionId: string) => notes.push({ table: PROVENANCE_KIND[table] ?? table, id, field, source: source(exceptionId) });
  for (const exception of exceptions.entries.filter((entry) => kinds.includes(entry.target.kind))) {
    const { id, target, set, exclude } = exception;
    const label = `${EXCEPTIONS_FILE}: ${id}`;
    if (target.kind === "interpreter") {
      const interpreters: Row[] = out.interpreter!;
      if (interpreters.some((entry) => entry.id === target.id)) problems.push(`${label} defines the interpreter ${target.id}, which upstream now generates, remove the entry`);
      else {
        interpreters.push({ id: target.id, ...structuredClone(set) });
        for (const field of Object.keys(set!)) note("interpreter", target.id, field, id);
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
        if (Reflect.get(entry, "runnable") !== false) problems.push(`${label} excludes ${table} ${entry.id}, which upstream now resolves in full, remove the entry`);
        Reflect.set(out, table, out[table]!.filter((candidate) => candidate !== entry));
        note(table, entry.id, "excluded", id);
        continue;
      }
      const parsed = Reflect.get(entry, "parser") !== undefined;
      const unpackaged = table === "debugger" && Reflect.get(entry, "package") === undefined;
      const replaces = (field: string) => (table === "linter" && set!.parser !== undefined && !parsed && OUTPUT_GROUP.has(field)) || (unpackaged && ["adapter", "configurations"].includes(field));
      for (const [field, value] of Object.entries(set!)) {
        const current: unknown = Reflect.get(entry, field);
        if (field === "configuration" && table === "language") {
          const configuration = { ...record(current ?? {}, `${entry.id} configuration`) };
          Reflect.set(entry, field, configuration);
          for (const [part, fact] of Object.entries(record(value, `${label} configuration`))) {
            const held = configuration[part];
            if (held !== undefined && !(isRecord(held) && held.not_applicable)) problems.push(`${label} sets configuration.${part} of ${entry.id}, which upstream now carries, remove the field or the entry`);
            else configuration[part] = structuredClone(fact);
            note(table, entry.id, `configuration.${part}`, id);
          }
          continue;
        }
        if (field === "servers" && table === "language") {
          const listed = stringsShape(current, `${entry.id} servers`);
          const dropped = stringsShape(value, `${label} servers`).filter((server) => !listed.includes(server));
          if (dropped.length) problems.push(`${label} lists ${dropped.join(", ")} for ${entry.id}, which is not generated as a server`);
        } else if (field === "requires" && table === "requirement") {
          const held = needsShape(current ?? [], `${entry.id} requires`);
          const added = needsShape(value, `${label} requires`);
          const stated = added.filter((need) => held.some((other) => needKey(other) === needKey(need)));
          if (stated.length) problems.push(`${label} adds ${stated.map(needKey).join(", ")} to ${entry.id}, which upstream now states, remove it`);
          else Reflect.set(entry, field, [...held, ...structuredClone(added)].sort((a, b) => (needKey(a) < needKey(b) ? -1 : 1)));
        } else if (field === "config" && current !== undefined) mergeConfig(entry, value, label, problems);
        else if (current !== undefined && !replaces(field)) problems.push(`${label} sets ${field} of ${table} ${entry.id}, which upstream now carries, remove the field or the entry`);
        else Reflect.set(entry, field, structuredClone(value));
        note(table, entry.id, field, id);
      }
    }
  }
  return { tables: out, notes, problems };
}

type Outputs = { tables: Tables; provenance: Provenance };

export function exceptionProblems(declared: unknown, outputs: Outputs) {
  const problems = schemaCheck("tools/schema/exceptions.json")(declared, EXCEPTIONS_FILE);
  if (problems.length) return problems;
  const file = exceptionsShape(declared, EXCEPTIONS_FILE);
  const seen = new Set<string>();
  for (const entry of file.entries) {
    const label = `${EXCEPTIONS_FILE}: ${entry.id}`;
    if (seen.has(entry.id)) problems.push(`${label} is declared twice`);
    seen.add(entry.id);
    const awaited = entry.remove_when?.generated_has;
    if (entry.set && !(awaited && Object.hasOwn(entry.set, awaited))) problems.push(`${label} names ${awaited} in remove_when, which its set does not hold`);
    const stated = entry.target.kind === "toolchain" || (entry.target.kind === "language" && entry.set?.configuration);
    if (stated && !entry.evidence?.length) problems.push(`${label} states a fact and quotes no evidence, add the sentence of the source that says it`);
    problems.push(...outputProblems(entry, outputs, label));
  }
  const count = file.entries.length;
  if (count > file.max_entries!) problems.push(`${EXCEPTIONS_FILE}: ${count} entries exceed max_entries ${file.max_entries}, remove one first`);
  if (count < file.max_entries!) problems.push(`${EXCEPTIONS_FILE}: max_entries ${file.max_entries} is above the ${count} entries, lower it`);
  return problems;
}

const holds = (found: unknown, wanted: unknown, field: string) =>
  field === "servers" || field === "requires" ? itemsOf(wanted).every((item) => itemsOf(found ?? []).some((held) => same(held, item))) : field === "config" ? itemsOf(wanted).every((item) => itemsOf(found ?? []).some((held) => Object.entries(asItem(item)).every(([key, part]) => same(asItem(held)[key], part)))) : same(found, wanted);

function outputProblems({ id, target, set, exclude }: Exception, { tables, provenance }: Outputs, label: string) {
  const hits = hitsOf(target, tables);
  if (exclude) return hits.length ? [`${label} excludes ${target.id}, which the output still carries`] : [];
  if (!hits.length) return [`${label} targets the ${target.kind} ${target.id}, which the output no longer carries`];
  const problems: string[] = [];
  for (const { table, entry } of hits) {
    for (const [field, value] of Object.entries(set!)) {
      const current: unknown = Reflect.get(entry, field);
      if (field === "configuration" && table === "language") {
        const configuration = record(current ?? {}, `${entry.id} configuration`);
        for (const [part, fact] of Object.entries(record(value, `${label} configuration`))) {
          if (!same(configuration[part], fact)) problems.push(`${label} sets configuration.${part} of ${entry.id}, but the output differs, run npm run track`);
          if (provenance.filetype?.[entry.id]?.[`configuration.${part}`] !== source(id)) problems.push(`${label} sets configuration.${part} of ${entry.id} without the provenance tag ${source(id)}`);
        }
        continue;
      }
      if (!holds(current, value, field)) problems.push(`${label} sets ${field} of ${entry.id}, but the output differs, run npm run track`);
      if (provenance[PROVENANCE_KIND[table] ?? table]?.[entry.id]?.[field] !== source(id)) problems.push(`${label} sets ${field} of ${entry.id} without the provenance tag ${source(id)}`);
    }
  }
  return problems;
}

export async function exceptionUrlProblems(file: Exceptions) {
  const problems: string[] = [];
  const urls = [...new Set(file.entries.map((entry) => entry.upstream_to_ask!))];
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
