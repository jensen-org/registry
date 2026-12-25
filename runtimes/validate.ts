import { loadEntries, parseJson, shape, type Validation } from "../lib.ts";

const text = { type: "string" } as const;
const strings = { elements: text } as const;
const open = { additionalProperties: true } as const;
const entryShape = shape({
  properties: { id: text, mcp: { properties: { via: text }, optionalProperties: { add: strings, config: text }, ...open } },
  optionalProperties: {
    program: text,
    aliases: strings,
    launch: { optionalProperties: { resume_args: strings, document: { optionalProperties: { document: text }, ...open } }, ...open },
  },
  ...open,
});
const itemsShape = shape({ elements: { properties: {}, additionalProperties: true } });

export function validateRuntimes({ check, index, problems, same }: Validation) {
  const fail = (message: string) => problems.push(message);
  const entries = loadEntries("runtimes").map(({ path, entry }) => ({ path, entry: entryShape(entry, path), raw: entry }));
  const programs = new Map<string | undefined, string>();
  for (const { path, entry, raw } of entries) {
    problems.push(...check("runtimes", "runtimeEntry")(raw, path));
    if (path !== `runtimes/${entry.id}.yaml`) fail(`${path}: the file name must be the id`);
    for (const name of [entry.program, ...(entry.aliases ?? [])]) {
      if (programs.has(name)) fail(`${path}: ${name} is already claimed by ${programs.get(name)}`);
      programs.set(name, entry.id);
    }
    const { mcp } = entry;
    if (mcp.via === "session" && (mcp.add?.length || mcp.config)) fail(`${path}: session MCP names no command or file`);
    if (mcp.via === "command" && !mcp.add?.includes("{bin}")) fail(`${path}: the MCP add command must name {bin}`);
    if (mcp.via === "file" && !mcp.config) fail(`${path}: file MCP must name its config`);
    const resume = entry.launch?.resume_args;
    if (resume?.length && !resume.some((arg) => arg.includes("{session}"))) fail(`${path}: resume_args must name {session}`);
    const document = entry.launch?.document?.document;
    if (document !== undefined) {
      try {
        parseJson(document);
      } catch {
        fail(`${path}: the launch document is not JSON`);
      }
    }
  }
  const items = itemsShape(index.runtimes ?? [], "index.yaml runtimes");
  for (const item of items) {
    problems.push(...check("runtimes", "indexRuntime")(item, `index.yaml runtimes/${String(item.id)}`));
    const source = entries.find(({ entry }) => entry.id === item.id)?.raw;
    if (!source) {
      fail(`index.yaml: runtime ${String(item.id)} has no entry file`);
      continue;
    }
    same(`index.yaml runtime ${String(item.id)}`, item, source);
  }
  for (const { entry } of entries) {
    if (!items.some((item) => item.id === entry.id)) fail(`index.yaml: missing runtime ${entry.id}, run npm run track`);
  }
}
