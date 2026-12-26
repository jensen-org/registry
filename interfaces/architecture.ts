//! The architecture catalog rows and the pinned provider snapshots they are generated from.

export interface Row {
  type: string;
  service: string;
  purpose: string;
  role: string;
  group_level?: number | undefined;
  group_parent?: string[];
  parent_ref?: string[];
  show?: string[];
  compact?: boolean;
}

export interface AwsSnapshot {
  provider_version: string;
  types: { t: string; c: string; d: string; a: string[] }[];
}

export interface AzureSnapshot {
  types: Record<string, { c: string; d: string; r: string[]; s: string[] }>;
}

export interface GoogleInput {
  provider_version: string;
  types: Record<string, { sub: string | null; desc: string | null; refs?: string[]; facts?: string[]; attrs?: string[] }>;
}

export interface Attribute {
  required?: boolean;
  optional?: boolean;
  sensitive?: boolean;
  type?: unknown;
  nested_type?: Block;
}

export interface Block {
  attributes?: Record<string, Attribute>;
  block_types?: Record<string, { block: Block }>;
}

export interface ProviderSchema {
  provider_schemas: Record<string, { resource_schemas: Record<string, { block: Block }>; provider?: { version?: unknown } }>;
}
