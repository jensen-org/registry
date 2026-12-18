//! Gives every grammar that no Helix language uses a language record, joined to the Linguist or VS Code language that names it, and reports each grammar it cannot place with the reason.

import { pMap } from "../../lib.mjs";
import { parse } from "yaml";
import { byText } from "./common.mjs";

const normalize = (term) => String(term).toLowerCase().replace(/[^a-z0-9+#]/g, "");
const bare = (extension) => extension.replace(/^\./, "");

export function linguistCatalog(text) {
  return Object.entries(parse(text)).map(([name, language]) => ({
    name,
    terms: [name, ...(language.aliases ?? [])],
    extensions: (language.extensions ?? []).map(bare),
    filenames: language.filenames ?? [],
    interpreters: language.interpreters ?? [],
  }));
}

export const vscodeCatalog = (languages) =>
  languages.map((language) => ({ name: language.id, terms: [language.id, ...language.aliases], extensions: language.extensions, filenames: language.filenames, interpreters: [] }));

export async function treeSitterCatalog({ grammars, raw }) {
  const entries = await pMap(
    grammars,
    async ({ id, source }) => {
      const bytes = await raw(source.repo, source.revision, "tree-sitter.json");
      const declared = bytes ? (JSON.parse(bytes.toString("utf8")).grammars ?? []) : [];
      const own = declared.find((candidate) => candidate.name === id);
      return own ? { name: own.name, terms: [own.name], extensions: (own["file-types"] ?? []).map(bare), filenames: [], interpreters: [] } : null;
    },
    { concurrency: 8 },
  );
  return entries.filter(Boolean);
}

const claimedKeys = (languages) => new Map(languages.flatMap((language) => [...(language.file_types ?? []), ...(language.globs ?? [])].map((key) => [key, language.id])));

export function joinGrammars({ grammarIds, languages, catalogs }) {
  const taken = new Set(languages.flatMap((language) => [language.id, language.language_id]));
  const claimed = claimedKeys(languages);
  const shebangs = new Set(languages.flatMap((language) => language.shebangs ?? []));
  const indexes = catalogs.map(({ source, entries }) => {
    const index = new Map();
    for (const entry of entries) for (const term of new Set(entry.terms.map(normalize))) index.set(term, [...(index.get(term) ?? []), entry]);
    return { source, index };
  });
  const linguistOwners = new Map();
  for (const { source, entries } of catalogs) {
    if (source !== "Linguist") continue;
    for (const entry of entries) for (const key of [...entry.extensions, ...entry.filenames]) linguistOwners.set(key, new Set([...(linguistOwners.get(key) ?? []), normalize(entry.name)]));
  }
  const sharedWithAnother = (key, entry) => [...(linguistOwners.get(key) ?? [])].some((name) => name !== normalize(entry.name));
  const ownersOf = (keys) => [...new Set(keys.filter((key) => claimed.has(key)).map((key) => claimed.get(key)))].sort(byText);
  const joined = [];
  const unjoined = [];
  for (const id of [...grammarIds].sort(byText)) {
    const reasons = [];
    const classes = [];
    let record;
    for (const { source, index } of indexes) {
      const named = [...new Set(index.get(normalize(id)) ?? [])];
      if (named.length === 0) continue;
      if (named.length > 1) {
        reasons.push(`${source} names ${named.map((entry) => entry.name).join(", ")} alike`);
        continue;
      }
      const [entry] = named;
      const all = [...new Set([...entry.extensions, ...entry.filenames])];
      const partlyServed = all.filter((key) => claimed.has(key));
      if (normalize(entry.name) !== normalize(id) && partlyServed.length) {
        reasons.push(`${source} ${entry.name} names the grammar only as an alias and ${partlyServed.length} of its keys belong to ${[...new Set(partlyServed.map((key) => claimed.get(key)))].sort(byText).join(", ")}`);
        classes.push({ kind: "dialect", of: ownersOf(partlyServed) });
        continue;
      }
      const keys = all.filter((key) => !claimed.has(key) && (source === "Linguist" || !sharedWithAnother(key, entry))).sort(byText);
      const interpreters = [...new Set(entry.interpreters)].filter((name) => !shebangs.has(name)).sort(byText);
      if (!keys.length && !interpreters.length) {
        reasons.push(all.length ? `no detection key of ${source} ${entry.name} is left to take${ownersOf(all).length ? `, claimed by ${ownersOf(all).join(", ")}` : ""}` : `${source} ${entry.name} states no detection key`);
        const owners = ownersOf(all);
        classes.push(!all.length ? { kind: "helper grammar, its source states no detection key", of: [] } : !owners.length ? { kind: "separate without a key of its own", of: [...new Set(all.flatMap((key) => [...(linguistOwners.get(key) ?? [])]))].sort(byText) } : owners.includes(id) ? { kind: "alternative grammar", of: [id] } : { kind: "separate without a key of its own", of: owners });
        continue;
      }
      record = { id, language_id: entry.name.toLowerCase(), file_types: keys, shebangs: interpreters, grammar: id, joined: `${source} ${entry.name}` };
      break;
    }
    if (!record) {
      unjoined.push({ id, reason: reasons.length ? reasons.join("; ") : "no Linguist or VS Code language is named like the grammar", ...(classes[0] ?? {}) });
      continue;
    }
    if (taken.has(record.id)) {
      unjoined.push({ id, reason: `the language ${id} already exists and uses another grammar`, kind: "dialect", of: [id] });
      continue;
    }
    if (taken.has(record.language_id)) throw new Error(`the language_id ${record.language_id} joined from ${record.joined} for the grammar ${id} is already claimed by another language`);
    taken.add(record.id);
    taken.add(record.language_id);
    for (const key of record.file_types) claimed.set(key, id);
    for (const name of record.shebangs) shebangs.add(name);
    joined.push(record);
  }
  const moves = [];
  const own = indexes.find((index) => index.source === "tree-sitter.json");
  const linguist = indexes.find((index) => index.source === "Linguist");
  const stillUnjoined = [];
  for (const row of unjoined) {
    const ownKeys = [...new Set((own?.index.get(normalize(row.id)) ?? []).flatMap((entry) => entry.extensions))].sort(byText);
    const named = [...new Set(linguist?.index.get(normalize(row.id)) ?? [])];
    const guard = named.length === 1 ? named[0] : { name: row.id };
    const keys = row.of?.includes(row.id) ? [] : ownKeys.filter((key) => claimed.has(key) && !sharedWithAnother(key, guard));
    const languageId = named.length === 1 && normalize(named[0].name) === normalize(row.id) ? named[0].name.toLowerCase() : row.id;
    if (taken.has(row.id)) {
      stillUnjoined.push({ id: row.id, reason: `the language ${row.id} already exists and uses another grammar, so ${row.id} stays an alternative grammar of it; ${row.reason}`, kind: "alternative grammar", of: [row.id] });
      continue;
    }
    if (!keys.length || taken.has(languageId)) {
      stillUnjoined.push(row);
      continue;
    }
    const from = [...new Set(keys.map((key) => claimed.get(key)))].sort(byText);
    for (const key of keys) {
      moves.push({ key, from: claimed.get(key), to: row.id });
      claimed.set(key, row.id);
    }
    taken.add(row.id);
    taken.add(languageId);
    joined.push({ id: row.id, language_id: languageId, file_types: keys, shebangs: [], grammar: row.id, joined: `tree-sitter.json ${row.id}, keys taken from ${from.join(", ")}` });
  }
  return { joined, unjoined: stillUnjoined, moves };
}
