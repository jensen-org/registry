//! Reads the grammar catalog from the three upstream lists that name a repository and a revision per grammar: nvim-treesitter, Helix and tree-sitter-language-pack.

import { github, parseJson, shape } from "../lib.ts";
import type { Attested, Computed } from "../types/grammars.ts";
import { readHelixSource } from "../tools/sources/helix.ts";
import { rawText } from "../tools/sources/fetch.ts";
import { repoAddress, repoKey } from "./hosts.ts";

export const SOURCES_FILE = "grammars/sources.yaml";
const PARSERS_FILE = "lua/nvim-treesitter/parsers.lua";
const PACK_FILE = "sources/language_definitions.json";

export type CatalogSource = { url: string; revision: string; location?: string | undefined; generate?: boolean | undefined };
export type Catalog = Map<string, CatalogSource & { origins: string[] }>;
export type HelixGrammar = { name: string; git: string; rev: string; subpath?: string | undefined };
type PackGrammar = CatalogSource & { id: string };
export type Pin = { repo: string; sha: string };

const text = { type: "string" } as const;
const pin = { properties: { repo: text, sha: text }, additionalProperties: true } as const;

export const sourcesShape = shape({
  optionalProperties: { schema_version: { type: "uint32" } },
  properties: {
    upstream: pin,
    language_pack: pin,
    grammars: {
      elements: {
        properties: {
          id: text,
          version: text,
          upstream_wasm: {
            properties: { tag: text, url: text, sha256: text, provenance: { enum: ["github-digest", "github-attestation", "upstream-checksum", "jensen-computed"] } },
            optionalProperties: {
              abi: { type: "uint32" },
              attested: { properties: { commit: text, signer: text }, additionalProperties: true },
              computed: { properties: { algorithm: { enum: ["sha256"] }, revision: text, date: text }, additionalProperties: true },
            },
            additionalProperties: true,
          },
        },
        optionalProperties: { repo: text, revision: text, location: text, inherit_queries: { elements: text } },
        additionalProperties: true,
      },
    },
  },
  additionalProperties: true,
});
export type UpstreamWasm = { tag: string; url: string; sha256: string; provenance: "github-digest" | "github-attestation" | "upstream-checksum" | "jensen-computed"; abi?: number; attested?: Attested; computed?: Computed };
export type SourceGrammar = { id: string; version: string; repo?: string; revision?: string; location?: string; inherit_queries?: string[]; upstream_wasm: UpstreamWasm };
export type Sources = { schema_version?: number; upstream: Pin; language_pack: Pin; grammars: SourceGrammar[] };

const packShape = shape({
  values: { optionalProperties: { local: text, repo: text, rev: text, directory: text, generate: { type: "boolean" } }, additionalProperties: true },
});
const lineageShape = shape({
  properties: { full_name: text },
  optionalProperties: { fork: { type: "boolean" }, parent: { properties: { full_name: text }, additionalProperties: true } },
  additionalProperties: true,
});
export const treeSitterShape = shape({
  optionalProperties: { grammars: { elements: { properties: { name: text }, optionalProperties: { path: text, highlights: {}, "file-types": { elements: text, nullable: true } }, additionalProperties: true } } },
  additionalProperties: true,
});
export type TreeSitterConfig = ReturnType<typeof treeSitterShape>;
export type Repositories = { lineage: (repo: string) => Promise<string[]> };

export function parseParsers(lua: string) {
  const parsers = new Map<string, CatalogSource>();
  const parts = lua.split(/\n {2}([A-Za-z0-9_]+) = \{\n/).slice(1);
  for (let index = 0; index < parts.length; index += 2) {
    const block = parts[index + 1]!;
    const url = /url = '([^']+)'/.exec(block)?.[1];
    if (!url) continue;
    const revision = /revision = '([^']+)'/.exec(block)?.[1];
    if (!revision) throw new Error(`${PARSERS_FILE}: ${parts[index]} has a url and no revision`);
    parsers.set(parts[index]!, {
      url,
      revision,
      location: /location = '([^']+)'/.exec(block)?.[1],
      generate: /generate = true/.test(block),
    });
  }
  return parsers;
}

export function parsePack(text: string, pack: Pin) {
  return Object.entries(packShape(parseJson(text), PACK_FILE)).map(([id, definition]): PackGrammar => {
    const own = definition.local ? { url: `https://github.com/${pack.repo}`, revision: pack.sha, location: definition.local } : { url: definition.repo, revision: definition.rev, location: definition.directory };
    if (!own.url || !own.revision) throw new Error(`${PACK_FILE}: ${id} names neither a repository with a revision nor a local folder`);
    return { id, url: own.url, revision: own.revision, location: own.location, generate: definition.generate === true };
  });
}

export function catalogOf({ nvim, helix, pack = [] }: { nvim: Map<string, CatalogSource>; helix: HelixGrammar[]; pack?: PackGrammar[] }) {
  const byKey = new Map<string, CatalogSource & { id: string; origins: string[] }>();
  const ids = new Map<string, string>();
  const conflicts: string[] = [];
  const claim = (id: string, source: CatalogSource & { origins: string[] }) => {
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

export async function loadCatalog({ sources, filetypes }: { sources: Pick<Sources, "upstream" | "language_pack">; filetypes: { upstream: Pin } }) {
  const nvim = parseParsers(await rawText(sources.upstream.repo, sources.upstream.sha, PARSERS_FILE));
  const helix = (await readHelixSource(filetypes.upstream)).grammars;
  const pack = parsePack(await rawText(sources.language_pack.repo, sources.language_pack.sha, PACK_FILE), sources.language_pack);
  return catalogOf({ nvim, helix, pack });
}

export const defaultRepositories: Repositories = {
  async lineage(repo) {
    const found = lineageShape(await github(`/repos/${repo}`), repo);
    return found.fork ? [found.full_name, found.parent!.full_name] : [found.full_name];
  },
};

const lineages = new Map<string, Promise<string[]>>();

export async function repositoriesOf(url: string, io = defaultRepositories): Promise<string[]> {
  const { host, path } = repoAddress(url);
  if (host !== "github.com") return [];
  if (!lineages.has(path)) lineages.set(path, io.lineage(path));
  return lineages.get(path)!;
}

export function repoPath(url: string) {
  const { host, path } = repoAddress(url);
  if (host !== "github.com") throw new Error(`${url} is not a github.com repository, the only host with releases the registry reads`);
  return path;
}

export function assetFor<Asset extends { name: string }>(id: string, config: TreeSitterConfig, assets: Asset[]): { asset?: Asset; problem?: string } {
  const key = id.replaceAll("-", "_");
  if (!config.grammars!.some((grammar) => grammar.name.replaceAll("-", "_") === key)) return { problem: `tree-sitter.json lists no grammar named ${id}` };
  const name = `tree-sitter-${key}.wasm`;
  const asset = assets.find((candidate) => candidate.name === name);
  return asset ? { asset } : { problem: `the release has no asset named ${name}` };
}
