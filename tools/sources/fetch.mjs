import { gunzipSync, unzipSync } from "fflate";
import { getBytes, github, hashUrl, sha256 } from "../../lib.mjs";

const memo = new Map();
const once = (key, make) => {
  if (!memo.has(key)) memo.set(key, make());
  return memo.get(key);
};

export const rawText = (repo, sha, path) =>
  once(`raw:${repo}@${sha}:${path}`, async () => (await getBytes(`https://raw.githubusercontent.com/${repo}/${sha}/${path}`)).toString("utf8"));

export function untar(bytes) {
  const files = new Map();
  let offset = 0;
  let longName = null;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => Buffer.from(header.subarray(start, start + length)).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(field(124, 12).trim(), 8);
    if (Number.isNaN(size)) throw new Error("a tar entry has no readable size");
    const type = field(156, 1);
    const prefix = field(345, 155);
    let name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    longName = null;
    const body = bytes.subarray(offset + 512, offset + 512 + size);
    if (type === "L") longName = Buffer.from(body).toString("utf8").replace(/\0.*$/s, "");
    else if (type === "0" || type === "") files.set(name.split("/").slice(1).join("/"), Buffer.from(body));
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

export const repoFiles = (repo, sha) =>
  once(`tar:${repo}@${sha}`, async () => untar(gunzipSync(await getBytes(`https://codeload.github.com/${repo}/tar.gz/${sha}`))));

export async function masonRegistry({ repo, tag, sha256: pinned }) {
  return once(`mason:${repo}@${tag}`, async () => {
    const base = `https://github.com/${repo}/releases/download/${tag}`;
    const zip = await getBytes(`${base}/registry.json.zip`);
    if (sha256(zip) !== pinned) throw new Error(`mason registry ${tag} does not match its pinned sha256`);
    const published = (await getBytes(`${base}/checksums.txt`)).toString("utf8");
    const line = published.split("\n").find((entry) => entry.endsWith("  registry.json.zip"));
    if (!line || line.split(/\s+/)[0] !== pinned) throw new Error(`mason registry ${tag} does not match the checksum its release publishes`);
    const entries = unzipSync(new Uint8Array(zip));
    return JSON.parse(Buffer.from(entries["registry.json"]).toString("utf8"));
  });
}

export const releaseDigests = (repo, tag) =>
  once(`release:${repo}@${tag}`, async () => {
    try {
      const release = await github(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
      return new Map(
        (release.assets ?? [])
          .filter((asset) => asset.digest?.startsWith("sha256:"))
          .map((asset) => [asset.name, asset.digest.slice("sha256:".length)]),
      );
    } catch (error) {
      if (error.status === 404) return new Map();
      throw error;
    }
  });

export const HASHICORP_RELEASES = "https://releases.hashicorp.com";

export const hashicorpDigests = (product, version) =>
  once(`hashicorp:${product}@${version}`, async () => {
    const sums = await getBytes(`${HASHICORP_RELEASES}/${product}/${version}/${product}_${version}_SHA256SUMS`);
    return new Map(
      sums
        .toString("utf8")
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .filter(([digest, name]) => digest && name)
        .map(([digest, name]) => [name, digest]),
    );
  });

const SIDECAR_DIGEST = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/gi;

export function sidecarDigestOf(url, text) {
  const found = [...new Set(text.match(SIDECAR_DIGEST)?.map((digest) => digest.toLowerCase()))];
  if (found.length !== 1) throw new Error(`${url}.sha256 holds ${found.length} sha256 digests, expected exactly one`);
  return found[0];
}

export const sidecarDigest = (url) =>
  once(`sidecar:${url}`, async () => {
    try {
      return sidecarDigestOf(url, (await getBytes(`${url}.sha256`)).toString("utf8"));
    } catch (error) {
      if (error.status === 404) return undefined;
      throw error;
    }
  });

export const downloadDigest = (url) => once(`download:${url}`, () => hashUrl(url));
