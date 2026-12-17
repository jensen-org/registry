import { gunzipSync } from "fflate";
import { parse as parseToml } from "smol-toml";
import { getBytes, getJson, github } from "../lib.mjs";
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

export const defaultRepositories = {
  async canonical(repo) {
    const found = await github(`/repos/${repo}`);
    return (found.fork ? found.parent : found).full_name;
  },
  async cargo(repo, revision, dir) {
    try {
      return (await getBytes(`https://raw.githubusercontent.com/${repo}/${revision}/${dir ? `${dir}/` : ""}Cargo.toml`)).toString("utf8");
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  },
};

const canonicalRepos = new Map();

export async function canonicalParser(parser, io = defaultRepositories) {
  const repo = repoPath(parser.url);
  if (!canonicalRepos.has(repo)) canonicalRepos.set(repo, io.canonical(repo));
  return { ...parser, url: `https://github.com/${await canonicalRepos.get(repo)}` };
}

export function repoPath(url) {
  const { hostname, pathname } = new URL(url);
  const parts = pathname.replace(/\.git$/, "").split("/").filter(Boolean);
  if (hostname !== "github.com" || parts.length !== 2) throw new Error(`${url} is not a github.com repository, the only host the registry resolves`);
  return parts.join("/");
}

export function assetFor(id, config, assets) {
  if (!config.grammars.some((grammar) => grammar.name.replaceAll("-", "_") === id)) return { problem: `tree-sitter.json lists no grammar named ${id}` };
  const name = `tree-sitter-${id}.wasm`;
  const asset = assets.find((candidate) => candidate.name === name);
  return asset ? { asset } : { problem: `the release has no asset named ${name}` };
}

export async function crateNameOf(parser, io = defaultRepositories) {
  const repo = repoPath(parser.url);
  for (let dir = parser.location ?? ""; ; dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "") {
    const text = await io.cargo(repo, parser.revision, dir);
    const name = text === null ? undefined : parseToml(text).package?.name;
    if (name) return name;
    if (dir === "") return null;
  }
}

export async function release(crate, parser) {
  let found;
  try {
    found = await getJson(`https://crates.io/api/v1/crates/${crate}`);
  } catch (error) {
    if (error.status === 404) return null;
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

export async function resolveCrates(wanted, { known, log, lookup = release, builds = buildsFromTheRoot, pauseMs = CRATES_PAUSE_MS, io = defaultRepositories }) {
  const added = [];
  const skipped = [];
  for (const [name, nvim] of wanted) {
    if (known.has(name)) continue;
    const parser = await canonicalParser(nvim, io);
    const crate = await crateNameOf(nvim, io);
    if (!crate) {
      skipped.push({ id: name, reason: `no Cargo.toml with a package name at ${nvim.location ?? "the root"} of ${nvim.url}` });
      continue;
    }
    await pause(pauseMs);
    const version = await lookup(crate, parser);
    if (!version) {
      skipped.push({ id: name, reason: `no crates.io release of ${crate} published from ${parser.url}` });
      continue;
    }
    const chosen = { crate, version };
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
