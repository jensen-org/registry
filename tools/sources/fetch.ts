import { buffer } from "node:stream/consumers";
import { gunzipSync, unzipSync } from "fflate";
import { extract } from "tar-stream";
import { releaseShape } from "../../integrity.ts";
import { getBytes, github, hashUrl, sha256, thrown } from "../../lib.ts";
import type { Files } from "../../interfaces/sources.ts";

const memoized = <Value>() => {
  const memo = new Map<string, Value>();
  return (key: string, make: () => Value): Value => {
    const held = memo.get(key);
    if (held !== undefined) return held;
    const made = make();
    memo.set(key, made);
    return made;
  };
};

const texts = memoized<Promise<string>>();
const trees = memoized<Promise<Files>>();
const masons = memoized<Promise<unknown>>();
const digests = memoized<Promise<Map<string, string>>>();
const sidecars = memoized<Promise<string | undefined>>();
const downloads = memoized<Promise<string>>();

export const rawText = (repo: string, sha: string, path: string) =>
  texts(`raw:${repo}@${sha}:${path}`, async () => (await getBytes(`https://raw.githubusercontent.com/${repo}/${sha}/${path}`)).toString("utf8"));

export async function untar(bytes: Uint8Array, keep: (name: string) => boolean = () => true) {
  const files: Files = new Map();
  const archive = extract();
  archive.end(Buffer.from(bytes));
  for await (const entry of archive) {
    const name = entry.header.name.split("/").slice(1).join("/");
    if (entry.header.type === "file" && keep(name)) files.set(name, await buffer(entry));
    else entry.resume();
  }
  return files;
}

export const repoFiles = (repo: string, sha: string) =>
  trees(`tar:${repo}@${sha}`, async () => untar(gunzipSync(await getBytes(`https://codeload.github.com/${repo}/tar.gz/${sha}`))));

export async function masonRegistry({ repo, tag, sha256: pinned }: { repo: string; tag: string; sha256: string }) {
  return masons(`mason:${repo}@${tag}`, async () => {
    const base = `https://github.com/${repo}/releases/download/${tag}`;
    const zip = await getBytes(`${base}/registry.json.zip`);
    if (sha256(zip) !== pinned) throw new Error(`mason registry ${tag} does not match its pinned sha256`);
    const published = (await getBytes(`${base}/checksums.txt`)).toString("utf8");
    const line = published.split("\n").find((entry) => entry.endsWith("  registry.json.zip"));
    if (!line || line.split(/\s+/)[0] !== pinned) throw new Error(`mason registry ${tag} does not match the checksum its release publishes`);
    const entries = unzipSync(new Uint8Array(zip));
    const registry: unknown = JSON.parse(Buffer.from(entries["registry.json"]!).toString("utf8"));
    return registry;
  });
}

export const releaseDigests = (repo: string, tag: string) =>
  digests(`release:${repo}@${tag}`, async () => {
    try {
      const release = releaseShape(await github(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`), `${repo} release ${tag}`);
      return new Map(
        release.assets
          .filter((asset) => asset.digest?.startsWith("sha256:"))
          .map((asset): [string, string] => [asset.name, asset.digest!.slice("sha256:".length)]),
      );
    } catch (error) {
      if (thrown(error).status === 404) return new Map<string, string>();
      throw error;
    }
  });

export const HASHICORP_RELEASES = "https://releases.hashicorp.com";

export const hashicorpDigests = (product: string, version: string) =>
  digests(`hashicorp:${product}@${version}`, async () => {
    const sums = await getBytes(`${HASHICORP_RELEASES}/${product}/${version}/${product}_${version}_SHA256SUMS`);
    return new Map(
      sums
        .toString("utf8")
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .filter(([digest, name]) => digest && name)
        .map(([digest, name]): [string, string] => [name!, digest!]),
    );
  });

const SIDECAR_DIGEST = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/gi;

export function sidecarDigestOf(url: string, text: string) {
  const found = [...new Set(text.match(SIDECAR_DIGEST)?.map((digest) => digest.toLowerCase()))];
  if (found.length !== 1) throw new Error(`${url}.sha256 holds ${found.length} sha256 digests, expected exactly one`);
  return found[0]!;
}

export const sidecarDigest = (url: string) =>
  sidecars(`sidecar:${url}`, async () => {
    try {
      return sidecarDigestOf(url, (await getBytes(`${url}.sha256`)).toString("utf8"));
    } catch (error) {
      if (thrown(error).status === 404) return undefined;
      throw error;
    }
  });

export const downloadDigest = (url: string) => downloads(`download:${url}`, () => hashUrl(url));
