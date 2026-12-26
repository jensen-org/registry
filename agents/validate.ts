import { loadEntries, record, shape } from "../lib.ts";
import { trackAgents } from "./track.ts";
import type { Validation } from "../interfaces/validation.ts";

const itemsShape = shape({ elements: { properties: {}, additionalProperties: true } });

export function validateAgents({ check, index, problems, same }: Validation) {
  for (const { path, entry } of loadEntries("agents")) if (path !== `agents/${String(record(entry, path).id)}.yaml`) problems.push(`${path}: the file name must be the id`);
  for (const item of itemsShape(index.agents ?? [], "index.yaml agents")) problems.push(...check("agents", "indexAgent")(item, `index.yaml agents/${String(item.id)}`));
  same("index.yaml agents", index.agents, trackAgents({ check, problems }));
}
