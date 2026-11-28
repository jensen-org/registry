import { dump, getBytes, readYaml, writeText } from "../lib.mjs";
import { githubCommitLatest, githubReleaseLatest } from "../latest.mjs";
import { generate, settingsPinned } from "./generate.mjs";
import { newestNpm } from "./sources/npmpins.mjs";
import { newestRelease } from "./sources/releases.mjs";

export const upstreams = () => readYaml("tools/upstreams.yaml");

async function newestPins(current) {
  const release = await githubReleaseLatest(current.mason.repo);
  if (!release) throw new Error(`${current.mason.repo} has no release older than the cooldown`);
  const checksums = (await getBytes(`https://github.com/${current.mason.repo}/releases/download/${release.tag_name}/checksums.txt`)).toString("utf8");
  const line = checksums.split("\n").find((entry) => entry.endsWith("  registry.json.zip"));
  if (!line) throw new Error(`mason ${release.tag_name} publishes no checksum for registry.json.zip`);
  const sources = {};
  for (const [name, pin] of Object.entries(current.sources)) {
    sources[name] = { repo: pin.repo, sha: await githubCommitLatest(pin.repo) };
  }
  const releases = {};
  for (const [id, pin] of Object.entries(current.releases ?? {})) releases[id] = await newestRelease(id, pin);
  const npm = {};
  for (const [id, pin] of Object.entries(current.npm ?? {})) npm[id] = await newestNpm(id, pin);
  return {
    schema_version: current.schema_version,
    mason: { repo: current.mason.repo, tag: release.tag_name, sha256: line.split(/\s+/)[0] },
    sources,
    releases,
    npm,
  };
}

export async function trackTools({ log = console.log, move = true } = {}) {
  const pins = move ? await newestPins(upstreams()) : upstreams();
  if (move) writeText("tools/upstreams.yaml", dump(pins));
  const { files, summary } = await generate(pins, { retryMissing: true, repin: move || !settingsPinned() });
  for (const [path, text] of files) writeText(path, text);
  const brief = (key, value) => (["template_misses", "unreadable", "untranslatable", "language_misses"].includes(key) && Array.isArray(value) ? { count: value.length, first: value.slice(0, 5) } : value);
  log(JSON.stringify(summary, brief, 2));
  return summary;
}
