import { dump, getBytes, writeText } from "../lib.ts";
import { githubCommitLatest, githubReleaseLatest } from "../latest.ts";
import { censusOf, compare, publishedCatalog } from "./census.ts";
import { DERIVED, generate, settingsPinned } from "./generate.ts";
import { newestNpm } from "./sources/npmpins.ts";
import { newestRelease } from "./sources/releases.ts";
import { readUpstreams } from "./pins.ts";
import { moveEach } from "../keep.ts";
import type { Upstreams } from "../interfaces/tools.ts";

export const upstreams = readUpstreams;

async function newestMason(repo: string) {
  const release = await githubReleaseLatest(repo);
  if (!release) throw new Error(`${repo} has no release older than the cooldown`);
  const checksums = (await getBytes(`https://github.com/${repo}/releases/download/${release.tag_name}/checksums.txt`)).toString("utf8");
  const line = checksums.split("\n").find((entry) => entry.endsWith("  registry.json.zip"));
  if (!line) throw new Error(`mason ${release.tag_name} publishes no checksum for registry.json.zip`);
  return { repo, tag: release.tag_name, sha256: line.split(/\s+/)[0]! };
}

async function moveRecord<Key extends string, T>(held: Record<Key, T>, next: (id: Key, pin: T) => Promise<T>, kept: string[]) {
  const ids = Object.keys(held).filter((id): id is Key => Object.hasOwn(held, id));
  const values = await moveEach(ids.map((id) => ({ name: id, previous: held[id], next: () => next(id, held[id]) })), kept);
  const moved = { ...held };
  ids.forEach((id, index) => (moved[id] = values[index]!));
  return moved;
}

async function newestPins(current: Upstreams, kept: string[]) {
  const [mason] = await moveEach([{ name: current.mason.repo, previous: current.mason, next: () => newestMason(current.mason.repo) }], kept);
  return {
    schema_version: current.schema_version,
    mason: mason!,
    sources: await moveRecord(current.sources, async (_, { repo }) => ({ repo, sha: await githubCommitLatest(repo) }), kept),
    releases: await moveRecord(current.releases ?? {}, newestRelease, kept),
    npm: await moveRecord(current.npm ?? {}, newestNpm, kept),
  };
}

export async function trackTools({ log = console.log, move = true, kept = [] }: { log?: (line: string) => void; move?: boolean; kept?: string[] } = {}) {
  const pins = move ? await newestPins(upstreams(), kept) : upstreams();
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
