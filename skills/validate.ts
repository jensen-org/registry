import { contentHash, getBytes, loadEntries, record, sha256, shape, thrown, type Validation } from "../lib.ts";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const skillsShape = shape({
  elements: {
    properties: { id: text },
    optionalProperties: { repo: text, commit: text, path: text, content_hash: text, files: { elements: { properties: { path: text, url: text, sha256: text }, ...open } } },
    ...open,
  },
});
const sourceShape = shape({ properties: { id: text }, ...open });

export async function validateSkills({ check, index, problems, same, online }: Validation & { online: boolean }) {
  const fail = (message: string) => problems.push(message);
  const entries = loadEntries("skills").map(({ path, entry }) => ({ path, entry: sourceShape(entry, path) }));
  for (const { path, entry } of entries) {
    problems.push(...check("skills", "skillEntry")(entry, path));
    if (path !== `skills/${entry.id}.yaml`) fail(`${path}: the file name must be the id`);
  }
  const skills = skillsShape(index.skills ?? [], "index.yaml skills");
  for (const skill of skills) {
    problems.push(...check("skills", "indexSkill")(skill, `index.yaml skills/${skill.id}`));
    const source = entries.find(({ entry }) => entry.id === skill.id)?.entry;
    if (!source) {
      fail(`index.yaml: skill ${skill.id} has no entry file`);
      continue;
    }
    const listed = record(skill, skill.id);
    for (const key of ["repo", "path", "ref", "advised", "provider"]) same(`index.yaml skill ${skill.id} ${key}`, listed[key], record(source, skill.id)[key]);
    const files = skill.files!;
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
  for (const { entry } of entries) {
    if (!skills.some((skill) => skill.id === entry.id)) fail(`index.yaml: missing skill ${entry.id}, run npm run track`);
  }
  if (!online) return;
  for (const skill of skills) {
    for (const file of skill.files!) {
      try {
        if (sha256(await getBytes(file.url)) !== file.sha256) fail(`${file.url} does not match its sha256`);
      } catch (error) {
        fail(thrown(error).message!);
      }
    }
  }
}
