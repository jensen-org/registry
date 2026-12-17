import pMap from "p-map";
import { Language, Parser } from "web-tree-sitter";
import { getBytes, github, sha256 } from "../lib.mjs";
import { assetFor, canonicalParser, defaultRepositories, repoPath } from "./discover.mjs";

export const PROVENANCE = ["github-digest", "computed"];

export const defaultIo = {
  canonical: defaultRepositories.canonical,
  async releases(repo) {
    try {
      const found = await github(`/repos/${repo}/releases?per_page=30`);
      return found
        .filter((release) => !release.draft)
        .map((release) => ({
          tag: release.tag_name,
          assets: release.assets.map((asset) => ({ name: asset.name, url: asset.browser_download_url, digest: asset.digest ?? null })),
        }));
    } catch (error) {
      if (error.status === 404) return [];
      throw error;
    }
  },
  bytes: getBytes,
  async treeSitterConfig(repo, tag) {
    try {
      return JSON.parse((await getBytes(`https://raw.githubusercontent.com/${repo}/${tag}/tree-sitter.json`)).toString("utf8"));
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  },
  async load(bytes) {
    await Parser.init();
    (await Language.load(bytes)).delete?.();
  },
};

export function upstreamProblems(grammar) {
  const up = grammar.upstream_wasm;
  const label = `grammars/sources.yaml: ${grammar.id} upstream_wasm`;
  const problems = [];
  if (![`v${grammar.version}`, grammar.version].includes(up.tag)) problems.push(`${label} is tag ${up.tag}, which is not version ${grammar.version} of its crate, so its queries would not match`);
  if (!/^[0-9a-f]{64}$/.test(up.sha256 ?? "")) problems.push(`${label} has no sha256`);
  if (!PROVENANCE.includes(up.provenance)) problems.push(`${label} has no provenance`);
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//.test(up.url ?? "")) problems.push(`${label} url is not a GitHub release asset`);
  return problems;
}

export async function adoptUpstreamWasm({ sources, parsers, io = defaultIo, log = console.log, gaps = [] }) {
  const releases = new Map();
  const releasesOf = (repo) => {
    if (!releases.has(repo)) releases.set(repo, io.releases(repo));
    return releases.get(repo);
  };
  const grammars = await pMap(
    sources.grammars,
    async (grammar) => {
      const nvim = parsers.get(grammar.id);
      if (grammar.upstream_wasm || !nvim) return grammar;
      const parser = await canonicalParser(nvim, io);
      const repo = repoPath(parser.url);
      const release = (await releasesOf(repo)).find((candidate) => [`v${grammar.version}`, grammar.version].includes(candidate.tag));
      if (!release) {
        gaps.push(`${grammar.id}: ${repo} publishes no release tagged ${grammar.version}, so it has no upstream wasm`);
        return grammar;
      }
      const config = await io.treeSitterConfig(repo, release.tag);
      const { asset, problem } = config ? assetFor(grammar.id, config, release.assets) : { problem: "the release carries no tree-sitter.json" };
      if (!asset) {
        gaps.push(`${grammar.id}: ${repo} ${release.tag}: ${problem}, so it has no upstream wasm`);
        return grammar;
      }
      const bytes = await io.bytes(asset.url);
      const digest = sha256(bytes);
      if (asset.digest && asset.digest !== `sha256:${digest}`) throw new Error(`${asset.url} does not match the sha256 GitHub publishes for it`);
      try {
        await io.load(bytes);
      } catch (error) {
        const reason = String(error.message ?? error).split("\n")[0];
        log(`  ${grammar.id}: ${asset.name} does not load in web-tree-sitter: ${reason}`);
        gaps.push(`${grammar.id}: ${asset.name} does not load in web-tree-sitter: ${reason}`);
        return grammar;
      }
      return { ...grammar, upstream_wasm: { tag: release.tag, url: asset.url, sha256: digest, provenance: asset.digest ? "github-digest" : "computed" } };
    },
    { concurrency: 8 },
  );
  const adopted = grammars.filter((grammar, index) => grammar.upstream_wasm && !sources.grammars[index].upstream_wasm).map((grammar) => grammar.id);
  log(`${adopted.length} grammars now point at an upstream wasm`);
  return { sources: { ...sources, grammars }, adopted };
}

export async function upstreamBytes(grammar, problems, io = defaultIo) {
  const up = grammar.upstream_wasm;
  const bytes = await io.bytes(up.url);
  if (sha256(bytes) !== up.sha256) problems.push(`grammars/sources.yaml: ${grammar.id} upstream wasm at ${up.url} does not match its sha256`);
  if (up.provenance === "github-digest") {
    const repo = new URL(up.url).pathname.split("/").slice(1, 3).join("/");
    const release = await github(`/repos/${repo}/releases/tags/${encodeURIComponent(up.tag)}`);
    const published = release.assets.find((asset) => asset.browser_download_url === up.url)?.digest;
    if (published !== `sha256:${up.sha256}`) problems.push(`grammars/sources.yaml: ${grammar.id} sha256 is not the digest GitHub publishes (${published ?? "none"})`);
  }
  return bytes;
}
