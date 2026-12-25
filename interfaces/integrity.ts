//! Releases, attestations and digests as they cross between the upstream lookups and their callers.

export interface Release {
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  tag_name: string;
  assets?: { name: string; browser_download_url: string; digest?: string | null }[];
}

export type PluginRelease = Pick<Release, "tag_name" | "assets">;

export interface Candidate {
  version: string;
  at: string;
  yanked?: boolean;
}

export interface ReleaseAsset {
  name: string;
  browser_download_url?: string;
  digest?: string | null;
}

export interface FoundRelease {
  assets: ReleaseAsset[];
}

export interface Signed {
  dsseEnvelope: { payload: string };
}

export interface Attestation {
  bundle: Signed;
}

export interface Expected {
  repo: string;
  tag: string;
  commit: string;
}

export interface Signer {
  identity?: { subjectAlternativeName?: string };
}

export interface IntegrityIo {
  release: (repo: string, tag: string) => Promise<FoundRelease | null>;
  attestations: (repo: string, digest: string) => Promise<Attestation[]>;
  bytes: (url: string) => Promise<Buffer>;
  tagCommit: (repo: string, tag: string) => Promise<string>;
  verify: (bundle: Signed, expected: Expected) => Promise<Signer>;
}

export interface Attested {
  commit: string;
  signer: string;
}

export interface PublishedDigest {
  sha256: string;
  provenance: "github-digest" | "github-attestation" | "upstream-checksum";
  attested?: Attested;
}
