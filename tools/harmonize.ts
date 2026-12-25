import { byText } from "./sources/common.ts";

type Language = {
  id: string;
  language_id?: string | undefined;
  file_types?: string[] | undefined;
  globs?: string[] | undefined;
  shebangs?: string[] | undefined;
  injection_regex?: string | undefined;
};
export type Source = (term: string) => { extensions?: string[] | undefined; filenames?: string[] | undefined } | undefined;
export type Hit = { ids: string[]; how: string; candidates?: string[] };
export type Resolve = (term: string, ...sources: Source[]) => Hit;

const squash = (term: unknown) => String(term).toLowerCase().replace(/\s+/g, "");

export const reachable = (language: Language) => Boolean((language.file_types ?? []).length || (language.globs ?? []).length || (language.shebangs ?? []).length);

export function harmonizer(all: Language[]): Resolve {
  const languages = all.filter(reachable);
  const names = new Map(languages.map((language) => [squash(language.id), language.id]));
  const lspNames = new Map<string, string[]>();
  for (const language of languages) {
    const key = squash(language.language_id ?? "");
    if (!key || names.has(key)) continue;
    lspNames.set(key, [...(lspNames.get(key) ?? []), language.id]);
  }
  const owners = new Map<string, string[]>();
  for (const language of languages) {
    for (const type of [...(language.file_types ?? []), ...(language.globs ?? []).filter((glob) => !/[*?[]/.test(glob))]) owners.set(type, [...(owners.get(type) ?? []), language.id]);
  }
  const patterns = languages.filter((language) => language.injection_regex).map((language) => ({ id: language.id, test: new RegExp(`^(?:${language.injection_regex})$`) }));

  const byFiles = (evidence: NonNullable<ReturnType<Source>>) => {
    const scores = new Map<string, number>();
    for (const type of [...(evidence.extensions ?? []), ...(evidence.filenames ?? [])]) {
      for (const id of owners.get(type) ?? []) scores.set(id, (scores.get(id) ?? 0) + 1);
    }
    const best = Math.max(0, ...scores.values());
    return [...scores].filter(([, score]) => score === best).map(([id]) => id).sort(byText);
  };

  return function resolve(term: string, ...sources: Source[]): Hit {
    const parts = String(term).split(".").filter(Boolean);
    if (parts.length > 1) {
      const hits = parts.map((part) => resolve(part, ...sources));
      const ids = [...new Set(hits.flatMap((hit) => hit.ids))].sort(byText);
      return ids.length ? { ids, how: "components" } : { ids, how: "none", candidates: [] };
    }
    const exact = names.get(squash(term));
    if (exact) return { ids: [exact], how: "name" };
    const lsp = lspNames.get(squash(term));
    if (lsp?.length === 1) return { ids: lsp, how: "language_id" };
    const named = patterns.filter(({ test }) => test.test(String(term).toLowerCase())).map(({ id }) => id);
    if (named.length === 1) return { ids: named, how: "injection" };
    const claimed = owners.get(String(term).toLowerCase());
    if (claimed?.length === 1) return { ids: claimed, how: "file_type" };
    for (const source of sources) {
      const evidence = source(term);
      if (!evidence) continue;
      const winners = byFiles(evidence);
      if (winners.length === 1) return { ids: winners, how: "files" };
      if (winners.length > 1) return { ids: [], how: "ambiguous", candidates: winners };
    }
    return { ids: [], how: named.length ? "ambiguous" : "none", candidates: named };
  };
}

export function resolveAll(terms: string[], resolve: Resolve, ...sources: Source[]) {
  const resolved = new Map<string, string[]>();
  const unresolved: { term: string; how: string; candidates: string[] }[] = [];
  for (const term of terms) {
    const hit = resolve(term, ...sources);
    if (hit.ids.length) resolved.set(term, hit.ids);
    else unresolved.push({ term, how: hit.how, candidates: hit.candidates ?? [] });
  }
  return { resolved, unresolved: unresolved.sort((a, b) => byText(a.term, b.term)) };
}

const repoOf = (url = "") => /github\.com\/([^/]+\/[^/#]+?)(?:\.git)?(?:[/#]|$)/i.exec(url)?.[1]!.toLowerCase();

type Registered = { id: string; url?: string | undefined; source?: { repo?: string | undefined } | undefined };

export function grammarResolver(helixGrammars: { name: string; git?: string | undefined }[], registry: Registered[]) {
  const ids = new Set(registry.map((entry) => entry.id));
  const byRepo = new Map<string, string[]>();
  for (const entry of registry) {
    const repo = repoOf(entry.source?.repo ?? entry.url);
    if (repo) byRepo.set(repo, [...(byRepo.get(repo) ?? []), entry.id]);
  }
  const repos = new Map(helixGrammars.map((grammar) => [grammar.name, repoOf(grammar.git)]));
  return (name: string) => {
    if (ids.has(name)) return { id: name, how: "name" };
    const underscored = name.replaceAll("-", "_");
    if (ids.has(underscored)) return { id: underscored, how: "name" };
    const found = byRepo.get(repos.get(name) ?? "");
    if (found?.length === 1) return { id: found[0]!, how: "repository" };
    return undefined;
  };
}
