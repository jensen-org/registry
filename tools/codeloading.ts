//! Marks every tool config file that runs or loads code, from a declared list and the source language of the file, and checks the marks.

import { conforming, readYaml, shape } from "../lib.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaCodeLoadingJson as CodeLoadingFile } from "../types/code_loading.ts";

export const CODE_LOADING_FILE = "tools/code_loading.yaml";
const BUILD_TOOLS = new Set(["mix", "cargo", "npm", "npx", "yarn", "pnpm", "gradle", "gradlew", "make", "rake", "bundle", "mvn", "dotnet"]);
export type Rule = Pick<CodeLoadingFile["rules"][number], "id" | "names" | "executes" | "code_keys" | "attach">;
type Item = { name: string; executes?: boolean; code_keys?: string[] };
export type ConfigEntry = string | Item;
type Context = { rules: Rule[]; programming: Set<string> };
type Tool = { id: string; cmd?: string | string[] | undefined; command?: string | undefined; args?: unknown[] | undefined; config?: unknown[] | undefined };

const itemShape = shape({ properties: { name: { type: "string" } }, optionalProperties: { executes: { type: "boolean" }, code_keys: { elements: { type: "string" } } }, additionalProperties: true });
const asItem = (item: unknown): Item => (typeof item === "string" ? { name: item } : itemShape(item, "a config entry"));
const plain = (item: Item): ConfigEntry => (Object.keys(item).length === 1 ? item.name : item);
const union = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];

export const loadCodeLoading = () => {
  return conforming("tools/schema/code_loading.json", readYaml(CODE_LOADING_FILE), CODE_LOADING_FILE).rules;
};

export function markConfig(config: unknown[], { rules, programming }: Context) {
  return config.map((raw) => {
    const item = asItem(raw);
    const extension = item.name.includes(".") ? item.name.split(".").at(-1) : undefined;
    const marked = extension && programming.has(extension) ? { ...item, executes: true } : { ...item };
    for (const rule of rules.filter((candidate) => candidate.names.includes(item.name))) {
      if (rule.executes) marked.executes = true;
      if (rule.code_keys) marked.code_keys = union(marked.code_keys, rule.code_keys);
    }
    return plain(marked);
  });
}

function copied<Tables extends Record<string, object[]>>(tables: Tables): Tables;
function copied(tables: Record<string, object[]>): Record<string, object[]> {
  return Object.fromEntries(Object.entries(tables).map(([name, list]): [string, object[]] => [name, list.map((entry) => ({ ...entry }))]));
}

export function markTables<Tables extends Record<string, Tool[]>>(tables: Tables, context: Context): Tables {
  const out = copied(tables);
  for (const rule of context.rules) {
    for (const target of rule.attach ?? []) {
      const [kind = "", id] = target.split(":");
      const entry: Tool | undefined = out[kind]?.find((candidate) => candidate.id === id);
      if (!entry) throw new Error(`${CODE_LOADING_FILE}: ${rule.id} attaches to the ${kind} ${id}, which the catalog does not hold`);
      entry.config = [...(entry.config ?? []), ...rule.names.filter((name) => !(entry.config ?? []).some((held) => asItem(held).name === name))];
    }
  }
  for (const list of Object.values(out)) for (const entry of list) if (entry.config) entry.config = markConfig(entry.config, context);
  return out;
}

const commandOf = (entry: Omit<Tool, "id">) => {
  const [first, ...rest] = [entry.cmd ?? entry.command].flat().filter(Boolean).map(String).concat((entry.args ?? []).map(String));
  const program = first?.split("/").at(-1);
  return { program, args: rest };
};

export const runsBuildTool = (entry: Omit<Tool, "id">) => {
  const { program, args } = commandOf(entry);
  return BUILD_TOOLS.has(program ?? "") || (/^python[0-9.]*$/.test(program ?? "") && args.includes("-m"));
};

const stem = (name: string) => name.replace(/\.jsonc$/, ".json").replace(/\.yml$/, ".yaml");

export function codeLoadingProblems({ formatters, linters }: { formatters: Tool[]; linters: Tool[] }, rules: Rule[]) {
  const problems: string[] = [];
  for (const [kind, list] of [["formatter", formatters], ["linter", linters]] as const) {
    for (const entry of list) {
      const items = (entry.config ?? []).map(asItem);
      const label = `tools/${kind}s.yaml: ${entry.id}`;
      if (runsBuildTool(entry) && !items.some((item) => item.executes)) problems.push(`${label} runs a project build tool and no config file carries executes: true`);
      for (const item of items) {
        for (const rule of rules.filter((candidate) => candidate.names.includes(item.name))) {
          if (rule.executes && !item.executes) problems.push(`${label} config ${item.name} runs code (${rule.id}) and lacks executes: true`);
          for (const key of rule.code_keys ?? []) if (!item.code_keys?.includes(key)) problems.push(`${label} config ${item.name} loads code through ${key} (${rule.id}) and lacks it in code_keys`);
        }
        const twin = items.find((other) => other !== item && stem(other.name) === stem(item.name));
        if (twin && JSON.stringify([item.executes, [...(item.code_keys ?? [])].sort()]) !== JSON.stringify([twin.executes, [...(twin.code_keys ?? [])].sort()])) problems.push(`${label} config ${item.name} and ${twin.name} are one format and must carry the same code markers`);
      }
    }
  }
  return problems;
}

export const interpreterTrustProblems = (interpreters: { id: string; marker?: unknown; requires_trust?: unknown }[] = []) =>
  interpreters.filter((entry) => entry.marker && entry.requires_trust !== true).map((entry) => `tools/servers.yaml: the interpreter ${entry.id} finds environments from a workspace marker and lacks requires_trust: true`);
