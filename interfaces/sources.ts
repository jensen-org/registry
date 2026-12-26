//! What each upstream reader hands to the tools generator.

import type { Reason } from "../types/packages.ts";

export type LuaValue = string | number | boolean | null | undefined | LuaValue[] | LuaTable;
export type LuaTable = { [key: string]: LuaValue };

export type Files = Map<string, Buffer>;

export interface Binary {
  id: string;
  bin?: object;
  categories?: string[];
}

export type TermSource = (term: string) => { extensions?: string[] | undefined; filenames?: string[] | undefined } | undefined;

export interface Hit {
  ids: string[];
  how: string;
  candidates?: string[];
}

export type Resolve = (term: string, ...sources: TermSource[]) => Hit;

export interface CatalogEntry {
  name: string;
  terms: string[];
  extensions: string[];
  filenames: string[];
  interpreters: string[];
}

export interface PlatformPackage {
  name: string;
  version: string;
  os: string[];
  cpu: string[];
  libc?: string[];
  integrity: string;
  url: string;
}

export interface Classified {
  class: "A" | "B" | "C";
  qualifiers?: Partial<Record<string, string>>;
  platform_packages?: PlatformPackage[];
}

export interface Digests {
  github: (coordinate: string, version: string) => Promise<Map<string, string>>;
  hashicorp: (product: string, version: string) => Promise<Map<string, string>>;
  sidecar: (url: string) => Promise<string | undefined>;
  download: (url: string) => Promise<string>;
}

export interface FileSpec {
  name: string;
  url?: string;
  dest?: string;
  sha256?: string;
}

export interface BuiltArtifact {
  targets: string[];
  files?: FileSpec[];
  file?: string;
  run?: unknown;
  env?: unknown;
  staged?: unknown;
  bin?: Record<string, string>;
  clients?: Record<string, string>;
  extra?: Record<string, unknown>;
  gone?: boolean;
}

export interface Bin {
  client: string;
  target?: unknown;
}

export interface BuiltPackage {
  id: string;
  source: string;
  coordinate: string;
  version: string;
  qualifiers?: Record<string, string> | undefined;
  description?: string | undefined;
  homepage?: string | undefined;
  languages?: string[] | undefined;
  categories?: string[] | undefined;
  lspconfig?: string | undefined;
  extra_packages?: string[] | undefined;
  supported_platforms?: string[] | undefined;
  runs_script?: true | undefined;
  bin?: Record<string, Bin> | undefined;
  share?: unknown;
  opt?: unknown;
  artifacts?: BuiltArtifact[];
  unavailable?: Reason[];
}
