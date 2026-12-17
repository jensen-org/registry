import { byText } from "./sources/common.mjs";

export function rankServers(serverIds, languages) {
  const known = new Set(serverIds);
  const after = new Map(serverIds.map((id) => [id, new Set()]));
  for (const language of languages) {
    const listed = (language.servers ?? []).filter((id) => known.has(id));
    listed.forEach((first, index) => listed.slice(index + 1).forEach((second) => after.get(first).add(second)));
  }
  const depth = new Map(serverIds.map((id) => [id, 0]));
  const waiting = new Map(serverIds.map((id) => [id, 0]));
  for (const targets of after.values()) for (const id of targets) waiting.set(id, waiting.get(id) + 1);
  const queue = serverIds.filter((id) => !waiting.get(id)).sort(byText);
  let settled = 0;
  while (queue.length) {
    const id = queue.shift();
    settled += 1;
    for (const next of after.get(id)) {
      depth.set(next, Math.max(depth.get(next), depth.get(id) + 1));
      waiting.set(next, waiting.get(next) - 1);
      if (!waiting.get(next)) queue.push(next);
    }
  }
  if (settled !== serverIds.length) throw new Error(`Helix language-servers lists order servers in a cycle: ${serverIds.filter((id) => waiting.get(id)).sort(byText).join(", ")}`);
  return new Map([...depth].map(([id, level]) => [id, 0 - level || 0]));
}

const repoOf = (url) => /github\.com\/([^/]+\/[^/#]+?)(?:\.git)?(?:[/#]|$)/i.exec(url)?.[1].toLowerCase();

export function grammarResolver(helixGrammars, registry) {
  const ids = new Set(registry.map((entry) => entry.id));
  const byRepo = new Map();
  for (const entry of registry) {
    const repo = repoOf(entry.source?.repo ?? entry.url);
    if (repo) byRepo.set(repo, [...(byRepo.get(repo) ?? []), entry.id]);
  }
  const repos = new Map(helixGrammars.map((grammar) => [grammar.name, repoOf(grammar.git)]));
  return (name) => {
    if (ids.has(name)) return { id: name, how: "name" };
    const found = byRepo.get(repos.get(name));
    if (found?.length === 1) return { id: found[0], how: "repository" };
    return undefined;
  };
}
