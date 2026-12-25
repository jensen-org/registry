import { conforming, loadEntries, record } from "../lib.ts";
import type { AgentEntry } from "../types/agents.ts";
import type { Tracking } from "../interfaces/validation.ts";

export function trackAgents({ check, problems }: Tracking) {
  const skillIds = new Set(loadEntries("skills").map(({ path, entry }) => record(entry, path).id));
  const agents: AgentEntry[] = [];
  for (const { path, entry: declared } of loadEntries("agents")) {
    const found = check("agents", "agentEntry")(declared, path);
    problems.push(...found);
    if (found.length) continue;
    const entry = conforming("agents/schema.json#agentEntry", declared, path);
    for (const skill of entry.skills ?? []) {
      if (!skillIds.has(skill)) problems.push(`${path}: skill ${skill} is not in skills/`);
    }
    agents.push({
      id: entry.id,
      name: entry.name,
      summary: entry.summary,
      prompt: entry.prompt,
      trigger: entry.trigger,
      ...(entry.skills?.length ? { skills: entry.skills } : {}),
    });
  }
  return agents;
}
