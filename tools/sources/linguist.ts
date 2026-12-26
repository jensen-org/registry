import { parse } from "yaml";
import { shape } from "../../lib.ts";

const strings = { elements: { type: "string" } } as const;
const languagesShape = shape({
  values: { optionalProperties: { extensions: strings, filenames: strings, aliases: strings, interpreters: strings, type: { type: "string" } }, additionalProperties: true },
});
export const languagesOf = (text: string) => languagesShape(parse(text), "Linguist languages.yml");

export function linguistLookup(text: string) {
  const byName = new Map<string, { extensions: string[]; filenames: string[] }>();
  for (const [name, language] of Object.entries(languagesOf(text))) {
    const entry = { extensions: (language.extensions ?? []).map((ext) => ext.replace(/^\./, "")), filenames: language.filenames ?? [] };
    byName.set(name.toLowerCase(), entry);
    for (const alias of language.aliases ?? []) if (!byName.has(alias.toLowerCase())) byName.set(alias.toLowerCase(), entry);
  }
  return byName;
}

export function linguistNames(text: string) {
  return Object.entries(languagesOf(text)).map(([name, language]) => ({ name, names: [name, ...(language.aliases ?? [])].map((term) => term.toLowerCase()) }));
}

export function programmingExtensions(text: string) {
  return new Set(Object.values(languagesOf(text)).filter((language) => language.type === "programming").flatMap((language) => (language.extensions ?? []).map((ext) => ext.replace(/^\./, ""))));
}

const SHELL_LANGUAGES = ["Shell", "fish", "Tcsh"];

export function linguistRuleLists(text: string) {
  const languages = languagesOf(text);
  const read = (names: string[], key: "filenames" | "interpreters") => {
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

const literalNames = (pattern: string) => {
  let forms = [pattern.replace(/^\((?:\?:)?\^\|\\\/\)/, "").replace(/\$$/, "")];
  const expand = (form: string, regex: RegExp, choices: (found: RegExpExecArray) => string[]): string[] => {
    const found = regex.exec(form);
    return found ? choices(found).flatMap((choice) => expand(form.slice(0, found.index) + choice + form.slice(found.index + found[0].length), regex, choices)) : [form];
  };
  forms = forms.flatMap((form) => expand(form, /\((?:\?:)?([\w-]+(?:\|[\w-]+)+)\)/, (found) => found[1]!.split("|")));
  forms = forms.flatMap((form) => expand(form, /(\w)\?/, (found) => ["", found[1]!]));
  return forms.every((form) => /^(?:[\w.-]|\\\.)+$/.test(form)) ? forms.map((form) => form.replaceAll("\\.", ".")) : undefined;
};

export function linguistLockFiles(ruby: string) {
  const names = new Set<string>();
  const open: string[] = [];
  for (const [, body = ""] of ruby.matchAll(/^\s*def \w+_lock\?\n([\s\S]*?)^\s*end$/gm)) {
    for (const [, pattern = ""] of body.matchAll(/name\.match\(\/((?:\\.|[^/\\\n])+)\/\)/g)) {
      const found = literalNames(pattern);
      if (found) for (const name of found) names.add(name);
      else open.push(pattern);
    }
  }
  return { names: [...names], open };
}
