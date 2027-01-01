import { conformingAll, contentHash, entryRows, getBytes, listOf, record, sha256, thrown } from "../lib.ts";
import { loadLedger } from "../grammars/built.ts";
import { readSources } from "../grammars/lock.ts";
import type { Validation } from "../interfaces/validation.ts";

export function duplicateNames(skills: { id: string; name: string }[]) {
  const owners = Map.groupBy(skills, (skill) => skill.name);
  return [...owners].filter(([, held]) => held.length > 1).map(([name, held]) => `index.yaml: skills ${held.map((skill) => skill.id).join(" and ")} are both named ${name}`);
}

export async function validateSkills({ index, problems, same, online }: Validation & { online: boolean }) {
  const fail = (message: string) => problems.push(message);
  const rows = entryRows("skills");
  const entries = conformingAll("skills/schema.json#skillEntry", rows, problems);
  const skills = conformingAll("skills/schema.json#indexSkill", listOf(index.skills ?? [], "index.yaml skills"), problems);
  if (!entries || !skills) return;
  const grammars = new Set([...readSources().grammars, ...loadLedger()].map((grammar) => grammar.id));
  for (const entry of entries) {
    for (const language of entry.languages ?? []) if (!grammars.has(language)) fail(`skills/${entry.id}.yaml: ${language} is not a grammar of the registry`);
  }
  for (const [at, entry] of entries.entries()) if (rows[at]!.label !== `skills/${entry.id}.yaml`) fail(`${rows[at]!.label}: the file name must be the id`);
  for (const skill of skills) {
    const source = entries.find((entry) => entry.id === skill.id);
    if (!source) {
      fail(`index.yaml: skill ${skill.id} has no entry file`);
      continue;
    }
    const listed = record(skill, skill.id);
    for (const key of ["repo", "path", "ref", "advised", "provider", "categories", "languages"]) same(`index.yaml skill ${skill.id} ${key}`, listed[key], record(source, skill.id)[key]);
    const { files } = skill;
    if (contentHash(files) !== skill.content_hash) fail(`index.yaml: skill ${skill.id} content_hash does not match its files`);
    if (!files.some((file) => file.path === "SKILL.md")) fail(`index.yaml: skill ${skill.id} has no SKILL.md`);
    for (const file of files) {
      if (file.path.startsWith("/") || file.path.split("/").some((part) => part === "" || part === "." || part === "..")) {
        fail(`index.yaml: skill ${skill.id} lists an unusable file path ${file.path}`);
      }
      const expected = `https://raw.githubusercontent.com/${skill.repo}/${skill.commit}/${skill.path}/${file.path}`;
      if (file.url !== expected) fail(`index.yaml: skill ${skill.id} file ${file.path} must be fetched from ${expected}`);
    }
  }
  for (const entry of entries) {
    if (!skills.some((skill) => skill.id === entry.id)) fail(`index.yaml: missing skill ${entry.id}, run npm run track`);
  }
  for (const problem of duplicateNames(skills)) fail(problem);
  if (!online) return;
  for (const skill of skills) {
    for (const file of skill.files) {
      try {
        if (sha256(await getBytes(file.url)) !== file.sha256) fail(`${file.url} does not match its sha256`);
      } catch (error) {
        fail(thrown(error).message!);
      }
    }
  }
}
