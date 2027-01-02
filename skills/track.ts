import { parse } from "yaml";
import { conforming, contentHash, getBytes, github, isRecord, loadEntries, sha256, shape } from "../lib.ts";
import type { IndexSkill, SkillEntry } from "../types/skills.ts";
import type { Parse } from "../interfaces/validation.ts";
import type { Tracking } from "../interfaces/validation.ts";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const fileShape = { properties: { path: text, url: text, sha256: text, size: { type: "uint32" } }, ...open } as const;
const licenseShape = shape({ optionalProperties: { license: { nullable: true, optionalProperties: { spdx_id: { type: "string", nullable: true } }, ...open } }, ...open });
const commitShape = shape({ properties: { sha: text }, ...open });
const treeShape = shape({ properties: { truncated: { type: "boolean" }, tree: { elements: { properties: { type: text, path: text }, ...open } } }, ...open });
const previousShape: Parse<(Pick<IndexSkill, "id"> & Partial<IndexSkill>)[]> = shape({ elements: { properties: { id: text }, optionalProperties: { commit: text, name: text, description: text, files: { elements: fileShape } }, ...open } });
type Previous = Partial<IndexSkill>;

function frontmatter(text: string): unknown {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) throw new Error("SKILL.md has no frontmatter");
  return parse(match[1]!);
}

const licenseCache = new Map<string, string | null>();
async function repoLicense(repo: string) {
  if (!licenseCache.has(repo)) {
    const info = licenseShape(await github(`/repos/${repo}`), `${repo} repository`);
    licenseCache.set(repo, info.license?.spdx_id ?? null);
  }
  return licenseCache.get(repo);
}

async function trackSkill(entry: SkillEntry, previous: Previous | undefined) {
  const { sha: commit } = commitShape(await github(`/repos/${entry.repo}/commits/${encodeURIComponent(entry.ref)}`), `${entry.repo} commit`);
  let files: NonNullable<Previous["files"]>;
  let name: string;
  let description: string;
  if (previous?.commit === commit) {
    files = previous.files!;
    name = previous.name!;
    description = previous.description!;
  } else {
    const tree = treeShape(await github(`/repos/${entry.repo}/git/trees/${commit}?recursive=1`), `${entry.repo} tree`);
    if (tree.truncated) throw new Error(`${entry.repo} tree is truncated`);
    const prefix = `${entry.path}/`;
    const blobs = tree.tree.filter((node) => node.type === "blob" && node.path.startsWith(prefix));
    if (!blobs.some((node) => node.path === `${prefix}SKILL.md`)) {
      throw new Error(`${entry.repo}/${entry.path} has no SKILL.md at ${commit}`);
    }
    files = [];
    let skillText = "";
    for (const blob of blobs) {
      const url = `https://raw.githubusercontent.com/${entry.repo}/${commit}/${blob.path}`;
      const bytes = await getBytes(url);
      const rel = blob.path.slice(prefix.length);
      files.push({ path: rel, url, sha256: sha256(bytes), size: bytes.length });
      if (rel === "SKILL.md") skillText = bytes.toString("utf8");
    }
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    const meta = frontmatter(skillText);
    const required = (field: string) => {
      const value = isRecord(meta) ? meta[field] : undefined;
      if (typeof value !== "string" || !value.trim()) throw new Error(`${entry.repo}/${entry.path}/SKILL.md at ${commit} has no ${field} in its frontmatter`);
      return value;
    };
    name = required("name");
    description = required("description");
  }
  const license = entry.license ?? (await repoLicense(entry.repo));
  if (!license || license === "NOASSERTION") throw new Error(`${entry.repo}/${entry.path} declares no licence`);
  return {
    id: entry.id,
    name,
    description,
    ...(entry.provider ? { provider: entry.provider } : {}),
    license,
    advised: entry.advised,
    categories: entry.categories,
    ...(entry.languages ? { languages: entry.languages } : {}),
    repo: entry.repo,
    path: entry.path,
    ref: entry.ref,
    commit,
    content_hash: contentHash(files),
    files,
  };
}

export async function trackSkills({ check, previous, problems }: Tracking & { previous: Record<string, unknown> }) {
  const known = previousShape(previous.skills ?? [], "index.yaml skills");
  const skills: Awaited<ReturnType<typeof trackSkill>>[] = [];
  for (const { path, entry: declared } of loadEntries("skills")) {
    problems.push(...check("skills", "skillEntry")(declared, path));
    if (problems.length) continue;
    const entry = conforming("skills/schema.json#skillEntry", declared, path);
    skills.push(await trackSkill(entry, known.find((skill) => skill.id === entry.id)));
  }
  return skills;
}
