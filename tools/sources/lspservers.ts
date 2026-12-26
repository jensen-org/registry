import { isIndexable, readModule } from "../lua.ts";
import { resolveAll } from "../harmonize.ts";
import { byText } from "./common.ts";
import type { Resolve, TermSource as Source } from "../../interfaces/sources.ts";

export const MOST_LANGUAGES_OF_A_SPECIFIC_SERVER = 4;

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string");

type Options = {
  files: Map<string, Buffer>;
  packages: { id: string; lspconfig?: string | undefined; categories?: string[] | undefined }[];
  linked: { has: (id: string) => boolean };
  taken: { has: (id: string) => boolean };
  installable: { has: (id: string) => boolean };
  resolve: Resolve;
  evidence: Source[];
};

export function lspconfigServers({ files, packages, linked, taken, installable, resolve, evidence }: Options) {
  const servers: { id: string; package: string; cmd: string[]; filetypes: string[] }[] = [];
  const links = new Map<string, string[]>();
  const unreadable: string[] = [];
  const generic: string[] = [];
  const untied: string[] = [];
  const named: string[] = [];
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
    const cmd = isIndexable(value) ? value.cmd : undefined;
    const filetypes = isIndexable(value) ? value.filetypes : undefined;
    if (!strings(cmd) || !strings(filetypes)) {
      unreadable.push(`${pkg.id}: lsp/${pkg.lspconfig}.lua has no literal cmd and filetypes`);
      continue;
    }
    const ids = [...new Set([...resolveAll(filetypes, resolve, ...evidence).resolved.values()].flat())].sort(byText);
    if (!ids.length) {
      untied.push(`${pkg.id}: ${filetypes.join(", ")}`);
      continue;
    }
    if (ids.length > MOST_LANGUAGES_OF_A_SPECIFIC_SERVER) {
      generic.push(`${pkg.id}: ${ids.length} languages`);
      continue;
    }
    const gaps = ids.filter((id) => !installable.has(id));
    if (!gaps.length) continue;
    servers.push({ id: pkg.id, package: pkg.id, cmd, filetypes: gaps });
    for (const id of gaps) links.set(id, [...(links.get(id) ?? []), pkg.id]);
  }
  return { servers, links, unreadable, generic, untied, named };
}
