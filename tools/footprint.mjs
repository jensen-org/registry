//! Keeps generator output out of git, keeps each lock to one line per entry, and holds the hand written data under a budget that only goes down.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GRAMMARS_FILE } from "../grammars/track.mjs";
import { PINS_FILE } from "../grammars/pins.mjs";
import { ROOT, readYaml } from "../lib.mjs";
import { DERIVED } from "./generate.mjs";

export const BUDGET_FILE = "tools/footprint.budget.json";
export const GENERATED = [...DERIVED, GRAMMARS_FILE, PINS_FILE];
export const LOCKS = { "tools/digests.yaml": "digests", "tools/settings_sources.yaml": "sources", "grammars/sources.yaml": "grammars" };
const HEADER_LINES = 8;
const SLACK = 50;
const isData = (path) => /^(tools|grammars)\//.test(path) && /\.(yaml|json)$/.test(path) && !/(^|\/)schema(\/|\.json$)/.test(path) && path !== BUDGET_FILE;

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);

const lines = (path) => readFileSync(join(ROOT, path), "utf8").split("\n").length - 1;
const entryCount = (value) => (Array.isArray(value) ? value.length : Object.keys(value).length);

export const trackedDataLines = () => git("ls-files").filter((path) => isData(path) && !(path in LOCKS)).reduce((total, path) => total + lines(path), 0);

export function footprintProblems() {
  const tracked = new Set(git("ls-files"));
  const problems = GENERATED.filter((path) => tracked.has(path)).map((path) => `${path}: the generator writes it, so git must not track it, run git rm --cached ${path}`);
  const ignored = new Set(git("check-ignore", ...GENERATED).map((path) => path));
  for (const path of GENERATED) if (!ignored.has(path)) problems.push(`${path}: the generator writes it, so .gitignore must list it`);
  const budget = JSON.parse(readFileSync(join(ROOT, BUDGET_FILE), "utf8")).lines;
  const total = trackedDataLines();
  for (const [path, key] of Object.entries(LOCKS)) {
    const entries = entryCount(readYaml(path)[key]);
    if (lines(path) > entries + HEADER_LINES) problems.push(`${path}: a lock holds one line per entry, it has ${lines(path)} lines for ${entries} entries`);
  }
  if (total > budget) problems.push(`tracked data under tools/ and grammars/ is ${total} lines, over the budget of ${budget}, remove data instead of raising the budget`);
  if (budget - total > SLACK) problems.push(`tracked data is ${total} lines and the budget is ${budget}, lower ${BUDGET_FILE} to ${total}`);
  return problems;
}
