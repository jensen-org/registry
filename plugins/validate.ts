import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, github, parseJson, readYaml, schemaCheck, shape, thrown } from "../lib.ts";
import { releaseShape } from "../latest.ts";
import { manifestOf, sourcesShape } from "./track.ts";
import type { PluginRelease as Published } from "../interfaces/integrity.ts";

export const PLUGIN_INDEX = "plugins/index.json";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
export const indexShape = shape({
  optionalProperties: { plugins: { elements: { properties: { id: text }, optionalProperties: { name: text, author: text, description: text, version: text, min_app_version: text, repo: text, tag: text, sha256: text }, ...open } } },
  ...open,
});

export const readIndex = () => parseJson(readFileSync(join(ROOT, PLUGIN_INDEX), "utf8"));

export function pluginProblems() {
  const check = schemaCheck("plugins/schema.json");
  const problems: string[] = [];
  let index: unknown;
  try {
    index = readIndex();
  } catch (error) {
    problems.push(`${PLUGIN_INDEX}: ${thrown(error).message}`);
    return problems;
  }
  problems.push(...check(index, PLUGIN_INDEX));
  const seen = new Set<string>();
  for (const plugin of indexShape(index, PLUGIN_INDEX).plugins ?? []) {
    if (seen.has(plugin.id)) problems.push(`${PLUGIN_INDEX}: ${plugin.id} is listed twice`);
    seen.add(plugin.id);
  }
  return problems;
}

const publishedRelease = async (repo: string, tag: string): Promise<Published> => {
  const [found] = releaseShape([await github(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`)], `${repo} release ${tag}`);
  return found!;
};

type Online = { release?: (repo: string, tag: string) => Promise<Published>; download?: ((url: string) => Promise<Buffer>) | undefined; index?: unknown };

export async function pluginOnlineProblems({ release = publishedRelease, download, index = readIndex() }: Online = {}) {
  const problems: string[] = [];
  const sources = sourcesShape(readYaml("plugins/sources.yaml"), "plugins/sources.yaml").plugins;
  for (const plugin of indexShape(index, PLUGIN_INDEX).plugins ?? []) {
    const source = sources.find((candidate) => candidate.repo === plugin.repo && plugin.tag?.startsWith(candidate.tag_prefix));
    if (!source) {
      problems.push(`${PLUGIN_INDEX}: ${plugin.id} comes from ${plugin.repo} ${plugin.tag}, which plugins/sources.yaml does not list`);
      continue;
    }
    try {
      const { manifest, sha256: digest } = await manifestOf(await release(plugin.repo!, plugin.tag!), { download });
      if (digest !== plugin.sha256) problems.push(`${PLUGIN_INDEX}: ${plugin.id} sha256 is not the digest GitHub publishes for ${plugin.tag}`);
      for (const [field, value] of [["id", manifest.id], ["name", manifest.name], ["author", manifest.author], ["description", manifest.description], ["version", manifest.version], ["min_app_version", manifest.minAppVersion]] as const) {
        if (plugin[field] !== value) problems.push(`${PLUGIN_INDEX}: ${plugin.id} ${field} is ${plugin[field]} and its manifest says ${value}`);
      }
    } catch (error) {
      problems.push(`${PLUGIN_INDEX}: ${plugin.id} ${thrown(error).message}`);
    }
  }
  return problems;
}
