//! Adopts the wasm a grammar's upstream releases, classifies where its digest comes from and checks it again online.

import pMap from "p-map";
import { Language, Parser } from "web-tree-sitter";
import { PROVENANCE, defaultIo as integrityIo, publishedDigest, tagCommit } from "../integrity.mjs";
import { getBytes, github, sha256 } from "../lib.mjs";
import { assetFor, canonicalParser, defaultRepositories, repoPath } from "./discover.mjs";

export { PROVENANCE };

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
    const language = await Language.load(bytes);
    const { abiVersion } = language;
    language.delete?.();
    return abiVersion;
  },
  published: (found) => publishedDigest({ ...found, io: integrityIo }),
  tagCommit,
  today: () => new Date().toISOString().slice(0, 10),
};

export async function classify({ repo, tag, name, bytes, previous, io = defaultIo }) {
  const found = await io.published({ repo, tag, name, bytes });
  if (found) return { provenance: found.provenance, ...(found.attested ? { attested: found.attested } : {}) };
  const kept = previous?.provenance === "jensen-computed" && previous.sha256 === sha256(bytes) ? previous.computed : null;
  return { provenance: "jensen-computed", computed: kept ?? { algorithm: "sha256", revision: await io.tagCommit(repo, tag), date: io.today() } };
}

export function upstreamProblems(grammar) {
  const up = grammar.upstream_wasm;
  const label = `grammars/sources.yaml: ${grammar.id} upstream_wasm`;
  const problems = [];
  if (![`v${grammar.version}`, grammar.version].includes(up.tag)) problems.push(`${label} is tag ${up.tag}, which is not version ${grammar.version} of its crate, so its queries would not match`);
  if (!/^[0-9a-f]{64}$/.test(up.sha256 ?? "")) problems.push(`${label} has no sha256`);
  if (!PROVENANCE.includes(up.provenance)) problems.push(`${label} has no provenance`);
  if (up.provenance === "jensen-computed" && !up.computed) problems.push(`${label} is jensen-computed and records no computed block`);
  if (up.provenance === "github-attestation" && !up.attested) problems.push(`${label} is github-attestation and records no attested block`);
  if (!Number.isInteger(up.abi)) problems.push(`${label} records no tree-sitter abi`);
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
      let abi;
      try {
        abi = await io.load(bytes);
      } catch (error) {
        const reason = String(error.message ?? error).split("\n")[0];
        log(`  ${grammar.id}: ${asset.name} does not load in web-tree-sitter: ${reason}`);
        gaps.push(`${grammar.id}: ${asset.name} does not load in web-tree-sitter: ${reason}`);
        return grammar;
      }
      const klass = await classify({ repo, tag: release.tag, name: asset.name, bytes, io });
      return { ...grammar, upstream_wasm: { tag: release.tag, url: asset.url, sha256: sha256(bytes), abi, ...klass } };
    },
    { concurrency: 8 },
  );
  const adopted = grammars.filter((grammar, index) => grammar.upstream_wasm && !sources.grammars[index].upstream_wasm).map((grammar) => grammar.id);
  log(`${adopted.length} grammars now point at an upstream wasm`);
  return { sources: { ...sources, grammars }, adopted };
}

export async function reclassify({ grammar, io = defaultIo }) {
  const up = grammar.upstream_wasm;
  const repo = new URL(up.url).pathname.split("/").slice(1, 3).join("/");
  const bytes = await io.bytes(up.url);
  if (sha256(bytes) !== up.sha256) throw new Error(`${grammar.id}: ${up.url} no longer matches the sha256 recorded for it, so the release asset was replaced`);
  const klass = await classify({ repo, tag: up.tag, name: up.url.split("/").at(-1), bytes, previous: up, io });
  return { ...grammar, upstream_wasm: { tag: up.tag, url: up.url, sha256: up.sha256, abi: up.abi ?? (await io.load(bytes)), ...klass } };
}

export async function upstreamBytes(grammar, problems, io = defaultIo) {
  const up = grammar.upstream_wasm;
  const bytes = await io.bytes(up.url);
  if (sha256(bytes) !== up.sha256) problems.push(`grammars/sources.yaml: ${grammar.id} upstream wasm at ${up.url} does not match its sha256`);
  const repo = new URL(up.url).pathname.split("/").slice(1, 3).join("/");
  const label = `grammars/sources.yaml: ${grammar.id}`;
  const published = await io.published({ repo, tag: up.tag, name: up.url.split("/").at(-1), bytes });
  if (up.provenance === "jensen-computed") {
    if (published) problems.push(`${label} is jensen-computed but its upstream now publishes a digest (${published.provenance}), run npm run track`);
    if ((await io.tagCommit(repo, up.tag)) !== up.computed?.revision) problems.push(`${label} tag ${up.tag} no longer points at ${up.computed?.revision}, so the computed hash may belong to other bytes`);
  } else if (published?.provenance !== up.provenance) {
    problems.push(`${label} is ${up.provenance} but its upstream publishes ${published?.provenance ?? "no digest"}`);
  } else if (up.provenance === "github-attestation" && JSON.stringify(published.attested) !== JSON.stringify(up.attested)) {
    problems.push(`${label} attested block differs from the attestation GitHub serves`);
  }
  return bytes;
}
