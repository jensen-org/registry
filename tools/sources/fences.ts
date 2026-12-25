//! Builds the table of lowercase Markdown fence names per language from ids, language ids, aliases and the names Linguist joins to a language, and refuses a name that two languages claim.

import { byText } from "./common.ts";
import type { Resolve, TermSource as Source } from "../../interfaces/sources.ts";

export const FENCE_JOINS = ["name", "language_id", "injection", "file_type"];
export const PROBES = ["c++", "csharp", "cs", "console", "patch", "docker", "js", "ts", "py", "sh", "yml", "rs", "golang", "objc", "tsx", "jsx"];

export function linguistFenceNames(terms: { name: string; names: string[] }[], resolve: Resolve, evidence: Source[]) {
  const joined = new Map<string, string[]>();
  const unresolved: string[] = [];
  for (const { name, names } of terms) {
    const { ids, how } = resolve(name, ...evidence);
    if (ids.length !== 1 || !FENCE_JOINS.includes(how)) {
      unresolved.push(name);
      continue;
    }
    joined.set(ids[0]!, [...(joined.get(ids[0]!) ?? []), ...names]);
  }
  return { joined, unresolved: unresolved.sort(byText) };
}

type Language = { id: string; language_id: string; aliases?: string[] | undefined };

export function fenceTable(languages: Language[], joined: Map<string, string[]>) {
  const own = new Map<string, string[]>();
  for (const language of languages) for (const name of [language.id, language.language_id].map((entry) => entry.toLowerCase())) own.set(name, [...new Set([...(own.get(name) ?? []), language.id])]);
  const shadowed: string[] = [];
  const names = new Map<string, string[]>();
  const owners = new Map<string, string[]>();
  for (const language of languages) {
    const claimed = [language.id, language.language_id, ...(language.aliases ?? []), ...(joined.get(language.id) ?? [])].map((name) => name.toLowerCase()).filter((name) => !/\s/.test(name));
    const kept = [...new Set(claimed)].filter((name) => {
      const holders = own.get(name);
      if (!holders || holders.includes(language.id)) return true;
      shadowed.push(`${name}: ${language.id} yields to the id of ${holders.join(", ")}`);
      return false;
    });
    names.set(language.id, kept.sort(byText));
    for (const name of kept) owners.set(name, [...(owners.get(name) ?? []), language.id]);
  }
  const collisions = [...owners].filter(([, ids]) => new Set(ids).size > 1).map(([name, ids]) => `${name}: ${[...new Set(ids)].sort(byText).join(", ")}`).sort(byText);
  return { names, collisions, shadowed: shadowed.sort(byText), owners };
}
