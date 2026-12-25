//! Checks every rules file against what Jensen can read: its shape, and regexes that Rust can compile.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { ROOT, readYaml, schemaProblem } from "../lib.mjs";

const LINGUIST_LISTS = "linguist-lists";

export const ruleNames = () => readdirSync(join(ROOT, "rules")).filter((name) => name.endsWith(".yaml")).map((name) => name.slice(0, -5)).filter((name) => name !== LINGUIST_LISTS).sort();

export function readRule(name) {
  const rule = readYaml(`rules/${name}.yaml`);
  const derived = readYaml(`rules/${LINGUIST_LISTS}.yaml`)[name];
  return derived ? { ...rule, [name]: { ...rule[name], ...derived } } : rule;
}

const SHARED_DEFS = new Set(["text", "texts", "argvs"]);
const expectedNames = () => Object.keys(JSON.parse(readFileSync(join(ROOT, "rules/schema.json"), "utf8")).$defs).filter((name) => !SHARED_DEFS.has(name));

export const missingRules = (present) => expectedNames().filter((name) => !present.includes(name)).map((name) => `rules/${name}.yaml is missing, so it would not be published`);

export function rulesOf() {
  const names = ruleNames();
  const missing = missingRules(names);
  missing.push(...missingInterpreters(readRule("shells").shells));
  if (missing.length) throw new Error(missing.join("\n"));
  return { schema_version: 5, files: Object.fromEntries(names.map((name) => [name, readRule(name)])) };
}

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
  const patterns = logs ? [...logs.frames, ...logs.position_patterns, ...logs.position_noise_patterns, ...Object.entries(logs).filter(([key]) => key.endsWith("_pattern")).map(([, pattern]) => pattern)] : (value.generated_files?.markers ?? []);
  return patterns.flatMap((pattern) => patternProblem(`rules/${name}.yaml`, pattern));
}

export function missingInterpreters(shells) {
  return shells.profiles.flatMap((profile) => profile.shells).filter((name) => !shells.interpreters.includes(name)).map((name) => `rules/shells.yaml: ${name} has a profile but Linguist lists it as no interpreter, so a guard would not read it`);
}

export function validateRules({ problems }) {
  problems.push(...missingInterpreters(readRule("shells").shells));
  problems.push(...missingRules(ruleNames()));
  for (const name of ruleNames()) problems.push(...ruleProblems(name, readRule(name)));
}
