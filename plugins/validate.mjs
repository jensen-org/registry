import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { ROOT, github, schemaProblem } from "../lib.mjs";
import { readYaml } from "../lib.mjs";
import { manifestOf } from "./track.mjs";

export const PLUGIN_INDEX = "plugins/index.json";

export function pluginProblems() {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const validate = ajv.compile(JSON.parse(readFileSync(join(ROOT, "plugins/schema.json"), "utf8")));
  const problems = [];
  let index;
  try {
    index = JSON.parse(readFileSync(join(ROOT, PLUGIN_INDEX), "utf8"));
  } catch (error) {
    problems.push(`${PLUGIN_INDEX}: ${error.message}`);
    return problems;
  }
  if (!validate(index)) problems.push(...validate.errors.map((error) => schemaProblem(PLUGIN_INDEX, error)));
  const seen = new Set();
  for (const plugin of index.plugins ?? []) {
    if (seen.has(plugin.id)) problems.push(`${PLUGIN_INDEX}: ${plugin.id} is listed twice`);
    seen.add(plugin.id);
  }
  return problems;
}

export async function pluginOnlineProblems({ release = (repo, tag) => github(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`), download, index = JSON.parse(readFileSync(join(ROOT, PLUGIN_INDEX), "utf8")) } = {}) {
  const problems = [];
  const sources = readYaml("plugins/sources.yaml").plugins;
  for (const plugin of index.plugins ?? []) {
    const source = sources.find((candidate) => candidate.repo === plugin.repo && plugin.tag?.startsWith(candidate.tag_prefix));
    if (!source) {
      problems.push(`${PLUGIN_INDEX}: ${plugin.id} comes from ${plugin.repo} ${plugin.tag}, which plugins/sources.yaml does not list`);
      continue;
    }
    try {
      const { manifest, sha256: digest } = await manifestOf(await release(plugin.repo, plugin.tag), { download });
      if (digest !== plugin.sha256) problems.push(`${PLUGIN_INDEX}: ${plugin.id} sha256 is not the digest GitHub publishes for ${plugin.tag}`);
      for (const [field, value] of [["id", manifest.id], ["name", manifest.name], ["author", manifest.author], ["description", manifest.description], ["version", manifest.version], ["min_app_version", manifest.minAppVersion]]) {
        if (plugin[field] !== value) problems.push(`${PLUGIN_INDEX}: ${plugin.id} ${field} is ${plugin[field]} and its manifest says ${value}`);
      }
    } catch (error) {
      problems.push(`${PLUGIN_INDEX}: ${plugin.id} ${error.message}`);
    }
  }
  return problems;
}
