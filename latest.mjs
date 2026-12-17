import semver from "semver";
import { getJson, github } from "./lib.mjs";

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

export const settled = (publishedAt, now = Date.now(), days = MIN_RELEASE_AGE_DAYS) => new Date(publishedAt) <= cutoff(now, days);

export function newestSettled(candidates, { now = Date.now(), days = MIN_RELEASE_AGE_DAYS } = {}) {
  const found = candidates
    .filter((candidate) => semver.valid(candidate.version) && !semver.prerelease(candidate.version) && !candidate.yanked && settled(candidate.at, now, days))
    .sort((a, b) => semver.rcompare(a.version, b.version))[0];
  return found?.version ?? null;
}

export function requireNpmCooldown(version) {
  if (!semver.gte(version, "11.10.0")) throw new Error(`npm ${version} ignores min-release-age, so the cooldown would not apply to lockfiles; use npm 11.10 or newer`);
}

export async function npmLatest(name, options) {
  const packument = await getJson(`https://registry.npmjs.org/${name.replace("/", "%2F")}`);
  const candidates = Object.entries(packument.time ?? {})
    .filter(([version]) => packument.versions?.[version] && !packument.versions[version].deprecated)
    .map(([version, at]) => ({ version, at }));
  return newestSettled(candidates, options);
}

export const pypiCandidates = (project) =>
  Object.entries(project.releases ?? {})
    .filter(([, files]) => files.length)
    .map(([version, files]) => ({ version, at: files.map((file) => file.upload_time_iso_8601).sort().at(-1), yanked: files.some((file) => file.yanked) }));

export async function pypiLatest(name, options) {
  return newestSettled(pypiCandidates(await getJson(`https://pypi.org/pypi/${name}/json`)), options);
}

export async function pypiPythonRequirement(name, version) {
  return (await getJson(`https://pypi.org/pypi/${name}/${version}/json`)).info.requires_python ?? null;
}

export async function crateLatest(found, options) {
  return newestSettled(
    (found.versions ?? []).map((entry) => ({ version: entry.num, at: entry.created_at, yanked: entry.yanked })),
    options,
  );
}

export async function githubReleaseLatest(repo, { now = Date.now(), days = MIN_RELEASE_AGE_DAYS, filter = () => true } = {}) {
  const releases = await github(`/repos/${repo}/releases?per_page=100`);
  return (
    releases
      .filter((release) => !release.draft && !release.prerelease && filter(release) && settled(release.published_at, now, days))
      .sort((a, b) => new Date(b.published_at) - new Date(a.published_at))[0] ?? null
  );
}

// committer dates are set by the pusher, so this bounds accidents and not a hostile upstream; its pins are parsed as data and every move is reviewed in a pull request
export async function githubCommitLatest(repo, { now = Date.now(), days = MIN_RELEASE_AGE_DAYS } = {}) {
  const [commit] = await github(`/repos/${repo}/commits?until=${encodeURIComponent(cutoff(now, days).toISOString())}&per_page=1`);
  if (!commit) throw new Error(`${repo} has no commit older than ${days} days`);
  return commit.sha;
}
