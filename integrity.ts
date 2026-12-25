//! The one place that decides where the digest of a download comes from: a digest or attestation the upstream publishes, else a hash Jensen computes and tags as its own.

import { bundleFromJSON, bundleToJSON } from "@sigstore/bundle";
import { verify } from "sigstore";
import { getBytes, github, sha256, shape, thrown } from "./lib.ts";

export type ReleaseAsset = { name: string; browser_download_url?: string; digest?: string | null };
type FoundRelease = { assets: ReleaseAsset[] };
type Signed = { dsseEnvelope: { payload: string } };
type Attestation = { bundle: Signed };
type Expected = { repo: string; tag: string; commit: string };
type Signer = { identity?: { subjectAlternativeName?: string } };

export type IntegrityIo = {
  release: (repo: string, tag: string) => Promise<FoundRelease | null>;
  attestations: (repo: string, digest: string) => Promise<Attestation[]>;
  bytes: (url: string) => Promise<Buffer>;
  tagCommit: (repo: string, tag: string) => Promise<string>;
  verify: (bundle: Signed, expected: Expected) => Promise<Signer>;
};

export type Attested = { commit: string; signer: string };
export type Published = { sha256: string; provenance: (typeof UPSTREAM_PROVENANCE)[number]; attested?: Attested };

export const releaseShape = shape({
  properties: {
    assets: { elements: { properties: { name: { type: "string" }, browser_download_url: { type: "string" } }, optionalProperties: { digest: { type: "string", nullable: true } }, additionalProperties: true } },
  },
  additionalProperties: true,
});
const attestationsShape = shape({
  optionalProperties: {
    attestations: {
      elements: {
        properties: { bundle: { properties: { dsseEnvelope: { properties: { payload: { type: "string" } }, additionalProperties: true } }, additionalProperties: true } },
        additionalProperties: true,
      },
    },
  },
  additionalProperties: true,
});
const statementShape = shape({
  properties: { subject: { elements: { properties: { digest: { optionalProperties: { sha256: { type: "string" } }, additionalProperties: true } }, additionalProperties: true } } },
  additionalProperties: true,
});
const commitShape = shape({ properties: { sha: { type: "string" } }, additionalProperties: true });

export const UPSTREAM_PROVENANCE = ["github-digest", "github-attestation", "upstream-checksum"] as const;
export const JENSEN_PROVENANCE = ["jensen-computed", "jensen-built"] as const;
export const PROVENANCE = [...UPSTREAM_PROVENANCE, ...JENSEN_PROVENANCE];

export const GITHUB_ISSUER = "https://token.actions.githubusercontent.com";
export const SHARED_RELEASE_WORKFLOW = /^https:\/\/github\.com\/tree-sitter\/workflows\/\.github\/workflows\/release\.yml@refs\/heads\/main$/;
const FULCIO = { sourceRepository: "1.3.6.1.4.1.57264.1.12", sourceDigest: "1.3.6.1.4.1.57264.1.13", sourceRef: "1.3.6.1.4.1.57264.1.14" };
const CHECKSUM_FILE = /(^|[._-])(sha256sums?|checksums?)(\.txt)?$/i;
const SHA256_HEX = /^[0-9a-f]{64}$/;

export function checksumLines(text: string) {
  const digests = new Map<string, string>();
  for (const line of text.split("\n")) {
    const [first, second] = line.trim().split(/\s+/);
    if (first !== undefined && SHA256_HEX.test(first) && second) digests.set(second.replace(/^\*/, ""), first);
    else if (first !== undefined && second !== undefined && SHA256_HEX.test(second)) digests.set(first, second);
  }
  return digests;
}

export const defaultIo: IntegrityIo = {
  async release(repo, tag) {
    try {
      return releaseShape(await github(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`), `${repo} release ${tag}`);
    } catch (error) {
      if (thrown(error).status === 404) return null;
      throw error;
    }
  },
  async attestations(repo, digest) {
    try {
      const found = attestationsShape(await github(`/repos/${repo}/attestations/sha256:${digest}`), `${repo} attestations of ${digest}`).attestations ?? [];
      return found;
    } catch (error) {
      if (thrown(error).status === 404) return [];
      throw error;
    }
  },
  bytes: getBytes,
  tagCommit,
  verify: (bundle, { repo, tag, commit }) =>
    verify(bundleToJSON(bundleFromJSON(bundle)), {
      certificateIssuer: GITHUB_ISSUER,
      certificateOIDs: { [FULCIO.sourceRepository]: `https://github.com/${repo}`, [FULCIO.sourceRef]: `refs/tags/${tag}`, [FULCIO.sourceDigest]: commit },
    }),
};

export const trustedSigner = (repo: string, san: string) => san.startsWith(`https://github.com/${repo}/.github/workflows/`) || SHARED_RELEASE_WORKFLOW.test(san);

export async function attestationOf({ repo, tag, digest, io = defaultIo }: { repo: string; tag: string; digest: string; io?: IntegrityIo }): Promise<Attested | null> {
  const commit = await io.tagCommit(repo, tag);
  for (const { bundle } of await io.attestations(repo, digest)) {
    const statement = statementShape(JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, "base64").toString("utf8")), `${repo} ${tag} attestation`);
    if (!statement.subject.some((subject) => subject.digest.sha256 === digest)) continue;
    const signer = await io.verify(bundle, { repo, tag, commit });
    const san = signer.identity?.subjectAlternativeName;
    if (!san || !trustedSigner(repo, san)) throw new Error(`${repo} ${tag}: the attestation of ${digest} is signed by ${san}, which is neither a workflow of ${repo} nor the shared tree-sitter release workflow`);
    return { commit, signer: san };
  }
  return null;
}

async function checksumFileDigest({ release, name, io }: { release: FoundRelease; name: string; io: IntegrityIo }) {
  const candidates = release.assets.filter((asset) => asset.name !== name && (CHECKSUM_FILE.test(asset.name) || asset.name === `${name}.sha256` || asset.name === `${name}.sha256sum`));
  for (const asset of candidates) {
    const listed = checksumLines((await io.bytes(asset.browser_download_url!)).toString("utf8"));
    const digest = listed.get(name) ?? (asset.name.startsWith(name) ? [...listed.values()][0] : undefined);
    if (digest) return digest;
  }
  return null;
}

export async function publishedDigest({ repo, tag, name, bytes, io = defaultIo }: { repo: string; tag: string; name: string; bytes: Uint8Array; io?: IntegrityIo }): Promise<Published | null> {
  const release = await io.release(repo, tag);
  if (!release) throw new Error(`${repo} has no release ${tag}, so ${name} has no source of digests`);
  const digest = sha256(bytes);
  const asset = release.assets.find((candidate) => candidate.name === name);
  if (!asset) throw new Error(`${repo} ${tag} has no asset ${name}`);
  if (asset.digest) {
    if (asset.digest !== `sha256:${digest}`) throw new Error(`${name} of ${repo} ${tag} does not match the ${asset.digest} GitHub publishes for it`);
    return { sha256: digest, provenance: "github-digest" };
  }
  const attested = await attestationOf({ repo, tag, digest, io });
  if (attested) return { sha256: digest, provenance: "github-attestation", attested };
  const listed = await checksumFileDigest({ release, name, io });
  if (listed !== null) {
    if (listed !== digest) throw new Error(`${name} of ${repo} ${tag} does not match the ${listed} its checksum file publishes`);
    return { sha256: digest, provenance: "upstream-checksum" };
  }
  return null;
}

export async function tagCommit(repo: string, tag: string) {
  const ref = commitShape(await github(`/repos/${repo}/commits/${encodeURIComponent(tag)}`), `${repo} commit ${tag}`);
  return ref.sha;
}
