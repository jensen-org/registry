//! Shapes of the generated architecture files and of the pinned provider snapshots they come from.

import { shape } from "../lib.ts";
import type { Parse } from "../interfaces/validation.ts";
import type { AwsSnapshot, AzureSnapshot, GoogleInput, ProviderSchema } from "../interfaces/architecture.ts";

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


export const awsSnapshotShape: Parse<AwsSnapshot> = shape({
  properties: {
    provider_version: text,
    types: { elements: { properties: { t: text, c: text, d: text, a: strings }, ...open } },
  },
  ...open,
});

export const azureSnapshotShape: Parse<AzureSnapshot> = shape({
  properties: { types: { values: { properties: { c: text, d: text, r: strings, s: strings }, ...open } } },
  ...open,
});

export const googleInputShape: Parse<GoogleInput> = shape({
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

export const providerSchemaShape: Parse<ProviderSchema> = shape({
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
