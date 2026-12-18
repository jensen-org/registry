//! Hosts the highlights, indents and folds queries of each grammar from the pinned vendor trees, for highlights then from the grammar repository itself, keeps a highlights query only when it compiles against the grammar's wasm, and reports the capture names no vocabulary key matches.

import { rmSync } from "node:fs";
import { sha256 } from "../lib.mjs";
import { flattenedQuery } from "../tools/sources/editorqueries.mjs";
import { defaultIo, hostedFile, queryPath, writeQuery } from "./queries.mjs";

const OWN = "grammar";
export const VENDOR_OF = { highlights: ["helix", "nvimts", OWN], indents: ["helix"], folds: ["nvimts"] };
export const VENDOR_NAMES = Object.keys(VENDOR_OF);
const THEMES_FILE = "book/src/themes.md";
const INHERITS = /^;\s*inherits:/m;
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

export const ownHighlights = async ({ grammar, source, gaps, io }) => {
  const config = await io.raw(source.repo, source.revision, "tree-sitter.json");
  const declared = config ? (JSON.parse(config.toString("utf8")).grammars ?? []) : [];
  const entry = declared.find((candidate) => candidate.name === grammar.id) ?? (declared.length === 1 ? declared[0] : undefined);
  const listed = entry?.highlights ? [entry.highlights].flat() : [source.location && `${source.location}/queries/highlights.scm`, "queries/highlights.scm"].filter(Boolean);
  const files = [];
  for (const listedPath of listed) {
    const inGrammarDir = entry?.highlights && entry.path ? `${entry.path}/${listedPath}` : null;
    let path = listedPath;
    let bytes = await io.raw(source.repo, source.revision, path);
    if (bytes === null && inGrammarDir) {
      bytes = await io.raw(source.repo, source.revision, inGrammarDir);
      if (bytes !== null) {
        path = inGrammarDir;
        gaps.push(`${grammar.id}: tree-sitter.json in ${source.repo} lists ${listedPath}, which exists only inside the grammar folder ${entry.path}, and the tree-sitter CLI resolves it from the repository root`);
      }
    }
    if (bytes !== null) files.push({ path, text: bytes.toString("utf8") });
    else if (entry?.highlights) gaps.push(`${grammar.id}: tree-sitter.json in ${source.repo} lists ${listedPath}, which the repository does not hold at ${source.revision}`);
    if (files.length && !entry?.highlights) break;
  }
  const text = files.map((file) => file.text.trim()).filter(Boolean).join("\n\n");
  if (INHERITS.test(text)) gaps.push(`${grammar.id}: the highlights of ${source.repo} inherit from another language, which only Helix and nvim-treesitter trees resolve`);
  return text ? { text: `${text}\n`, paths: files.map((file) => file.path), missing: [] } : undefined;
};

export async function vendorEntries({ grammar, source, filetypes, trees, pins, scopes, gaps, report, compile, io = defaultIo }) {
  const entries = [];
  let unavailable;
  for (const name of VENDOR_NAMES) {
    const rejected = [];
    let chosen;
    for (const candidate of VENDOR_OF[name]) {
      let found;
      if (candidate === OWN) found = await ownHighlights({ grammar, source, gaps, io });
      else {
        const files = trees[candidate];
        const language = candidate === "helix" ? helixLanguageFor(grammar.id, filetypes, (id) => files.has(`runtime/queries/${id}/${name}.scm`)) : { id: grammar.id };
        if (language.ambiguous) gaps.push(`${grammar.id}: ${name} exists for ${language.ambiguous.join(", ")} in ${candidate}, none is named like the grammar`);
        found = language.id ? flattenedQuery(files, language.id, name) : undefined;
      }
      const error = found && name === "highlights" && compile ? await compile(found.text) : null;
      if (error) {
        rejected.push(`${candidate}: ${error}`);
        gaps.push(`${grammar.id}: the ${name} query of ${candidate} does not compile against the wasm, ${error}`);
      } else if (found) {
        chosen = { found, vendor: candidate === OWN ? { repo: source.repo, revision: source.revision } : { repo: pins[candidate].repo, revision: pins[candidate].sha } };
        break;
      }
    }
    if (!chosen) {
      rmSync(hostedFile(queryPath(grammar, name)), { force: true });
      if (name === "highlights" && rejected.length) unavailable = [{ name, cause: "invalid_upstream_query", detail: `every highlights query found for the grammar ${grammar.id} fails to compile against its wasm: ${rejected.join("; ")}` }];
      continue;
    }
    const { found, vendor } = chosen;
    gaps.push(...found.missing.map((line) => `${grammar.id}: ${line}`));
    writeQuery(grammar, name, found.text);
    if (name === "highlights") for (const capture of unresolvedCaptures(found.text, scopes)) (report.captures[capture] ??= []).push(grammar.id);
    report.counts[name] = (report.counts[name] ?? 0) + 1;
    entries.push({ name, path: queryPath(grammar, name), sha256: sha256(Buffer.from(found.text)), vendor: { ...vendor, paths: found.paths } });
  }
  return { entries, unavailable };
}

export function withUnavailable(entry) {
  const { unavailable = [], ...rest } = entry;
  const hasHighlights = rest.queries.some((query) => query.name === "highlights");
  const noHighlights = !hasHighlights && !unavailable.some((item) => item.name === "highlights");
  const all = [...unavailable.filter((item) => !(hasHighlights && item.name === "highlights")), ...(noHighlights ? [{ name: "highlights", cause: "no_upstream_query", detail: `none of ${VENDOR_OF.highlights.join(", ")} publishes a highlights query for the grammar ${rest.id}` }] : [])];
  return all.length ? { ...rest, unavailable: all } : rest;
}

export const scopesOf = (helixFiles) => {
  const bytes = helixFiles.get(THEMES_FILE);
  if (!bytes) throw new Error(`the pinned Helix tree has no ${THEMES_FILE}, so capture names cannot be checked`);
  return helixScopes(bytes.toString("utf8"));
};
