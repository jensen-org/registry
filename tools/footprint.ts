//! Keeps generator output out of git, keeps each lock and CI recorded ledger to one line per entry, and holds the hand written data under a budget that only goes down.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GRAMMARS_FILE } from "../grammars/track.ts";
import { PINS_FILE } from "../grammars/pins.ts";
import { ROOT, readYaml } from "../lib.ts";
import { DERIVED } from "./generate.ts";

export const BUDGET_FILE = "tools/footprint.budget.json";
export const GENERATED = [...DERIVED, GRAMMARS_FILE, PINS_FILE];
export const LOCKS = { "tools/digests.yaml": "digests", "tools/settings_sources.yaml": "sources", "grammars/sources.yaml": "grammars" }, LEDGERS = { "grammars/built.yaml": "grammars" };
const HEADER_LINES = 8;
const SLACK = 50;
const isData = (path) => /^(tools|grammars|rules)\//.test(path) && /\.(yaml|json)$/.test(path) && !/(^|\/)schema(\/|\.json$)/.test(path) && path !== BUDGET_FILE && !(path in LEDGERS);

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);

const lines = (path) => readFileSync(join(ROOT, path), "utf8").split("\n").length - 1;
const entryCount = (value) => (Array.isArray(value) ? value.length : Object.keys(value).length);

const KIND_OF = [
  ["types", /^types\//],
  ["tests", /\.test\.ts$/],
  ["code", /\.(ts|js)$/],
  ["schemas", /(^|\/)schema(\/|\.json$)/],
  ["workflows", /^\.github\//],
];

export const trackedLinesByKind = () => {
  const totals = Object.fromEntries([...KIND_OF.map(([kind]) => [kind, 0]), ["data", 0], ["locks", 0]]);
  for (const path of git("ls-files")) {
    const kind = path in LOCKS ? "locks" : (KIND_OF.find(([, pattern]) => pattern.test(path))?.[0] ?? (isData(path) ? "data" : undefined));
    if (kind) totals[kind] += lines(path);
  }
  return totals;
};

export const trackedDataLines = () => git("ls-files").filter((path) => isData(path) && !(path in LOCKS)).reduce((total, path) => total + lines(path), 0);

export function footprintProblems() {
  const tracked = new Set(git("ls-files"));
  const problems = GENERATED.filter((path) => tracked.has(path)).map((path) => `${path}: the generator writes it, so git must not track it, run git rm --cached ${path}`);
  const ignored = new Set(git("check-ignore", ...GENERATED).map((path) => path));
  for (const path of GENERATED) if (!ignored.has(path)) problems.push(`${path}: the generator writes it, so .gitignore must list it`);
  const { lines: budget, kinds } = JSON.parse(readFileSync(join(ROOT, BUDGET_FILE), "utf8"));
  const measured = trackedLinesByKind();
  for (const [kind, limit] of Object.entries(kinds)) {
    if (measured[kind] > limit) problems.push(`tracked ${kind} is ${measured[kind]} lines, over its budget of ${limit}, remove lines instead of raising the budget`);
    if (limit - measured[kind] > SLACK) problems.push(`tracked ${kind} is ${measured[kind]} lines and its budget is ${limit}, lower ${BUDGET_FILE}`);
  }
  const total = trackedDataLines();
  for (const [path, key] of Object.entries({ ...LOCKS, ...LEDGERS })) {
    const entries = entryCount(readYaml(path)[key]);
    if (lines(path) > entries + HEADER_LINES) problems.push(`${path}: a lock holds one line per entry, it has ${lines(path)} lines for ${entries} entries`);
  }
  if (total > budget) problems.push(`tracked data under tools/, grammars/ and rules/ is ${total} lines, over the budget of ${budget}, remove data instead of raising the budget`);
  if (budget - total > SLACK) problems.push(`tracked data is ${total} lines and the budget is ${budget}, lower ${BUDGET_FILE} to ${total}`);
  return problems;
}
