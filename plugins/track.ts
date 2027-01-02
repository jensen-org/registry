import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, getBytes, parseJson, readYaml, sha256, shape, writeText } from "../lib.ts";
import { moveEach } from "../keep.ts";
import { githubReleaseLatest } from "../latest.ts";
import { PLUGIN_INDEX, indexShape, readIndex } from "./validate.ts";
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

type Tracked = ReturnType<typeof pluginEntry> & { sha256: string };

const heldPlugins = () => (existsSync(join(ROOT, PLUGIN_INDEX)) ? (indexShape(readIndex(), PLUGIN_INDEX).plugins ?? []) : []);

export async function trackPlugins({ latest = githubReleaseLatest, download = getBytes, kept = [] }: { latest?: typeof githubReleaseLatest; download?: Download; kept?: string[] } = {}) {
  const held = heldPlugins();
  const plugins = await moveEach<Tracked | (typeof held)[number]>(
    sourcesShape(readYaml("plugins/sources.yaml"), "plugins/sources.yaml").plugins.map((source) => ({
      name: `${source.repo} ${source.tag_prefix}*`,
      previous: held.find((plugin) => plugin.repo === source.repo && plugin.tag?.startsWith(source.tag_prefix)),
      next: async (): Promise<Tracked> => {
        const release = await latest(source.repo, { filter: (candidate) => candidate.tag_name.startsWith(source.tag_prefix) });
        if (!release) throw new Error(`${source.repo} has no ${source.tag_prefix}* release older than the cooldown`);
        const { manifest, sha256: digest } = await manifestOf(release, { download });
        return { ...pluginEntry({ source, release, manifest }), sha256: digest };
      },
    })),
    kept,
  );
  writeText(PLUGIN_INDEX, `${JSON.stringify({ plugins }, null, 2)}\n`);
  return plugins;
}
