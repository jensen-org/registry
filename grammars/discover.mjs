import { basename } from "node:path";
import { gunzipSync } from "fflate";
import { getBytes, getJson } from "../lib.mjs";
import { crateLatest } from "../latest.mjs";
import { rawText, untar } from "../tools/sources/fetch.mjs";

export const SOURCES_FILE = "grammars/sources.yaml";
const PARSERS_FILE = "lua/nvim-treesitter/parsers.lua";
export const CRATES_PAUSE_MS = 1100;

export const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const repositoryKey = (url) => url.replace(/\.git$/, "").replace(/\/$/, "").toLowerCase();

export function parseParsers(lua) {
  const parsers = new Map();
  const parts = lua.split(/\n {2}([A-Za-z0-9_]+) = \{\n/).slice(1);
  for (let index = 0; index < parts.length; index += 2) {
    const url = /url = '([^']+)'/.exec(parts[index + 1])?.[1];
    if (!url) continue;
    const block = parts[index + 1];
    parsers.set(parts[index], {
      url,
      location: /location = '([^']+)'/.exec(block)?.[1],
      revision: /revision = '([^']+)'/.exec(block)?.[1],
      generate: /generate = true/.test(block),
    });
  }
  return parsers;
}

const detectable = (filetypes) => {
  const names = new Set();
  for (const filetype of filetypes.filetypes) {
    names.add(filetype.id);
    for (const related of filetype.related ?? []) names.add(related);
  }
  return names;
};

export function wantedParsers(parsers, filetypes) {
  const names = detectable(filetypes);
  return [...parsers].filter(([name]) => names.has(name));
}

const REPOSITORY_ALIASES = {
  haskell: "https://github.com/tree-sitter/tree-sitter-haskell",
  julia: "https://github.com/tree-sitter/tree-sitter-julia",
};

export const canonical = (name, parser) => (REPOSITORY_ALIASES[name] ? { ...parser, url: REPOSITORY_ALIASES[name] } : parser);

export function repoPath(url) {
  const { hostname, pathname } = new URL(url);
  const parts = pathname.replace(/\.git$/, "").split("/").filter(Boolean);
  if (hostname !== "github.com" || parts.length !== 2) throw new Error(`${url} is not a github.com repository, the only host the registry resolves`);
  return parts.join("/");
}

const stem = (name) => name.replace(/\.wasm$/, "").replace(/^tree-sitter-/, "").replace(/_/g, "-").toLowerCase();

export function assetFor(id, grammar, parser, assets) {
  const wasm = assets.filter((asset) => asset.name.endsWith(".wasm"));
  const wanted = [grammar.path ? basename(grammar.path) : repoPath(parser.url).split("/")[1], id].map(stem);
  return wasm.find((asset) => wanted.includes(stem(asset.name))) ?? (wasm.length === 1 && !grammar.path ? wasm[0] : undefined);
}

const CRATE_ALIASES = { markdown: ["tree-sitter-md"], markdown_inline: ["tree-sitter-md"] };

export function crateNames(name, parser) {
  const last = parser.url.replace(/\/$/, "").split("/").at(-1).replace(/\.git$/, "");
  return [...new Set([last, `tree-sitter-${name.replace(/_/g, "-")}`, ...(CRATE_ALIASES[name] ?? [])])];
}

export async function release(crate, parser) {
  let found;
  try {
    found = await getJson(`https://crates.io/api/v1/crates/${crate}`);
  } catch (error) {
    if (String(error).includes("answered 404")) return null;
    throw error;
  }
  const repository = found.crate.repository ?? "";
  if (repositoryKey(repository) !== repositoryKey(parser.url)) return null;
  return crateLatest(found);
}

async function buildsFromTheRoot(crate, version, location) {
  const archive = await getBytes(`https://static.crates.io/crates/${crate}/${crate}-${version}.crate`);
  return untar(gunzipSync(archive)).has(location ? `${location}/src/parser.c` : "src/parser.c");
}

export async function resolveCrates(wanted, { known, log, lookup = release, builds = buildsFromTheRoot, pauseMs = CRATES_PAUSE_MS }) {
  const added = [];
  const skipped = [];
  for (const [name, nvim] of wanted) {
    if (known.has(name)) continue;
    const parser = canonical(name, nvim);
    let chosen = null;
    for (const crate of crateNames(name, parser)) {
      await pause(pauseMs);
      const version = await lookup(crate, parser);
      if (version) {
        chosen = { crate, version };
        break;
      }
    }
    if (!chosen) {
      skipped.push({ id: name, reason: `no crates.io release published from ${parser.url}` });
      continue;
    }
    if (!(await builds(chosen.crate, chosen.version, parser.location))) {
      skipped.push({ id: name, reason: `${chosen.crate} ${chosen.version} has no grammar at ${parser.location ?? "its root"}` });
      continue;
    }
    added.push({ id: name, ...chosen, ...(parser.location ? { path: parser.location } : {}) });
  }
  log(`resolved ${added.length} grammars and left ${skipped.length} out`);
  return { added, skipped };
}

export async function loadParsers(sources) {
  return parseParsers(await rawText(sources.upstream.repo, sources.upstream.sha, PARSERS_FILE));
}
