import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, readYaml } from "../lib.mjs";

export const DUPLICATION_FILE = "tools/duplication.baseline.json";
export const DUPLICATED = ["servers", "formatters", "linters", "debuggers", "filetypes"];
const SKIPPED = new Set(["id", "package", "unavailable", "configuration", "fence_names", "features"]);

export function repeatedBlocks(tables) {
  const counts = {};
  for (const [name, entries] of Object.entries(tables)) {
    const seen = new Map();
    for (const entry of entries) {
      for (const [field, value] of Object.entries(entry)) {
        if (SKIPPED.has(field) || value === null || typeof value !== "object") continue;
        const key = `${name}.${field}`;
        const values = seen.get(key) ?? new Map();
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

export const loadTables = () => Object.fromEntries(DUPLICATED.map((name) => [name, readYaml(`tools/${name}.yaml`)[name]]));

export function duplicationProblems(counts, baseline) {
  const problems = [];
  for (const [key, count] of Object.entries(counts)) {
    if (count > (baseline[key] ?? 0)) problems.push(`${DUPLICATION_FILE}: ${key} repeats ${count} blocks, the list allows ${baseline[key] ?? 0}`);
  }
  for (const [key, count] of Object.entries(baseline)) {
    if ((counts[key] ?? 0) < count) problems.push(`${DUPLICATION_FILE}: ${key} now repeats ${counts[key] ?? 0} blocks, lower the list from ${count}`);
  }
  return problems;
}

export const readBaseline = () => JSON.parse(readFileSync(join(ROOT, DUPLICATION_FILE), "utf8"));

if (process.argv[1] === new URL(import.meta.url).pathname) {
  for (const [key, count] of Object.entries(repeatedBlocks(loadTables()))) console.log(`${key} ${count}`);
}
