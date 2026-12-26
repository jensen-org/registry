import { conformingAll, entryRows, listOf, parseJson } from "../lib.ts";
import type { Validation } from "../interfaces/validation.ts";

export function validateRuntimes({ index, problems, same }: Validation) {
  const fail = (message: string) => problems.push(message);
  const rows = entryRows("runtimes");
  const entries = conformingAll("runtimes/schema.json#runtimeEntry", rows, problems);
  const items = conformingAll("runtimes/schema.json#indexRuntime", listOf(index.runtimes ?? [], "index.yaml runtimes"), problems);
  if (!entries || !items) return;
  const programs = new Map<string | undefined, string>();
  for (const [at, entry] of entries.entries()) {
    const path = rows[at]!.label;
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
  for (const item of items) {
    const source = entries.find((entry) => entry.id === item.id);
    if (!source) {
      fail(`index.yaml: runtime ${item.id} has no entry file`);
      continue;
    }
    same(`index.yaml runtime ${item.id}`, item, source);
  }
  for (const entry of entries) {
    if (!items.some((item) => item.id === entry.id)) fail(`index.yaml: missing runtime ${entry.id}, run npm run track`);
  }
}
