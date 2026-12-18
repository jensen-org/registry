//! Reads the grammar catalog from the three upstream lists that name a repository and a revision per grammar: nvim-treesitter, Helix and tree-sitter-language-pack.

import { github } from "../lib.mjs";
import { readHelixSource } from "../tools/sources/helix.mjs";
import { rawText } from "../tools/sources/fetch.mjs";
import { repoAddress, repoKey } from "./hosts.mjs";

export const SOURCES_FILE = "grammars/sources.yaml";
const PARSERS_FILE = "lua/nvim-treesitter/parsers.lua";
const PACK_FILE = "sources/language_definitions.json";

export function parseParsers(lua) {
  const parsers = new Map();
  const parts = lua.split(/\n {2}([A-Za-z0-9_]+) = \{\n/).slice(1);
  for (let index = 0; index < parts.length; index += 2) {
    const block = parts[index + 1];
    const url = /url = '([^']+)'/.exec(block)?.[1];
    if (!url) continue;
    const revision = /revision = '([^']+)'/.exec(block)?.[1];
    if (!revision) throw new Error(`${PARSERS_FILE}: ${parts[index]} has a url and no revision`);
    parsers.set(parts[index], {
      url,
      revision,
      location: /location = '([^']+)'/.exec(block)?.[1],
      generate: /generate = true/.test(block),
    });
  }
  return parsers;
}

export function parsePack(text, pack) {
  return Object.entries(JSON.parse(text)).map(([id, definition]) => {
    const own = definition.local ? { url: `https://github.com/${pack.repo}`, revision: pack.sha, location: definition.local } : { url: definition.repo, revision: definition.rev, location: definition.directory };
    if (!own.url || !own.revision) throw new Error(`${PACK_FILE}: ${id} names neither a repository with a revision nor a local folder`);
    return { id, ...own, generate: definition.generate === true };
  });
}

export function catalogOf({ nvim, helix, pack = [] }) {
  const byKey = new Map();
  const ids = new Map();
  const conflicts = [];
  const claim = (id, source) => {
    const key = `${repoKey(source.url)}#${source.location ?? ""}`;
    const held = byKey.get(key);
    if (held) {
      held.origins.push(...source.origins);
      return;
    }
    if (ids.has(id)) {
      conflicts.push(`${id}: ${source.origins[0]} names ${source.url}${source.location ? ` at ${source.location}` : ""}, and ${ids.get(id)} already holds the id, so it is left out`);
      return;
    }
    ids.set(id, source.url);
    byKey.set(key, { id, ...source });
  };
  for (const [id, parser] of nvim) claim(id, { url: repoAddress(parser.url).url, revision: parser.revision, location: parser.location, generate: parser.generate, origins: ["nvim-treesitter"] });
  for (const grammar of helix) claim(grammar.name, { url: repoAddress(grammar.git).url, revision: grammar.rev, location: grammar.subpath, generate: false, origins: ["helix"] });
  for (const grammar of pack) claim(grammar.id, { url: repoAddress(grammar.url).url, revision: grammar.revision, location: grammar.location, generate: grammar.generate, origins: ["tree-sitter-language-pack"] });
  return { catalog: new Map([...byKey.values()].map(({ id, ...source }) => [id, source])), conflicts };
}

export async function loadCatalog({ sources, filetypes }) {
  const nvim = parseParsers(await rawText(sources.upstream.repo, sources.upstream.sha, PARSERS_FILE));
  const helix = (await readHelixSource(filetypes.upstream)).grammars;
  const pack = parsePack(await rawText(sources.language_pack.repo, sources.language_pack.sha, PACK_FILE), sources.language_pack);
  return catalogOf({ nvim, helix, pack });
}

export const defaultRepositories = {
  async lineage(repo) {
    const found = await github(`/repos/${repo}`);
    return found.fork ? [found.full_name, found.parent.full_name] : [found.full_name];
  },
};

const lineages = new Map();

export async function repositoriesOf(url, io = defaultRepositories) {
  const { host, path } = repoAddress(url);
  if (host !== "github.com") return [];
  if (!lineages.has(path)) lineages.set(path, io.lineage(path));
  return lineages.get(path);
}

export function repoPath(url) {
  const { host, path } = repoAddress(url);
  if (host !== "github.com") throw new Error(`${url} is not a github.com repository, the only host with releases the registry reads`);
  return path;
}

export function assetFor(id, config, assets) {
  const key = id.replaceAll("-", "_");
  if (!config.grammars.some((grammar) => grammar.name.replaceAll("-", "_") === key)) return { problem: `tree-sitter.json lists no grammar named ${id}` };
  const name = `tree-sitter-${key}.wasm`;
  const asset = assets.find((candidate) => candidate.name === name);
  return asset ? { asset } : { problem: `the release has no asset named ${name}` };
}
