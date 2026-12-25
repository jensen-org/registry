import { githubReleaseLatest } from "../../latest.ts";
import { github, shape } from "../../lib.ts";
import { releasePinSchema } from "../pins.ts";
import { byText } from "./common.ts";
import { releaseDigests } from "./fetch.ts";
import type { LooseReleasePin, ReleasePin } from "../../interfaces/tools.ts";

const SHA256 = /^[0-9a-f]{64}$/;
const FULL_SHA = /^[0-9a-f]{40}$/;
const TARGET = /^(linux|darwin|win|unix)(_[a-z0-9]+)*$/;

const pinShape = shape(releasePinSchema);
const headShape = shape({ properties: { sha: { type: "string" } }, additionalProperties: true });

export function releasePinProblems(releases: Record<string, LooseReleasePin> = {}) {
  const problems: string[] = [];
  for (const [id, pin] of Object.entries(releases)) {
    const at = `tools/upstreams.yaml: releases.${id}`;
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) problems.push(`${at} is not a lowercase package id`);
    if (!/^[\w.-]+\/[\w.-]+$/.test(pin.repo ?? "")) problems.push(`${at} needs a repo as owner/name`);
    if (!pin.tag) problems.push(`${at} needs a release tag`);
    if (!FULL_SHA.test(pin.commit ?? "")) problems.push(`${at} must pin the tag to a full commit sha`);
    if (!pin.description?.trim()) problems.push(`${at} needs a description`);
    if (!pin.bin?.trim()) problems.push(`${at} needs the name of the binary it ships`);
    const assets = Object.entries(pin.assets ?? {});
    if (!assets.length) problems.push(`${at} lists no assets`);
    for (const [target, asset] of assets) {
      if (!TARGET.test(target)) problems.push(`${at}.assets: ${target} is not a Mason target`);
      if (!asset.name) problems.push(`${at}.assets.${target} needs the asset name`);
      if (!SHA256.test(asset.sha256 ?? "")) problems.push(`${at}.assets.${target} needs the sha256 GitHub publishes for it`);
      if (asset.bin !== undefined && (typeof asset.bin !== "string" || !asset.bin || asset.bin.startsWith("/") || asset.bin.split("/").includes(".."))) {
        problems.push(`${at}.assets.${target}.bin must be a relative path inside the archive`);
      }
    }
  }
  return problems;
}

export function releasePackage(id: string, declared: LooseReleasePin) {
  const problems = releasePinProblems({ [id]: declared });
  if (problems.length) throw new Error(problems.join("\n"));
  const pin = pinShape(declared, `releases.${id}`);
  const windows = (target: string) => target === "win" || target.startsWith("win_");
  return {
    id,
    source: "github",
    coordinate: pin.repo,
    version: pin.tag,
    description: pin.description.trim(),
    homepage: `https://github.com/${pin.repo}`,
    bin: { [pin.bin]: { client: "path" } },
    artifacts: Object.entries(pin.assets)
      .sort(([a], [b]) => byText(a, b))
      .map(([target, asset]) => ({
        targets: [target],
        files: [{ name: asset.name, url: `https://github.com/${pin.repo}/releases/download/${pin.tag}/${asset.name}`, sha256: asset.sha256 }],
        bin: { [pin.bin]: asset.bin ?? (windows(target) ? `${pin.bin}.exe` : pin.bin) },
      })),
  };
}

export async function verifyRelease(id: string, pin: ReleasePin) {
  const published = await releaseDigests(pin.repo, pin.tag);
  for (const [target, asset] of Object.entries(pin.assets)) {
    const digest = published.get(asset.name);
    if (!digest) throw new Error(`tools/upstreams.yaml: releases.${id}.assets.${target}: ${pin.repo} ${pin.tag} publishes no sha256 for ${asset.name}`);
    if (digest !== asset.sha256) throw new Error(`tools/upstreams.yaml: releases.${id}.assets.${target}: ${asset.name} is pinned to ${asset.sha256} and GitHub publishes ${digest}`);
  }
  const head = headShape(await github(`/repos/${pin.repo}/commits/${encodeURIComponent(pin.tag)}`), `${pin.repo} ${pin.tag}`);
  if (head.sha !== pin.commit) throw new Error(`tools/upstreams.yaml: releases.${id}: ${pin.repo} ${pin.tag} is at ${head.sha}, pinned to ${pin.commit}`);
}

export async function buildReleasePackages(releases: Record<string, ReleasePin> = {}) {
  const packages: ReturnType<typeof releasePackage>[] = [];
  for (const [id, pin] of Object.entries(releases)) {
    await verifyRelease(id, pin);
    packages.push(releasePackage(id, pin));
  }
  return packages;
}

export async function newestRelease(id: string, pin: ReleasePin): Promise<ReleasePin> {
  const release = await githubReleaseLatest(pin.repo);
  if (!release) throw new Error(`releases.${id}: ${pin.repo} has no release older than the cooldown`);
  const tag = release.tag_name;
  if (tag === pin.tag) return pin;
  const assets: ReleasePin["assets"] = {};
  for (const [target, asset] of Object.entries(pin.assets)) {
    const name = asset.name.replaceAll(pin.tag, tag);
    const found = (release.assets ?? []).find((candidate) => candidate.name === name);
    if (!found) throw new Error(`releases.${id}: ${pin.repo} ${tag} has no asset ${name} for ${target}`);
    if (!found.digest?.startsWith("sha256:")) throw new Error(`releases.${id}: ${pin.repo} ${tag} publishes no sha256 for ${name}`);
    assets[target] = { name, sha256: found.digest.slice("sha256:".length), ...(asset.bin ? { bin: asset.bin.replaceAll(pin.tag, tag) } : {}) };
  }
  const head = headShape(await github(`/repos/${pin.repo}/commits/${encodeURIComponent(tag)}`), `${pin.repo} ${tag}`);
  return { repo: pin.repo, tag, commit: head.sha, description: pin.description, bin: pin.bin, assets };
}
