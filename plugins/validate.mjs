import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { ROOT } from "../lib.mjs";

export const PLUGIN_INDEX = "plugins/index.json";

export function pluginProblems() {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const validate = ajv.compile(JSON.parse(readFileSync(join(ROOT, "plugins/schema.json"), "utf8")));
  let index;
  try {
    index = JSON.parse(readFileSync(join(ROOT, PLUGIN_INDEX), "utf8"));
  } catch (error) {
    return [`${PLUGIN_INDEX}: ${error.message}`];
  }
  const problems = validate(index) ? [] : validate.errors.map((error) => `${PLUGIN_INDEX}: ${error.instancePath || "/"} ${error.message}`);
  const seen = new Set();
  for (const plugin of index.plugins ?? []) {
    if (seen.has(plugin.id)) problems.push(`${PLUGIN_INDEX}: ${plugin.id} is listed twice`);
    seen.add(plugin.id);
  }
  return problems;
}
