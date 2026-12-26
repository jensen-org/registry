//! Checks every rules file against what Jensen can read: its shape, and regexes that Rust can compile.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { ROOT, isRecord, parseJson, readYaml, record, schemaProblem, shape, thrown } from "../lib.ts";

const strings = { elements: { type: "string" } } as const;
const shellsShape = shape({
  properties: { profiles: { elements: { properties: { shells: strings }, additionalProperties: true } }, interpreters: strings },
  additionalProperties: true,
});
const patternsShape = shape({
  optionalProperties: {
    logs: { properties: { frames: strings, position_patterns: strings, position_noise_patterns: strings }, additionalProperties: true },
    generated_files: { optionalProperties: { markers: strings }, additionalProperties: true },
  },
  additionalProperties: true,
});
const fieldsOf = (value: unknown) => (isRecord(value) ? value : {});
const ruleSchema = () => record(parseJson(readFileSync(join(ROOT, "rules/schema.json"), "utf8")), "rules/schema.json");
const shellsOf = () => shellsShape(readRule("shells").shells, "rules/shells.yaml shells");

const LINGUIST_LISTS = "linguist-lists";

export const ruleNames = () => readdirSync(join(ROOT, "rules")).filter((name) => name.endsWith(".yaml")).map((name) => name.slice(0, -5)).filter((name) => name !== LINGUIST_LISTS).sort();

export function readRule(name: string): Record<string, unknown> {
  const rule = record(readYaml(`rules/${name}.yaml`), `rules/${name}.yaml`);
  const derived = record(readYaml(`rules/${LINGUIST_LISTS}.yaml`), `rules/${LINGUIST_LISTS}.yaml`)[name];
  return derived ? { ...rule, [name]: { ...fieldsOf(rule[name]), ...fieldsOf(derived) } } : rule;
}

const SHARED_DEFS = new Set(["text", "texts", "argvs"]);
const expectedNames = () => Object.keys(record(ruleSchema().$defs, "rules/schema.json $defs")).filter((name) => !SHARED_DEFS.has(name));

export const missingRules = (present: string[]) => expectedNames().filter((name) => !present.includes(name)).map((name) => `rules/${name}.yaml is missing, so it would not be published`);

export function rulesOf() {
  const names = ruleNames();
  const missing = missingRules(names);
  missing.push(...missingInterpreters(shellsOf()));
  if (missing.length) throw new Error(missing.join("\n"));
  return { schema_version: 5, files: Object.fromEntries(names.map((name) => [name, readRule(name)])) };
}

export function patternProblem(label: string, pattern: string) {
  const problems: string[] = [];
  if (/\(\?<?[=!]|\\[1-9]|\\k</.test(pattern)) problems.push(`${label}: ${pattern} uses lookaround or a backreference, which Rust regex refuses`);
  try {
    new RegExp(pattern.replace(/^\(\?i\)/, "").replaceAll("(?P<", "(?<"));
  } catch (error) {
    problems.push(`${label}: ${pattern} is not a regex: ${thrown(error).message}`);
  }
  return problems;
}

let ajv: Ajv2020 | undefined;
export function ruleProblems(name: string, value: unknown) {
  ajv ??= new Ajv2020({ allErrors: true, strict: false }).addSchema(ruleSchema(), "rules");
  const check = ajv.getSchema(`rules#/$defs/${name}`);
  if (!check) return [`rules/${name}.yaml: rules/schema.json describes no such file`];
  if (!check(value)) return check.errors!.map((error) => schemaProblem(`rules/${name}.yaml`, error));
  const { logs, generated_files: generated } = patternsShape(value, `rules/${name}.yaml`);
  const patterns = logs ? [...logs.frames, ...logs.position_patterns, ...logs.position_noise_patterns, ...Object.entries(logs).filter(([key]) => key.endsWith("_pattern")).map(([, pattern]) => String(pattern))] : (generated?.markers ?? []);
  return patterns.flatMap((pattern) => patternProblem(`rules/${name}.yaml`, pattern));
}

export function missingInterpreters(shells: ReturnType<typeof shellsShape>) {
  return shells.profiles.flatMap((profile) => profile.shells).filter((name) => !shells.interpreters.includes(name)).map((name) => `rules/shells.yaml: ${name} has a profile but Linguist lists it as no interpreter, so a guard would not read it`);
}

export function validateRules({ problems }: { problems: string[] }) {
  problems.push(...missingInterpreters(shellsOf()));
  problems.push(...missingRules(ruleNames()));
  for (const name of ruleNames()) problems.push(...ruleProblems(name, readRule(name)));
}
