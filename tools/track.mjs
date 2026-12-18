import { dump, getBytes, readYaml, writeText } from "../lib.mjs";
import { githubCommitLatest, githubReleaseLatest } from "../latest.mjs";
import { censusOf, compare, publishedCatalog } from "./census.mjs";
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

const unavailableFields = (filetypes) => filetypes.filetypes.flatMap((language) => Object.entries(language.configuration ?? {}).filter(([, value]) => value?.unavailable !== undefined).map(([field]) => `${language.id}: ${field}`));

export async function trackTools({ log = console.log, move = true } = {}) {
  const before = unavailableFields(readYaml("tools/filetypes.yaml"));
  const pins = move ? await newestPins(upstreams()) : upstreams();
  const { files, summary, catalog } = await generate(pins, { repin: move || !settingsPinned() });
  const { lines, problems } = compare(censusOf(catalog), censusOf(await publishedCatalog()));
  log(JSON.stringify(summary, null, 2));
  log(lines.join("\n"));
  log(`configuration fields typed unavailable: ${before.length} before in ${new Set(before.map((line) => line.split(":")[0])).size} languages, ${summary.configuration.unavailable.length} after`);
  if (problems.length) throw new Error(`the run loses too much of what is published, nothing was written:\n${problems.join("\n")}`);
  if (move) writeText("tools/upstreams.yaml", dump(pins));
  for (const [path, text] of files) writeText(path, text);
  return summary;
}
