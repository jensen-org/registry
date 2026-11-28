import { dump, getBytes, readYaml, sha256, writeText } from "../lib.mjs";
import { githubReleaseLatest } from "../latest.mjs";
import { PLUGIN_INDEX } from "./validate.mjs";

const MANIFEST = "manifest.json";

export function pluginEntry({ source, release, manifest }) {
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

export async function manifestOf(release, { download = getBytes } = {}) {
  const asset = (release.assets ?? []).find((candidate) => candidate.name === MANIFEST);
  if (!asset) throw new Error(`${release.tag_name} publishes no ${MANIFEST}`);
  if (!asset.digest?.startsWith("sha256:")) throw new Error(`${release.tag_name} ${MANIFEST} has no sha256 digest on GitHub`);
  const bytes = await download(asset.browser_download_url);
  const digest = asset.digest.slice("sha256:".length);
  if (sha256(bytes) !== digest) throw new Error(`${release.tag_name} ${MANIFEST} does not match the sha256 GitHub publishes for it`);
  return { manifest: JSON.parse(bytes.toString("utf8")), sha256: digest };
}

export async function trackPlugins({ latest = githubReleaseLatest, download = getBytes } = {}) {
  const plugins = [];
  for (const source of readYaml("plugins/sources.yaml").plugins) {
    const release = await latest(source.repo, { filter: (candidate) => candidate.tag_name.startsWith(source.tag_prefix) });
    if (!release) throw new Error(`${source.repo} has no ${source.tag_prefix}* release older than the cooldown`);
    const { manifest, sha256: digest } = await manifestOf(release, { download });
    plugins.push({ ...pluginEntry({ source, release, manifest }), sha256: digest });
  }
  writeText(PLUGIN_INDEX, `${JSON.stringify({ plugins }, null, 2)}\n`);
  return plugins;
}
