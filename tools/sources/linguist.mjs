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

const SHELL_LANGUAGES = ["Shell", "fish", "Tcsh"];

export function linguistRuleLists(text) {
  const languages = parse(text);
  const read = (names, key) => {
    const found = names.flatMap((name) => {
      const entries = languages[name]?.[key];
      if (!entries?.length) throw new Error(`Linguist lists no ${key} for ${name}, its shape changed`);
      return entries;
    });
    return [...new Set(found)].sort();
  };
  return {
    deployment: { container_files: read(["Dockerfile"], "filenames"), process_files: read(["Procfile"], "filenames") },
    shells: { interpreters: read(SHELL_LANGUAGES, "interpreters") },
  };
}

const literalNames = (pattern) => {
  let forms = [pattern.replace(/^\((?:\?:)?\^\|\\\/\)/, "").replace(/\$$/, "")];
  const expand = (form, regex, choices) => {
    const found = regex.exec(form);
    return found ? choices(found).flatMap((choice) => expand(form.slice(0, found.index) + choice + form.slice(found.index + found[0].length), regex, choices)) : [form];
  };
  forms = forms.flatMap((form) => expand(form, /\((?:\?:)?([\w-]+(?:\|[\w-]+)+)\)/, (found) => found[1].split("|")));
  forms = forms.flatMap((form) => expand(form, /(\w)\?/, (found) => ["", found[1]]));
  return forms.every((form) => /^(?:[\w.-]|\\\.)+$/.test(form)) ? forms.map((form) => form.replaceAll("\\.", ".")) : undefined;
};

export function linguistLockFiles(ruby) {
  const names = new Set();
  const open = [];
  for (const [, body] of ruby.matchAll(/^\s*def \w+_lock\?\n([\s\S]*?)^\s*end$/gm)) {
    for (const [, pattern] of body.matchAll(/name\.match\(\/((?:\\.|[^/\\\n])+)\/\)/g)) {
      const found = literalNames(pattern);
      if (found) for (const name of found) names.add(name);
      else open.push(pattern);
    }
  }
  return { names: [...names], open };
}
