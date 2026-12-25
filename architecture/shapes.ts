//! Shapes of the generated architecture files and of the pinned provider snapshots they come from.

import { shape } from "../lib.ts";

const text = { type: "string" } as const;
const strings = { elements: text } as const;
const flag = { type: "boolean" } as const;
const open = { additionalProperties: true } as const;

export const catalogShape = shape({
  optionalProperties: {
    provider: text,
    types: {
      elements: {
        properties: { type: text },
        optionalProperties: { service: text, group_parent: strings, parent_ref: strings, group_level: { type: "uint32" }, compact: flag },
        ...open,
      },
    },
  },
  ...open,
});

export type Row = {
  type: string;
  service: string;
  purpose: string;
  role: string;
  group_level?: number | undefined;
  group_parent?: string[];
  parent_ref?: string[];
  show?: string[];
  compact?: boolean;
};

export const awsSnapshotShape = shape({
  properties: {
    provider_version: text,
    types: { elements: { properties: { t: text, c: text, d: text, a: strings }, ...open } },
  },
  ...open,
});
export type AwsSnapshot = ReturnType<typeof awsSnapshotShape>;

export const azureSnapshotShape = shape({
  properties: { types: { values: { properties: { c: text, d: text, r: strings, s: strings }, ...open } } },
  ...open,
});
export type AzureSnapshot = ReturnType<typeof azureSnapshotShape>;

export const googleInputShape = shape({
  properties: {
    provider_version: text,
    types: {
      values: {
        properties: { sub: { type: "string", nullable: true }, desc: { type: "string", nullable: true } },
        optionalProperties: { refs: strings, facts: strings, attrs: strings },
        ...open,
      },
    },
  },
  ...open,
});
export type GoogleInput = ReturnType<typeof googleInputShape>;

export const providerSchemaShape = shape({
  definitions: {
    block: {
      optionalProperties: {
        attributes: {
          values: {
            optionalProperties: { required: flag, optional: flag, sensitive: flag, type: {}, nested_type: { ref: "block" } },
            ...open,
          },
        },
        block_types: { values: { properties: { block: { ref: "block" } }, ...open } },
      },
      ...open,
    },
  },
  properties: {
    provider_schemas: {
      values: {
        properties: { resource_schemas: { values: { properties: { block: { ref: "block" } }, ...open } } },
        optionalProperties: { provider: { optionalProperties: { version: {} }, ...open } },
        ...open,
      },
    },
  },
  ...open,
});
export type ProviderSchema = ReturnType<typeof providerSchemaShape>;
export type Block = ProviderSchema["provider_schemas"][string]["resource_schemas"][string]["block"];
export type Attribute = NonNullable<Block["attributes"]>[string];
