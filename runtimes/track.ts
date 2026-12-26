import { conforming, loadEntries } from "../lib.ts";
import type { RuntimeEntry } from "../types/runtimes.ts";
import type { Tracking } from "../interfaces/validation.ts";

export function trackRuntimes({ check, problems }: Tracking) {
  const runtimes: RuntimeEntry[] = [];
  for (const { path, entry } of loadEntries("runtimes")) {
    const found = check("runtimes", "runtimeEntry")(entry, path);
    problems.push(...found);
    if (!found.length) runtimes.push(conforming("runtimes/schema.json#runtimeEntry", entry, path));
  }
  return runtimes;
}
