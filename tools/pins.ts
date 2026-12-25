//! Shapes of the pinned upstreams in tools/upstreams.yaml.

import { readYaml, shape } from "../lib.ts";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;

export const releasePinSchema = {
  properties: {
    repo: text,
    tag: text,
    commit: text,
    description: text,
    bin: text,
    assets: { values: { properties: { name: text, sha256: text }, optionalProperties: { bin: text }, ...open } },
  },
  ...open,
} as const;

export const npmPinSchema = {
  properties: { name: text, version: text, integrity: text, description: text, homepage: text, license: text, bin: text },
  optionalProperties: { node: text },
  ...open,
} as const;

const source = { properties: { repo: text, sha: text }, ...open } as const;

const upstreamsShape = shape({
  properties: {
    schema_version: { type: "uint32" },
    mason: { properties: { repo: text, tag: text, sha256: text }, ...open },
    sources: { properties: { helix: source, lspconfig: source, conform: source, lint: source, dap: source, schemastore: source, nonels: source, linguist: source, vscode: source, nvimts: source } },
    releases: { values: releasePinSchema },
    npm: { values: npmPinSchema },
  },
  ...open,
});

export const declaredUpstreamsShape = shape({
  optionalProperties: {
    schema_version: {},
    mason: { optionalProperties: { tag: text, sha256: text }, ...open },
    sources: { values: { optionalProperties: { sha: text }, ...open } },
    releases: { values: { optionalProperties: { repo: text, tag: text, commit: text, description: text, bin: text, assets: { values: { optionalProperties: { name: text, sha256: text, bin: {} }, ...open } } }, ...open } },
    npm: { values: { optionalProperties: { name: text, version: text, integrity: text, description: text, homepage: text, license: text, node: text, bin: text }, ...open } },
  },
  ...open,
});

export type Upstreams = ReturnType<typeof upstreamsShape>;
export type ReleasePin = Upstreams["releases"][string];
export type NpmPin = Upstreams["npm"][string];
export type LooseReleasePin = NonNullable<ReturnType<typeof declaredUpstreamsShape>["releases"]>[string];
export type LooseNpmPin = NonNullable<ReturnType<typeof declaredUpstreamsShape>["npm"]>[string];

export const readUpstreams = () => upstreamsShape(readYaml("tools/upstreams.yaml"), "tools/upstreams.yaml");
