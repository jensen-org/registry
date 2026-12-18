//! Reads the language configuration files that VS Code ships as built in extensions, and the languages each one is contributed for.

import { parse as parseJsonc } from "jsonc-parser";
import { github } from "../../lib.mjs";
import { rawText } from "./fetch.mjs";

const EXTENSION_FILE = /^extensions\/[^/]+\/package\.json$/;

const jsonc = (text, label) => {
  const errors = [];
  const value = parseJsonc(text, errors, { allowTrailingComma: true });
  if (errors.length) throw new Error(`${label} is not valid JSON with comments`);
  return value;
};

export async function readVscodeLanguages({ repo, sha }) {
  const tree = await github(`/repos/${repo}/git/trees/${sha}?recursive=1`);
  if (tree.truncated) throw new Error(`the tree of ${repo}@${sha} is truncated, so its extensions cannot be listed`);
  const manifests = tree.tree.filter((node) => EXTENSION_FILE.test(node.path)).map((node) => node.path);
  const languages = [];
  for (const path of manifests) {
    const contributes = jsonc(await rawText(repo, sha, path), path).contributes?.languages ?? [];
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
