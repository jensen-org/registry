//! Refreshes each pinned skill on its own, keeping the pin of any skill that cannot safely move.

import { parse } from "yaml";
import { conforming, contentHash, describeError, getBytes, github, isRecord, loadEntries, schemaCheck, sha256, shape } from "../lib.ts";
import type { IndexSkill, SkillEntry } from "../types/skills.ts";
import { rawUrl, usablePath } from "./paths.ts";
import { scanSkill, type Files, type Scan } from "./scan.ts";

const COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const FILE_LIMIT = 2 * 1024 * 1024;
const SKILL_LIMIT = 16 * 1024 * 1024;
const PROBE: Files = [{ path: "SKILL.md", bytes: Buffer.from("---\nname: probe\ndescription: probe\n---\n") }];
const oneLine = (reason: string) => reason.replaceAll(/\s+/g, " ").slice(0, 500);
const SCRIPT = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|rb|ps1|pl)$/;

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const licenseShape = shape({ optionalProperties: { license: { nullable: true, optionalProperties: { spdx_id: { type: "string", nullable: true } }, ...open } }, ...open });
const commitsShape = shape({ elements: { properties: { sha: text }, ...open } });
const compareShape = shape({ properties: { status: text }, ...open });
const treeShape = shape({ properties: { truncated: { type: "boolean" }, tree: { elements: { properties: { type: text, path: text }, optionalProperties: { size: { type: "uint32" } }, ...open } } }, ...open });

interface Candidate {
  entry: SkillEntry;
  previous: IndexSkill | undefined;
  skill: IndexSkill;
  files: Files;
  upstreamLicense: string | null;
}

async function upstreamLicense(repo: string) {
  return licenseShape(await github(`/repos/${repo}`), `${repo} repository`).license?.spdx_id ?? null;
}

function licensed(entry: SkillEntry, upstream: string | null) {
  const license = entry.license ?? upstream;
  if (!license || license === "NOASSERTION") throw new Error(`${entry.repo}/${entry.path} declares no licence`);
  return license;
}

function frontmatter(source: string, where: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source);
  const meta: unknown = match && parse(match[1]!);
  return (field: string) => {
    const value = isRecord(meta) ? meta[field] : undefined;
    if (typeof value !== "string" || !value.trim()) throw new Error(`${where} has no ${field} in its frontmatter`);
    return value;
  };
}

async function download(repo: string, commit: string, path: string) {
  const tree = treeShape(await github(`/repos/${repo}/git/trees/${commit}?recursive=1`), `${repo} tree`);
  if (tree.truncated) throw new Error(`${repo} tree is truncated`);
  const prefix = `${path}/`;
  const blobs = tree.tree.filter((node) => node.type === "blob" && node.path.startsWith(prefix));
  if (!blobs.some((node) => node.path === `${prefix}SKILL.md`)) throw new Error(`${repo}/${path} has no SKILL.md at ${commit}`);
  let total = 0;
  for (const blob of blobs) {
    const size = blob.size ?? Number.POSITIVE_INFINITY;
    total += size;
    if (!usablePath(blob.path.slice(prefix.length))) throw new Error(`${repo}/${blob.path} is not a usable file path`);
    if (size > FILE_LIMIT) throw new Error(`${repo}/${blob.path} is larger than ${FILE_LIMIT} bytes`);
  }
  if (total > SKILL_LIMIT) throw new Error(`${repo}/${path} is larger than ${SKILL_LIMIT} bytes`);
  const files: Files = [];
  for (const blob of blobs) {
    const bytes = await getBytes(rawUrl(repo, commit, blob.path));
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (error) {
      throw new Error(`${repo}/${blob.path} is not text, which Jensen cannot deliver`, { cause: error });
    }
    files.push({ path: blob.path.slice(prefix.length), bytes });
  }
  return files.sort((a, b) => (a.path < b.path ? -1 : 1));
}

const metadata = (entry: SkillEntry, license: string) => ({
  ...(entry.provider ? { provider: entry.provider } : {}),
  license,
  advised: entry.advised,
  categories: entry.categories,
  ...(entry.languages ? { languages: entry.languages } : {}),
  repo: entry.repo,
  path: entry.path,
  ref: entry.ref,
});

const sameSource = (entry: SkillEntry, previous: IndexSkill) => previous.repo === entry.repo && previous.path === entry.path && previous.ref === entry.ref;

const relisted = (entry: SkillEntry, previous: IndexSkill, license = entry.license ?? previous.license): IndexSkill => ({
  id: entry.id,
  name: previous.name,
  description: previous.description,
  ...metadata(entry, license),
  commit: previous.commit,
  content_hash: previous.content_hash,
  files: previous.files,
});

async function relation(repo: string, base: string, head: string) {
  return compareShape(await github(`/repos/${repo}/compare/${base}...${encodeURIComponent(head)}?per_page=1`), `${repo} compare`).status;
}

async function candidate(entry: SkillEntry, previous: IndexSkill | undefined, until: string): Promise<Candidate | null> {
  const pinned = previous && sameSource(entry, previous) ? previous : undefined;
  const query = new URLSearchParams({ sha: entry.ref, path: entry.path, until, per_page: "1" });
  const [latest] = commitsShape(await github(`/repos/${entry.repo}/commits?${query}`), `${entry.repo} commits`);
  if (!latest) {
    if (pinned) return null;
    throw new Error(`${entry.repo}/${entry.path} has no commit older than 7 days`);
  }
  const commit = latest.sha;
  if (pinned) {
    if (pinned.commit === commit) return null;
    const status = await relation(entry.repo, pinned.commit, commit);
    if (status === "behind" || status === "identical") return null;
    if (status !== "ahead" && !["ahead", "identical"].includes(await relation(entry.repo, pinned.commit, entry.ref))) {
      throw new Error(`${entry.repo} ${entry.ref} was rewritten, it no longer contains the pinned ${pinned.commit}`);
    }
  }
  const files = await download(entry.repo, commit, entry.path);
  const listed = files.map((file) => ({ path: file.path, url: rawUrl(entry.repo, commit, `${entry.path}/${file.path}`), sha256: sha256(file.bytes), size: file.bytes.length }));
  const hash = contentHash(listed);
  if (pinned?.content_hash === hash) return null;
  const read = frontmatter(new TextDecoder().decode(files.find((file) => file.path === "SKILL.md")!.bytes), `${entry.repo}/${entry.path}/SKILL.md at ${commit}`);
  const upstream = await upstreamLicense(entry.repo);
  const skill: IndexSkill = { id: entry.id, name: read("name"), description: read("description"), ...metadata(entry, licensed(entry, upstream)), commit, content_hash: hash, files: listed };
  const problems = schemaCheck("skills/schema.json", "indexSkill")(skill, entry.id);
  if (problems.length) throw new Error(problems.join("; "));
  return { entry, previous, skill, files, upstreamLicense: upstream };
}

async function pinnedFiles(skill: IndexSkill): Promise<Files> {
  const files: Files = [];
  for (const file of skill.files) files.push({ path: file.path, bytes: await getBytes(file.url) });
  return files;
}

function moveLines({ entry, previous, skill, upstreamLicense: upstream }: Candidate) {
  if (!previous) return [`- **${skill.id}** is new, from https://github.com/${entry.repo}/tree/${skill.commit}/${entry.path}`];
  const before = new Set(previous.files.map((file) => file.path));
  const added = skill.files.map((file) => file.path).filter((path) => !before.has(path));
  const digests = new Set(previous.files.map((file) => file.sha256));
  const scripts = skill.files.filter((file) => SCRIPT.test(file.path) && !digests.has(file.sha256)).map((file) => file.path);
  return [
    `- **${skill.id}** https://github.com/${entry.repo}/compare/${previous.commit}...${skill.commit}`,
    ...(added.length ? [`  - new files: ${added.join(", ")}`] : []),
    ...(scripts.length ? [`  - new or changed scripts: ${scripts.join(", ")}`] : []),
    ...(previous.license !== skill.license ? [`  - licence changed from ${previous.license} to ${skill.license}`] : []),
    ...(upstream !== skill.license ? [`  - the repository declares ${upstream ?? "no licence"}, the entry says ${skill.license}`] : []),
  ];
}

export async function trackSkills(known: unknown[], { scan = scanSkill, now = Date.now(), entries = loadEntries("skills") }: { scan?: Scan; now?: number; entries?: { path: string; entry: unknown }[] } = {}) {
  await github("/rate_limit");
  await scan(PROBE);
  const previous = new Map(known.map((item) => conforming("skills/schema.json#indexSkill", item, "index.yaml skills")).map((skill) => [skill.id, skill]));
  const until = new Date(now - COOLDOWN_MS).toISOString();
  const kept: string[] = [];
  const fatal: string[] = [];
  const results = new Map<string, IndexSkill>();
  const moves: Candidate[] = [];
  const failed: { entry: SkillEntry; reason: string }[] = [];

  for (const { path, entry: declared } of entries) {
    const invalid = schemaCheck("skills/schema.json", "skillEntry")(declared, path);
    if (invalid.length) {
      fatal.push(...invalid);
      continue;
    }
    const entry = conforming("skills/schema.json#skillEntry", declared, path);
    try {
      const move = await candidate(entry, previous.get(entry.id), until);
      if (move) moves.push(move);
      else results.set(entry.id, relisted(entry, previous.get(entry.id)!));
    } catch (error) {
      failed.push({ entry, reason: describeError(error) });
    }
  }
  if (failed.length && failed.length === entries.length) throw new Error(`every skill failed, which is not an upstream problem:\n${failed.map(({ entry, reason }) => `${entry.id}: ${reason}`).join("\n")}`);

  const moved: string[] = [];
  const names = new Map([...results.values(), ...previous.values()].map((skill) => [skill.name, skill.id]));
  for (const move of moves) {
    const { id } = move.entry;
    try {
      const accepted = new Set(move.previous ? await scan(await pinnedFiles(move.previous)) : []);
      const added = (await scan(move.files)).filter((finding) => !accepted.has(finding));
      const owner = names.get(move.skill.name);
      if (added.length) failed.push({ entry: move.entry, reason: `the security scanner found: ${added.join("; ")}` });
      else if (owner && owner !== id) failed.push({ entry: move.entry, reason: `its name ${move.skill.name} is already used by ${owner}` });
      else {
        names.set(move.skill.name, id);
        results.set(id, move.skill);
        moved.push(...moveLines(move));
      }
    } catch (error) {
      failed.push({ entry: move.entry, reason: `it could not be scanned: ${describeError(error)}` });
    }
  }
  for (const { entry, reason } of failed) {
    const pinned = previous.get(entry.id);
    if (pinned && sameSource(entry, pinned)) {
      results.set(entry.id, relisted(entry, pinned));
      kept.push(`- **${entry.id}** ${oneLine(reason)}`);
    } else fatal.push(`${entry.id}: ${oneLine(reason)}`);
  }
  if (fatal.length) throw new Error(fatal.join("\n"));

  const removed = [...previous.keys()].filter((id) => !results.has(id)).map((id) => `- **${id}** has no entry file any more`);
  const section = (title: string, lines: string[]) => (lines.length ? [`### ${title}`, ...lines, ""] : []);
  const report = [...section("Moved", moved), ...section("Kept at the pinned version", kept), ...section("Removed", removed)];
  return {
    skills: entries.flatMap(({ entry }) => results.get(String(isRecord(entry) ? entry.id : "")) ?? []),
    kept,
    report: report.length ? report.join("\n") : "No skill changed.",
  };
}
