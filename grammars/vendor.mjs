//! Hosts the highlights, indents and folds queries of each grammar, flattened from one pinned vendor tree per kind, and reports the capture names no vocabulary key matches.

import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ROOT, sha256 } from "../lib.mjs";
import { flattenedQuery } from "../tools/sources/editorqueries.mjs";
import { queryPath, queryUrl, writeQuery } from "./queries.mjs";

export const VENDOR_OF = { highlights: "helix", indents: "helix", folds: "nvimts" };
export const VENDOR_NAMES = Object.keys(VENDOR_OF);
const THEMES_FILE = "book/src/themes.md";
const SKIPPED = /^(_|local\.)/;

export function helixScopes(markdown) {
  const scopes = new Set();
  const stack = [];
  for (const line of markdown.split("\n")) {
    const match = /^(\s*)- `([^`]+)`/.exec(line);
    if (!match) continue;
    const depth = match[1].length / 2;
    stack.length = depth;
    stack[depth] = match[2];
    scopes.add(stack.slice(0, depth + 1).join("."));
    for (const extra of line.matchAll(/, `([^`]+)`/g)) scopes.add([...stack.slice(0, depth), extra[1]].join("."));
  }
  return scopes;
}

export function unresolvedCaptures(text, scopes) {
  const names = new Set([...text.matchAll(/@([A-Za-z_][\w.-]*)/g)].map((match) => match[1]).filter((name) => !SKIPPED.test(name)));
  return [...names].filter((name) => !name.split(".").some((_, index, parts) => scopes.has(parts.slice(0, parts.length - index).join(".")))).sort();
}

export function helixLanguageFor(grammarId, filetypes, hasQuery) {
  const owners = filetypes.filter((entry) => entry.grammar === grammarId).map((entry) => entry.id);
  if (owners.includes(grammarId)) return { id: grammarId };
  const withQuery = owners.filter(hasQuery);
  if (withQuery.length === 1) return { id: withQuery[0] };
  return withQuery.length > 1 ? { ambiguous: withQuery } : {};
}

export function vendorEntries({ grammar, filetypes, trees, pins, scopes, gaps, report }) {
  const entries = [];
  for (const name of VENDOR_NAMES) {
    const vendor = VENDOR_OF[name];
    const files = trees[vendor];
    const language = vendor === "helix" ? helixLanguageFor(grammar.id, filetypes, (id) => files.has(`runtime/queries/${id}/${name}.scm`)) : { id: grammar.id };
    if (language.ambiguous) gaps.push(`${grammar.id}: ${name} exists for ${language.ambiguous.join(", ")} in ${vendor}, none is named like the grammar`);
    const found = language.id ? flattenedQuery(files, language.id, name) : undefined;
    const path = join(ROOT, queryPath(grammar, name));
    if (!found) {
      if (existsSync(path)) rmSync(path);
      continue;
    }
    gaps.push(...found.missing.map((line) => `${grammar.id}: ${line}`));
    writeQuery(grammar, name, found.text);
    if (name === "highlights") for (const capture of unresolvedCaptures(found.text, scopes)) (report.captures[capture] ??= []).push(grammar.id);
    report.counts[name] = (report.counts[name] ?? 0) + 1;
    entries.push({ name, url: queryUrl(grammar, name), path: queryPath(grammar, name), sha256: sha256(Buffer.from(found.text)), vendor: { repo: pins[vendor].repo, revision: pins[vendor].sha, paths: found.paths } });
  }
  return entries;
}

export const scopesOf = (helixFiles) => {
  const bytes = helixFiles.get(THEMES_FILE);
  if (!bytes) throw new Error(`the pinned Helix tree has no ${THEMES_FILE}, so capture names cannot be checked`);
  return helixScopes(bytes.toString("utf8"));
};
