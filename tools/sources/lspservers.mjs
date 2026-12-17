import { readModule } from "../lua.mjs";
import { resolveAll } from "../harmonize.mjs";
import { byText } from "./common.mjs";

export const MOST_LANGUAGES_OF_A_SPECIFIC_SERVER = 4;

const strings = (value) => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string");

export function lspconfigServers({ files, packages, linked, taken, installable, resolve, evidence }) {
  const servers = [];
  const links = new Map();
  const unreadable = [];
  const generic = [];
  const untied = [];
  const named = [];
  const candidates = packages.filter((pkg) => pkg.lspconfig && pkg.categories?.includes("LSP") && !linked.has(pkg.id));
  for (const pkg of candidates) {
    if (taken.has(pkg.id)) {
      named.push(`${pkg.id}: a Helix server carries this id with another command`);
      continue;
    }
    const bytes = files.get(`lsp/${pkg.lspconfig}.lua`);
    if (!bytes) {
      unreadable.push(`${pkg.id}: nvim-lspconfig has no lsp/${pkg.lspconfig}.lua`);
      continue;
    }
    const { value } = readModule(bytes.toString("utf8"));
    if (!strings(value?.cmd) || !strings(value?.filetypes)) {
      unreadable.push(`${pkg.id}: lsp/${pkg.lspconfig}.lua has no literal cmd and filetypes`);
      continue;
    }
    const ids = [...new Set([...resolveAll(value.filetypes, resolve, ...evidence).resolved.values()].flat())].sort(byText);
    if (!ids.length) {
      untied.push(`${pkg.id}: ${value.filetypes.join(", ")}`);
      continue;
    }
    if (ids.length > MOST_LANGUAGES_OF_A_SPECIFIC_SERVER) {
      generic.push(`${pkg.id}: ${ids.length} languages`);
      continue;
    }
    const gaps = ids.filter((id) => !installable.has(id));
    if (!gaps.length) continue;
    servers.push({ id: pkg.id, package: pkg.id, cmd: value.cmd, filetypes: gaps });
    for (const id of gaps) links.set(id, [...(links.get(id) ?? []), pkg.id]);
  }
  return { servers, links, unreadable, generic, untied, named };
}
