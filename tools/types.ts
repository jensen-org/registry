//! Generates the entry types under types/ from the registry's JSON schemas.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { compileFromFile } from "json-schema-to-typescript";
import { ROOT, SCHEMA_BASE } from "../lib.ts";

export const TYPES_DIR = "types";

const jsonIn = (folder: string) => readdirSync(join(ROOT, folder)).filter((name) => name.endsWith(".json")).map((name) => `${folder}/${name}`);

const SCHEMAS = [
  ...["agents", "architecture", "clients", "grammars", "integrations", "mcp", "plugins", "rules", "runtimes", "skills"].map((folder) => `${folder}/schema.json`),
  ...jsonIn("tools/schema"),
  ...jsonIn("sandbox/schema"),
  ...jsonIn("guards/schema"),
];

const outputOf = (schema: string) => `${basename(schema) === "schema.json" ? schema.split("/")[0] : basename(schema, ".json")}.ts`;

const localRefs = {
  http: false,
  registry: {
    order: 1,
    canRead: (file: { url: string }) => file.url.startsWith(`${SCHEMA_BASE}/`),
    read: (file: { url: string }) => readFileSync(join(ROOT, file.url.slice(SCHEMA_BASE.length + 1)), "utf8"),
  },
};

export async function generatedTypes(): Promise<Map<string, string>> {
  const files = await Promise.all(
    SCHEMAS.map(async (schema) => {
      const text = await compileFromFile(join(ROOT, schema), {
        cwd: join(ROOT, schema, ".."),
        $refOptions: { resolve: localRefs },
        ignoreMinAndMaxItems: true,
        unreachableDefinitions: true,
        format: false,
        bannerComment: `//! Generated from ${schema} by npm run types, do not edit by hand.`,
      });
      return [outputOf(schema), text] as const;
    }),
  );
  return new Map(files);
}

if (import.meta.main) {
  mkdirSync(join(ROOT, TYPES_DIR), { recursive: true });
  for (const [name, text] of await generatedTypes()) writeFileSync(join(ROOT, TYPES_DIR, name), text);
}
