import { parse } from "yaml";

export function linguistLookup(text) {
  const byName = new Map();
  for (const [name, language] of Object.entries(parse(text))) {
    const entry = { extensions: (language.extensions ?? []).map((ext) => ext.replace(/^\./, "")), filenames: language.filenames ?? [] };
    byName.set(name.toLowerCase(), entry);
    for (const alias of language.aliases ?? []) if (!byName.has(alias.toLowerCase())) byName.set(alias.toLowerCase(), entry);
  }
  return byName;
}

export function linguistNames(text) {
  return Object.entries(parse(text)).map(([name, language]) => ({ name, names: [name, ...(language.aliases ?? [])].map((term) => term.toLowerCase()) }));
}

export function programmingExtensions(text) {
  return new Set(Object.values(parse(text)).filter((language) => language.type === "programming").flatMap((language) => (language.extensions ?? []).map((ext) => ext.replace(/^\./, ""))));
}
