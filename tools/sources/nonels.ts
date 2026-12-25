import { isIndexable } from "../lua.ts";
import { byText, readEntries } from "./common.ts";
import type { LuaValue } from "../../interfaces/sources.ts";

const BUILTINS = "lua/null-ls/builtins";

function indexByCommand(entries: { command: LuaValue; filetypes: LuaValue }[], into: Map<string, string[]>) {
  for (const { command, filetypes } of entries) {
    if (typeof command !== "string" || !Array.isArray(filetypes)) continue;
    into.set(command, [...new Set([...(into.get(command) ?? []), ...filetypes.filter((term) => typeof term === "string")])].sort(byText));
  }
}

export function readNonels(files: Map<string, Buffer>) {
  const unreadable: string[] = [];
  const read = (directory: string) => {
    const found = readEntries(files, `${BUILTINS}/${directory}`, { onFile: (id, value) => ({ id, command: isIndexable(value.generator_opts) ? value.generator_opts.command : undefined, filetypes: value.filetypes }) });
    unreadable.push(...found.unreadable);
    return found.entries;
  };
  const formatting = new Map<string, string[]>();
  const diagnostics = new Map<string, string[]>();
  indexByCommand(read("formatting"), formatting);
  indexByCommand(read("diagnostics"), diagnostics);
  return { formatter: formatting, linter: diagnostics, unreadable };
}

export function helixFormatterLanguages(helixLanguages: { id: string; formatter?: string | undefined }[]) {
  const byCommand = new Map<string, string[]>();
  for (const language of helixLanguages) {
    if (language.formatter) byCommand.set(language.formatter, [...new Set([...(byCommand.get(language.formatter) ?? []), language.id])].sort(byText));
  }
  return byCommand;
}
