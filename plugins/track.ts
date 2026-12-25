import { getBytes, parseJson, readYaml, sha256, shape, writeText } from "../lib.ts";
import { githubReleaseLatest } from "../latest.ts";
import { PLUGIN_INDEX } from "./validate.ts";
import type { PluginRelease, Release } from "../interfaces/integrity.ts";

const MANIFEST = "manifest.json";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const manifestShape = shape({ optionalProperties: { id: text, name: text, author: text, description: text, version: text, minAppVersion: text }, ...open });
export const sourcesShape = shape({ properties: { plugins: { elements: { properties: { repo: text, tag_prefix: text }, optionalProperties: { category: text }, ...open } } }, ...open });

type Source = { repo: string; category?: string | undefined };
type Download = (url: string) => Promise<Buffer>;

export function pluginEntry({ source, release, manifest }: { source: Source; release: PluginRelease; manifest: ReturnType<typeof manifestShape> }) {
  return {
    id: manifest.id,
    name: manifest.name,
    author: manifest.author,
    description: manifest.description,
    category: source.category,
    version: manifest.version,
    min_app_version: manifest.minAppVersion,
    repo: source.repo,
    tag: release.tag_name,
  };
}

export async function manifestOf(release: PluginRelease, { download = getBytes }: { download?: Download | undefined } = {}) {
  const asset = (release.assets ?? []).find((candidate) => candidate.name === MANIFEST);
  if (!asset) throw new Error(`${release.tag_name} publishes no ${MANIFEST}`);
  if (!asset.digest?.startsWith("sha256:")) throw new Error(`${release.tag_name} ${MANIFEST} has no sha256 digest on GitHub`);
  const bytes = await download(asset.browser_download_url);
  const digest = asset.digest.slice("sha256:".length);
  if (sha256(bytes) !== digest) throw new Error(`${release.tag_name} ${MANIFEST} does not match the sha256 GitHub publishes for it`);
  return { manifest: manifestShape(parseJson(bytes.toString("utf8")), `${release.tag_name} ${MANIFEST}`), sha256: digest };
}

export async function trackPlugins({ latest = githubReleaseLatest, download = getBytes }: { latest?: typeof githubReleaseLatest; download?: Download } = {}) {
  const plugins: (ReturnType<typeof pluginEntry> & { sha256: string })[] = [];
  for (const source of sourcesShape(readYaml("plugins/sources.yaml"), "plugins/sources.yaml").plugins) {
    const release = await latest(source.repo, { filter: (candidate) => candidate.tag_name.startsWith(source.tag_prefix) });
    if (!release) throw new Error(`${source.repo} has no ${source.tag_prefix}* release older than the cooldown`);
    const { manifest, sha256: digest } = await manifestOf(release, { download });
    plugins.push({ ...pluginEntry({ source, release, manifest }), sha256: digest });
  }
  writeText(PLUGIN_INDEX, `${JSON.stringify({ plugins }, null, 2)}\n`);
  return plugins;
}
