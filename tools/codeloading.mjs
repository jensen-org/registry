//! Marks every tool config file that runs or loads code, from a declared list and the source language of the file, and checks the marks.

import { readYaml, schemaCheck } from "../lib.mjs";

export const CODE_LOADING_FILE = "tools/code_loading.yaml";
const KINDS = ["formatter", "linter"];
const BUILD_TOOLS = new Set(["mix", "cargo", "npm", "npx", "yarn", "pnpm", "gradle", "gradlew", "make", "rake", "bundle", "mvn", "dotnet"]);
const asItem = (item) => (typeof item === "string" ? { name: item } : item);
const plain = (item) => (Object.keys(item).length === 1 ? item.name : item);
const union = (a = [], b = []) => [...new Set([...a, ...b])];

export const loadCodeLoading = () => {
  const file = readYaml(CODE_LOADING_FILE);
  const problems = schemaCheck("tools/schema/code_loading.json")(file, CODE_LOADING_FILE);
  if (problems.length) throw new Error(problems.join("\n"));
  return file.rules;
};

export function markConfig(config, { rules, programming }) {
  return config.map((raw) => {
    const item = asItem(raw);
    const extension = item.name.includes(".") ? item.name.split(".").at(-1) : undefined;
    let marked = extension && programming.has(extension) ? { ...item, executes: true } : { ...item };
    for (const rule of rules.filter((candidate) => candidate.names.includes(item.name))) {
      if (rule.executes) marked.executes = true;
      if (rule.code_keys) marked.code_keys = union(marked.code_keys, rule.code_keys);
    }
    return plain(marked);
  });
}

export function markTables(tables, context) {
  const out = Object.fromEntries(Object.entries(tables).map(([name, list]) => [name, list.map((entry) => ({ ...entry }))]));
  for (const rule of context.rules) {
    for (const target of rule.attach ?? []) {
      const [kind, id] = target.split(":");
      const entry = out[kind]?.find((candidate) => candidate.id === id);
      if (!entry) throw new Error(`${CODE_LOADING_FILE}: ${rule.id} attaches to the ${kind} ${id}, which the catalog does not hold`);
      entry.config = [...(entry.config ?? []), ...rule.names.filter((name) => !(entry.config ?? []).some((held) => asItem(held).name === name))];
    }
  }
  for (const list of Object.values(out)) for (const entry of list) if (entry.config) entry.config = markConfig(entry.config, context);
  return out;
}

const commandOf = (entry) => {
  const [first, ...rest] = [entry.cmd ?? entry.command].flat().filter(Boolean).concat(entry.args ?? []).map(String);
  const program = first?.split("/").at(-1);
  return { program, args: rest };
};

export const runsBuildTool = (entry) => {
  const { program, args } = commandOf(entry);
  return BUILD_TOOLS.has(program) || (/^python[0-9.]*$/.test(program ?? "") && args.includes("-m"));
};

const stem = (name) => name.replace(/\.jsonc$/, ".json").replace(/\.yml$/, ".yaml");

export function codeLoadingProblems({ formatters, linters }, rules) {
  const problems = [];
  for (const [kind, list] of [["formatter", formatters], ["linter", linters]]) {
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

export const interpreterTrustProblems = (interpreters = []) =>
  interpreters.filter((entry) => entry.marker && entry.requires_trust !== true).map((entry) => `tools/servers.yaml: the interpreter ${entry.id} finds environments from a workspace marker and lacks requires_trust: true`);
