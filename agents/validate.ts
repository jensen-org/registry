import { loadEntries } from "../lib.ts";
import { trackAgents } from "./track.ts";

export function validateAgents({ check, index, problems, same }) {
  for (const { path, entry } of loadEntries("agents")) if (path !== `agents/${entry.id}.yaml`) problems.push(`${path}: the file name must be the id`);
  for (const item of index.agents ?? []) problems.push(...check("agents", "indexAgent")(item, `index.yaml agents/${item.id}`));
  same("index.yaml agents", index.agents, trackAgents({ check, problems }));
}
