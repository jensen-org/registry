import { dump, getBytes, writeText } from "../lib.ts";
import { githubCommitLatest, githubReleaseLatest } from "../latest.ts";
import { censusOf, compare, publishedCatalog } from "./census.ts";
import { DERIVED, generate, settingsPinned } from "./generate.ts";
import { newestNpm } from "./sources/npmpins.ts";
import { newestRelease } from "./sources/releases.ts";
import { readUpstreams } from "./pins.ts";
import type { Upstreams } from "../interfaces/tools.ts";

export const upstreams = readUpstreams;

async function newestPins(current: Upstreams) {
  const release = await githubReleaseLatest(current.mason.repo);
  if (!release) throw new Error(`${current.mason.repo} has no release older than the cooldown`);
  const checksums = (await getBytes(`https://github.com/${current.mason.repo}/releases/download/${release.tag_name}/checksums.txt`)).toString("utf8");
  const line = checksums.split("\n").find((entry) => entry.endsWith("  registry.json.zip"));
  if (!line) throw new Error(`mason ${release.tag_name} publishes no checksum for registry.json.zip`);
  const sources = { ...current.sources };
  const isSource = (name: string): name is keyof typeof sources => Object.hasOwn(sources, name);
  for (const name of Object.keys(sources)) {
    if (!isSource(name)) continue;
    const { repo } = sources[name];
    sources[name] = { repo, sha: await githubCommitLatest(repo) };
  }
  const releases: Upstreams["releases"] = {};
  for (const [id, pin] of Object.entries(current.releases ?? {})) releases[id] = await newestRelease(id, pin);
  const npm: Record<string, Awaited<ReturnType<typeof newestNpm>>> = {};
  for (const [id, pin] of Object.entries(current.npm ?? {})) npm[id] = await newestNpm(id, pin);
  return {
    schema_version: current.schema_version,
    mason: { repo: current.mason.repo, tag: release.tag_name, sha256: line.split(/\s+/)[0]! },
    sources,
    releases,
    npm,
  };
}

export async function trackTools({ log = console.log, move = true }: { log?: (line: string) => void; move?: boolean } = {}) {
  const pins = move ? await newestPins(upstreams()) : upstreams();
  const { files, summary, catalog } = await generate(pins, { repin: move || !settingsPinned(), pinned: !move });
  log(JSON.stringify(summary, null, 2));
  log(`configuration fields typed unavailable: ${summary.configuration.unavailable.length}`);
  if (move) {
    const { lines, problems } = compare(censusOf(catalog), censusOf(await publishedCatalog()));
    log(lines.join("\n"));
    if (problems.length) throw new Error(`the run loses too much of what is published, nothing was written:\n${problems.join("\n")}`);
    writeText("tools/upstreams.yaml", dump(pins));
  }
  for (const [path, text] of files) if (move || DERIVED.includes(path)) writeText(path, text);
  return summary;
}
