import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, parseJson, readYaml, record, shape } from "../lib.ts";

const tableShape = shape({ elements: { properties: {}, additionalProperties: true } });
const countsShape = shape({ values: { type: "uint32" } });

export const DUPLICATION_FILE = "tools/duplication.baseline.json";
export const DUPLICATED = ["servers", "formatters", "linters", "debuggers", "filetypes"];
const SKIPPED = new Set(["id", "package", "unavailable", "configuration", "fence_names", "features"]);

export function repeatedBlocks(tables: Record<string, object[]>) {
  const counts: Record<string, number> = {};
  for (const [name, entries] of Object.entries(tables)) {
    const seen = new Map<string, Map<string, number>>();
    for (const entry of entries) {
      for (const [field, value] of Object.entries(entry) as [string, unknown][]) {
        if (SKIPPED.has(field) || value === null || typeof value !== "object") continue;
        const key = `${name}.${field}`;
        const values = seen.get(key) ?? new Map<string, number>();
        values.set(JSON.stringify(value), (values.get(JSON.stringify(value)) ?? 0) + 1);
        seen.set(key, values);
      }
    }
    for (const [key, values] of seen) {
      const extra = [...values.values()].filter((count) => count > 1).reduce((sum, count) => sum + count - 1, 0);
      if (extra) counts[key] = extra;
    }
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
}

export const loadTables = () =>
  Object.fromEntries(
    DUPLICATED.map((name) => {
      const file = `tools/${name}.yaml`;
      return [name, tableShape(record(readYaml(file), file)[name], `${file} ${name}`)];
    }),
  );

export function duplicationProblems(counts: Record<string, number>, baseline: Record<string, number>) {
  const problems: string[] = [];
  for (const [key, count] of Object.entries(counts)) {
    if (count > (baseline[key] ?? 0)) problems.push(`${DUPLICATION_FILE}: ${key} repeats ${count} blocks, the list allows ${baseline[key] ?? 0}`);
  }
  for (const [key, count] of Object.entries(baseline)) {
    if ((counts[key] ?? 0) < count) problems.push(`${DUPLICATION_FILE}: ${key} now repeats ${counts[key] ?? 0} blocks, lower the list from ${count}`);
  }
  return problems;
}

export const readBaseline = () => countsShape(parseJson(readFileSync(join(ROOT, DUPLICATION_FILE), "utf8")), DUPLICATION_FILE);

if (process.argv[1] === new URL(import.meta.url).pathname) {
  for (const [key, count] of Object.entries(repeatedBlocks(loadTables()))) console.log(`${key} ${count}`);
}
