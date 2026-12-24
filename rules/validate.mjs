//! Checks every rules file against what Jensen can read: its shape, and regexes that Rust can compile.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { ROOT, readYaml, schemaProblem } from "../lib.mjs";

export const ruleNames = () => readdirSync(join(ROOT, "rules")).filter((name) => name.endsWith(".yaml")).map((name) => name.slice(0, -5)).sort();

export const rulesOf = () => ({ schema_version: 5, files: Object.fromEntries(ruleNames().map((name) => [name, readYaml(`rules/${name}.yaml`)])) });

export function patternProblem(label, pattern) {
  const problems = [];
  if (/\(\?<?[=!]|\\[1-9]|\\k</.test(pattern)) problems.push(`${label}: ${pattern} uses lookaround or a backreference, which Rust regex refuses`);
  try {
    new RegExp(pattern.replace(/^\(\?i\)/, "").replaceAll("(?P<", "(?<"));
  } catch (error) {
    problems.push(`${label}: ${pattern} is not a regex: ${error.message}`);
  }
  return problems;
}

let ajv;
export function ruleProblems(name, value) {
  ajv ??= new Ajv2020({ allErrors: true, strict: false }).addSchema(JSON.parse(readFileSync(join(ROOT, "rules/schema.json"), "utf8")), "rules");
  const check = ajv.getSchema(`rules#/$defs/${name}`);
  if (!check) return [`rules/${name}.yaml: rules/schema.json describes no such file`];
  if (!check(value)) return check.errors.map((error) => schemaProblem(`rules/${name}.yaml`, error));
  const logs = value.logs;
  const patterns = logs ? [...logs.frames, ...Object.entries(logs).filter(([key]) => key.endsWith("_pattern")).map(([, pattern]) => pattern)] : [];
  return patterns.flatMap((pattern) => patternProblem(`rules/${name}.yaml`, pattern));
}

export function validateRules({ problems }) {
  for (const name of ruleNames()) problems.push(...ruleProblems(name, readYaml(`rules/${name}.yaml`)));
}
