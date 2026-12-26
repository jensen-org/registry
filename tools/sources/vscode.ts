//! Reads the language configuration files that VS Code ships as built in extensions, and the languages each one is contributed for.

import { parse as parseJsonc, type ParseError } from "jsonc-parser";
import { github, shape } from "../../lib.ts";
import { rawText } from "./fetch.ts";

const EXTENSION_FILE = /^extensions\/[^/]+\/package\.json$/;

const text = { type: "string" } as const;
const strings = { elements: text } as const;
const open = { additionalProperties: true } as const;
const treeShape = shape({ properties: { tree: { elements: { properties: { path: text }, ...open } } }, optionalProperties: { truncated: { type: "boolean" } }, ...open });
const manifestShape = shape({
  optionalProperties: {
    contributes: {
      optionalProperties: { languages: { elements: { properties: { id: text }, optionalProperties: { configuration: text, aliases: strings, extensions: strings, filenames: strings }, ...open } } },
      ...open,
    },
  },
  ...open,
});

const jsonc = (source: string, label: string): unknown => {
  const errors: ParseError[] = [];
  const value: unknown = parseJsonc(source, errors, { allowTrailingComma: true });
  if (errors.length) throw new Error(`${label} is not valid JSON with comments`);
  return value;
};

export async function readVscodeLanguages({ repo, sha }: { repo: string; sha: string }) {
  const tree = treeShape(await github(`/repos/${repo}/git/trees/${sha}?recursive=1`), `${repo}@${sha} tree`);
  if (tree.truncated) throw new Error(`the tree of ${repo}@${sha} is truncated, so its extensions cannot be listed`);
  const manifests = tree.tree.filter((node) => EXTENSION_FILE.test(node.path)).map((node) => node.path);
  const languages: { id: string; aliases: string[]; extensions: string[]; filenames: string[]; path: string; configuration: unknown }[] = [];
  for (const path of manifests) {
    const contributes = manifestShape(jsonc(await rawText(repo, sha, path), path), path).contributes?.languages ?? [];
    const directory = path.slice(0, path.lastIndexOf("/"));
    for (const language of contributes) {
      if (!language.configuration) continue;
      const file = `${directory}/${language.configuration.replace(/^\.\//, "")}`;
      languages.push({
        id: language.id,
        aliases: language.aliases ?? [],
        extensions: (language.extensions ?? []).map((extension) => extension.replace(/^\./, "")),
        filenames: language.filenames ?? [],
        path: file,
        configuration: jsonc(await rawText(repo, sha, file), file),
      });
    }
  }
  return languages;
}
