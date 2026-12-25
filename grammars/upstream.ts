//! Adopts the wasm a grammar's upstream releases, classifies where its digest comes from and checks it again online.

import { Language, Parser } from "web-tree-sitter";
import { PROVENANCE, defaultIo as integrityIo, publishedDigest, tagCommit, type Attested, type Published } from "../integrity.ts";
import { getBytes, github, parseJson, sha256, thrown } from "../lib.ts";
import type { Computed } from "../types/grammars.ts";
import { releaseShape, settled } from "../latest.ts";
import { assetFor, treeSitterShape, type TreeSitterConfig, type UpstreamWasm } from "./discover.ts";

export { PROVENANCE };

export type GrammarRelease = { tag: string; prerelease: boolean; publishedAt: string; assets: { name: string; url: string; digest?: string | null }[] };
type Found = { repo: string; tag: string; name: string; bytes: Buffer };
export type UpstreamIo = {
  releases: (repo: string) => Promise<GrammarRelease[]>;
  bytes: (url: string) => Promise<Buffer>;
  treeSitterConfig: (repo: string, tag: string) => Promise<TreeSitterConfig | null>;
  load: (bytes: Uint8Array) => Promise<number>;
  published: (found: Found) => Promise<{ provenance: Published["provenance"]; attested?: Attested | undefined } | null>;
  tagCommit: (repo: string, tag: string) => Promise<string>;
  today: () => string;
};
type Wasm = UpstreamWasm;
type Klass = { provenance: UpstreamWasm["provenance"]; attested?: Attested; computed?: Computed };

export const defaultIo: UpstreamIo = {
  async releases(repo) {
    try {
      const found = releaseShape(await github(`/repos/${repo}/releases?per_page=30`), `${repo} releases`);
      return found
        .filter((release) => !release.draft)
        .map((release) => ({
          tag: release.tag_name,
          prerelease: release.prerelease,
          publishedAt: release.published_at ?? "",
          assets: release.assets!.map((asset) => ({ name: asset.name, url: asset.browser_download_url, digest: asset.digest ?? null })),
        }));
    } catch (error) {
      if (thrown(error).status === 404) return [];
      throw error;
    }
  },
  bytes: getBytes,
  async treeSitterConfig(repo, tag) {
    try {
      return treeSitterShape(parseJson((await getBytes(`https://raw.githubusercontent.com/${repo}/${tag}/tree-sitter.json`)).toString("utf8")), `${repo} ${tag} tree-sitter.json`);
    } catch (error) {
      if (thrown(error).status === 404) return null;
      throw error;
    }
  },
  async load(bytes) {
    await Parser.init();
    const language = await Language.load(bytes);
    const { abiVersion } = language;
    return abiVersion;
  },
  published: (found) => publishedDigest({ ...found, io: integrityIo }),
  tagCommit,
  today: () => new Date().toISOString().slice(0, 10),
};

export async function classify({ repo, tag, name, bytes, previous, io = defaultIo }: Found & { previous?: Partial<Wasm>; io?: UpstreamIo }): Promise<Klass> {
  const found = await io.published({ repo, tag, name, bytes });
  if (found) return { provenance: found.provenance, ...(found.attested ? { attested: found.attested } : {}) };
  const kept = previous?.provenance === "jensen-computed" && previous.sha256 === sha256(bytes) ? previous.computed : null;
  return { provenance: "jensen-computed", computed: kept ?? { algorithm: "sha256", revision: await io.tagCommit(repo, tag), date: io.today() } };
}

type Pinned = { id: string; version: string; upstream_wasm: Partial<Wasm> & { tag: string; url: string } };

export function upstreamProblems(grammar: Pinned) {
  const up = grammar.upstream_wasm;
  const label = `grammars/sources.yaml: ${grammar.id} upstream_wasm`;
  const problems: string[] = [];
  if (versionOf(up.tag) !== grammar.version) problems.push(`${label} is tag ${up.tag}, which is not version ${grammar.version}, so its queries would not match`);
  if (!/^[0-9a-f]{64}$/.test(up.sha256 ?? "")) problems.push(`${label} has no sha256`);
  if (!PROVENANCE.some((known) => known === up.provenance)) problems.push(`${label} has no provenance`);
  if (up.provenance === "jensen-computed" && !up.computed) problems.push(`${label} is jensen-computed and records no computed block`);
  if (up.provenance === "github-attestation" && !up.attested) problems.push(`${label} is github-attestation and records no attested block`);
  if (!Number.isInteger(up.abi)) problems.push(`${label} records no tree-sitter abi`);
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//.test(up.url ?? "")) problems.push(`${label} url is not a GitHub release asset`);
  return problems;
}

export const versionOf = (tag: string) => {
  const bare = tag.replace(/^v(?=\d)/, "");
  if (!/^[A-Za-z0-9._+-]+$/.test(bare)) throw new Error(`the release tag ${tag} is not a valid grammar version`);
  return bare;
};

export async function newestWasm({ id, repo, releases, io = defaultIo, gaps = [] }: { id: string; repo: string; releases: GrammarRelease[]; io?: UpstreamIo; gaps?: string[] }) {
  for (const release of releases.filter((candidate) => !candidate.prerelease && settled(candidate.publishedAt) && candidate.assets.some((asset) => asset.name.endsWith(".wasm")))) {
    const config = await io.treeSitterConfig(repo, release.tag);
    const { asset } = config ? assetFor(id, config, release.assets) : { asset: undefined };
    if (!asset) continue;
    const bytes = await io.bytes(asset.url);
    let abi: number;
    try {
      abi = await io.load(bytes);
    } catch (error) {
      const reason = String(thrown(error).message ?? error).split("\n")[0];
      gaps.push(`${id}: ${asset.name} of ${repo} ${release.tag} does not load in web-tree-sitter: ${reason}`);
      continue;
    }
    const klass = await classify({ repo, tag: release.tag, name: asset.name, bytes, io });
    return { tag: release.tag, url: asset.url, sha256: sha256(bytes), abi, ...klass };
  }
  return null;
}

type Reclassified = { id: string; upstream_wasm: Partial<Wasm> & { tag: string; url: string; sha256: string } };

export async function reclassify<Grammar extends Reclassified>({ grammar, io = defaultIo }: { grammar: Grammar; io?: UpstreamIo }) {
  const up = grammar.upstream_wasm;
  const repo = new URL(up.url).pathname.split("/").slice(1, 3).join("/");
  const bytes = await io.bytes(up.url);
  if (sha256(bytes) !== up.sha256) throw new Error(`${grammar.id}: ${up.url} no longer matches the sha256 recorded for it, so the release asset was replaced`);
  const klass = await classify({ repo, tag: up.tag, name: up.url.split("/").at(-1)!, bytes, previous: up, io });
  return { ...grammar, upstream_wasm: { tag: up.tag, url: up.url, sha256: up.sha256, abi: up.abi ?? (await io.load(bytes)), ...klass } };
}

export async function upstreamBytes(grammar: Reclassified, problems: string[], io = defaultIo) {
  const up = grammar.upstream_wasm;
  const bytes = await io.bytes(up.url);
  if (sha256(bytes) !== up.sha256) problems.push(`grammars/sources.yaml: ${grammar.id} upstream wasm at ${up.url} does not match its sha256`);
  const repo = new URL(up.url).pathname.split("/").slice(1, 3).join("/");
  const label = `grammars/sources.yaml: ${grammar.id}`;
  const published = await io.published({ repo, tag: up.tag, name: up.url.split("/").at(-1)!, bytes });
  if (up.provenance === "jensen-computed") {
    if (published) problems.push(`${label} is jensen-computed but its upstream now publishes a digest (${published.provenance}), run npm run track`);
    if ((await io.tagCommit(repo, up.tag)) !== up.computed?.revision) problems.push(`${label} tag ${up.tag} no longer points at ${up.computed?.revision}, so the computed hash may belong to other bytes`);
  } else if (published?.provenance !== up.provenance) {
    problems.push(`${label} is ${up.provenance} but its upstream publishes ${published?.provenance ?? "no digest"}`);
  } else if (up.provenance === "github-attestation" && JSON.stringify(published!.attested) !== JSON.stringify(up.attested)) {
    problems.push(`${label} attested block differs from the attestation GitHub serves`);
  }
  return bytes;
}
