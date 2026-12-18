import { byText, readEntries } from "./common.mjs";

const BUILTINS = "lua/null-ls/builtins";

function indexByCommand(entries, into) {
  for (const { command, filetypes } of entries) {
    if (typeof command !== "string" || !Array.isArray(filetypes)) continue;
    into.set(command, [...new Set([...(into.get(command) ?? []), ...filetypes.filter((term) => typeof term === "string")])].sort(byText));
  }
}

export function readNonels(files) {
  const unreadable = [];
  const read = (directory) => {
    const found = readEntries(files, `${BUILTINS}/${directory}`, { onFile: (id, value) => ({ id, command: value.generator_opts?.command, filetypes: value.filetypes }) });
    unreadable.push(...found.unreadable);
    return found.entries;
  };
  const formatting = new Map();
  const diagnostics = new Map();
  indexByCommand(read("formatting"), formatting);
  indexByCommand(read("diagnostics"), diagnostics);
  return { formatter: formatting, linter: diagnostics, unreadable };
}

export function helixFormatterLanguages(helixLanguages) {
  const byCommand = new Map();
  for (const language of helixLanguages) {
    if (language.formatter) byCommand.set(language.formatter, [...new Set([...(byCommand.get(language.formatter) ?? []), language.id])].sort(byText));
  }
  return byCommand;
}
