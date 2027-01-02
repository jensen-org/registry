import semver from "semver";
import { getJson, github, shape } from "./lib.ts";
import type { Candidate, Release } from "./interfaces/integrity.ts";
import type { Parse } from "./interfaces/validation.ts";

type Age = { now?: number; days?: number };

const packumentShape = shape({
  optionalProperties: {
    time: { values: { type: "string" } },
    versions: { values: { optionalProperties: { deprecated: {} }, additionalProperties: true, nullable: true } },
  },
  additionalProperties: true,
});
const pypiProjectShape = shape({
  optionalProperties: {
    releases: { values: { elements: { properties: { upload_time_iso_8601: { type: "string" } }, optionalProperties: { yanked: { type: "boolean" } }, additionalProperties: true } } },
  },
  additionalProperties: true,
});
const pypiVersionShape = shape({
  properties: { info: { optionalProperties: { requires_python: { type: "string", nullable: true } }, additionalProperties: true } },
  additionalProperties: true,
});
export const releaseShape: Parse<Release[]> = shape({
  elements: {
    properties: { draft: { type: "boolean" }, prerelease: { type: "boolean" }, published_at: { type: "string", nullable: true }, tag_name: { type: "string" } },
    optionalProperties: {
      assets: { elements: { properties: { name: { type: "string" }, browser_download_url: { type: "string" } }, optionalProperties: { digest: { type: "string", nullable: true } }, additionalProperties: true } },
    },
    additionalProperties: true,
  },
});
const commitsShape = shape({ elements: { properties: { sha: { type: "string" } }, additionalProperties: true } });
const publishedAtOf = (release: Release) => new Date(release.published_at ?? 0);

const cooldownDays = () => {
  const text = process.env.REGISTRY_COOLDOWN_DAYS;
  if (text === undefined) return 7;
  const days = Number(text);
  if (text.trim() === "" || !Number.isFinite(days) || days < 0) throw new Error(`REGISTRY_COOLDOWN_DAYS is ${JSON.stringify(text)}, which is not a number of days`);
  return days;
};

export const MIN_RELEASE_AGE_DAYS = cooldownDays();

const DAY_MS = 24 * 60 * 60 * 1000;

export const cutoff = (now = Date.now(), days = MIN_RELEASE_AGE_DAYS) => new Date(now - days * DAY_MS);

export const settled = (publishedAt: string | number | Date, now = Date.now(), days = MIN_RELEASE_AGE_DAYS) => new Date(publishedAt) <= cutoff(now, days);

export function newestSettled(candidates: Candidate[], { now = Date.now(), days = MIN_RELEASE_AGE_DAYS }: Age = {}) {
  const found = candidates
    .filter((candidate) => semver.valid(candidate.version) && !semver.prerelease(candidate.version) && !candidate.yanked && settled(candidate.at, now, days))
    .sort((a, b) => semver.rcompare(a.version, b.version))[0];
  return found?.version ?? null;
}

export function requireNpmCooldown(version: string) {
  if (!semver.gte(version, "11.10.0")) throw new Error(`npm ${version} ignores min-release-age, so the cooldown would not apply to lockfiles; use npm 11.10 or newer`);
}

export async function npmLatest(name: string, options?: Age) {
  const url = `https://registry.npmjs.org/${name.replace("/", "%2F")}`;
  const packument = packumentShape(await getJson(url), url);
  const candidates = Object.entries(packument.time ?? {})
    .filter(([version]) => packument.versions?.[version] && !packument.versions[version].deprecated)
    .map(([version, at]) => ({ version, at }));
  return newestSettled(candidates, options);
}

export const pypiCandidates = (project: ReturnType<typeof pypiProjectShape>): Candidate[] =>
  Object.entries(project.releases ?? {})
    .filter(([, files]) => files.length)
    .map(([version, files]) => ({ version, at: files.map((file) => file.upload_time_iso_8601).sort().at(-1)!, yanked: files.some((file) => file.yanked) }));

export async function pypiLatest(name: string, options?: Age) {
  const url = `https://pypi.org/pypi/${name}/json`;
  return newestSettled(pypiCandidates(pypiProjectShape(await getJson(url), url)), options);
}

export async function pypiPythonRequirement(name: string, version: string) {
  const url = `https://pypi.org/pypi/${name}/${version}/json`;
  return pypiVersionShape(await getJson(url), url).info.requires_python ?? null;
}

export async function githubReleaseLatest(repo: string, { now = Date.now(), days = MIN_RELEASE_AGE_DAYS, filter = () => true }: Age & { filter?: (release: Release) => boolean } = {}) {
  for (let page = 1; ; page++) {
    const releases = releaseShape(await github(`/repos/${repo}/releases?per_page=100&page=${page}`), `${repo} releases`);
    const found = releases
      .filter((release) => !release.draft && !release.prerelease && filter(release) && settled(release.published_at ?? 0, now, days))
      .sort((a, b) => publishedAtOf(b).getTime() - publishedAtOf(a).getTime())[0];
    if (found) return found;
    if (releases.length < 100) return null;
  }
}

// committer dates are set by the pusher, so this bounds accidents and not a hostile upstream; its pins are parsed as data and every move is reviewed in a pull request
export async function githubCommitLatest(repo: string, { now = Date.now(), days = MIN_RELEASE_AGE_DAYS }: Age = {}) {
  const [commit] = commitsShape(await github(`/repos/${repo}/commits?until=${encodeURIComponent(cutoff(now, days).toISOString())}&per_page=1`), `${repo} commits`);
  if (!commit) throw new Error(`${repo} has no commit older than ${days} days`);
  return commit.sha;
}
