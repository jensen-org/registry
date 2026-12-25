//! The pinned upstreams, the hand written inputs of the generator, and what one generator run returns.

import type { Entry } from "../types/exceptions.ts";

export interface ReleasePin {
  repo: string;
  tag: string;
  commit: string;
  description: string;
  bin: string;
  assets: Record<string, { name: string; sha256: string; bin?: string }>;
}

export interface NpmPin {
  name: string;
  version: string;
  integrity: string;
  description: string;
  homepage: string;
  license: string;
  bin: string;
  node?: string;
}

export interface LooseReleasePin {
  repo?: string;
  tag?: string;
  commit?: string;
  description?: string;
  bin?: string;
  assets?: Record<string, { name?: string; sha256?: string; bin?: unknown }>;
}

export type LooseNpmPin = Partial<NpmPin>;

export type UpstreamName = "helix" | "lspconfig" | "conform" | "lint" | "dap" | "schemastore" | "nonels" | "linguist" | "vscode" | "nvimts";

export interface Upstreams {
  schema_version: number;
  mason: { repo: string; tag: string; sha256: string };
  sources: Record<UpstreamName, { repo: string; sha: string }>;
  releases: Record<string, ReleasePin>;
  npm: Record<string, NpmPin>;
}

export interface Exceptions {
  max_entries?: number;
  entries: Entry[];
}

export interface ConfigItem {
  name: string;
  executes?: boolean;
  code_keys?: string[];
}

export type ConfigEntry = string | ConfigItem;

export interface CensusTool {
  id: string;
  runnable?: boolean | undefined;
  package?: string | undefined;
  unavailable?: { cause: string }[] | undefined;
}

export interface Census {
  servers: CensusTool[];
  formatters: CensusTool[];
  linters: CensusTool[];
  debuggers: CensusTool[];
  packages: { unavailable?: { cause: string }[] | undefined }[];
  filetypes: { id: string; grammar?: string | undefined; servers?: string[] | undefined }[];
}

export interface GenerateOptions {
  repin?: boolean;
  pinned?: boolean;
}

export interface Generated {
  files: Map<string, string>;
  summary: Record<string, unknown> & { configuration: { unavailable: unknown[] } };
  catalog: Census;
}
