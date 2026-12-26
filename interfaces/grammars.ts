//! Grammar sources, the grammar lock, and the query and wasm work done on them.

import type { Computed, Query } from "../types/grammars.ts";
import type { Attested, PublishedDigest } from "./integrity.ts";

export interface CatalogSource {
  url: string;
  revision: string;
  location?: string | undefined;
  generate?: boolean | undefined;
}

export type Catalog = Map<string, CatalogSource & { origins: string[] }>;

export interface HelixGrammar {
  name: string;
  git: string;
  rev: string;
  subpath?: string | undefined;
}

export interface Pin {
  repo: string;
  sha: string;
}

export interface UpstreamWasm {
  tag: string;
  url: string;
  sha256: string;
  provenance: "github-digest" | "github-attestation" | "upstream-checksum" | "jensen-computed";
  abi?: number;
  attested?: Attested;
  computed?: Computed;
}

export interface SourceGrammar {
  id: string;
  version: string;
  repo?: string;
  revision?: string;
  location?: string;
  inherit_queries?: string[];
  upstream_wasm: UpstreamWasm;
}

export interface Sources {
  schema_version?: number;
  upstream: Pin;
  language_pack: Pin;
  grammars: SourceGrammar[];
}

export interface Repositories {
  lineage: (repo: string) => Promise<string[]>;
}

export interface TreeSitterConfig {
  grammars?: { name: string; path?: string; highlights?: unknown; "file-types"?: string[] | null }[];
}

export interface NodeReferences {
  types: { type: string; named: boolean }[];
  required?: boolean;
}

export interface NodeType {
  type: string;
  named: boolean;
  fields?: Record<string, NodeReferences>;
  children?: NodeReferences;
  subtypes?: { type: string; named: boolean }[];
}

export interface Buildable {
  id: string;
  source: { repo: string; revision: string; location?: string | undefined; generate?: boolean | undefined };
}

export interface GrammarLock {
  installable: { id: string; url: string }[];
  pinned: Buildable[];
  sources: Sources;
}

export interface QueriesIo {
  raw: (repo: string, revision: string, path: string) => Promise<Buffer | null>;
}

export interface PinsIo extends QueriesIo {
  commit: (repo: string, ref: string) => Promise<string>;
}

export interface Versioned {
  id: string;
  version: string;
}

export interface QuerySource {
  repo: string;
  revision: string;
  location?: string | undefined;
}

export type RenderQuery = Omit<Query, "name"> & { name: string };

export interface RenderEntry {
  id: string;
  url?: string;
  sha256?: string;
  queries?: RenderQuery[];
  source?: QuerySource;
  built?: QuerySource;
}

export interface Target {
  entry: RenderEntry;
  source: QuerySource;
}

export interface GrammarRelease {
  tag: string;
  prerelease: boolean;
  publishedAt: string;
  assets: { name: string; url: string; digest?: string | null }[];
}

export interface FoundWasm {
  repo: string;
  tag: string;
  name: string;
  bytes: Buffer;
}

export interface UpstreamIo {
  releases: (repo: string) => Promise<GrammarRelease[]>;
  bytes: (url: string) => Promise<Buffer>;
  treeSitterConfig: (repo: string, tag: string) => Promise<TreeSitterConfig | null>;
  load: (bytes: Uint8Array) => Promise<number>;
  published: (found: FoundWasm) => Promise<{ provenance: PublishedDigest["provenance"]; attested?: Attested | undefined } | null>;
  tagCommit: (repo: string, tag: string) => Promise<string>;
  today: () => string;
}

export interface SampleGroup {
  wrap?: string;
  key?: string;
  reads?: string[];
  fallbacks?: string[];
  open?: string[];
  case?: string;
  declares?: boolean;
  defaulted?: boolean;
  match?: { node: unknown; pattern: string };
}

export interface Sample extends SampleGroup {
  like?: string;
  more?: SampleGroup[];
  refs?: string[];
  doc?: string;
  why?: string;
}

export interface Config {
  grammars: Record<string, Sample>;
  unread: Record<string, { doc?: string; why?: string; refs?: string[] }>;
  injections: Record<string, Record<string, string>>;
}
