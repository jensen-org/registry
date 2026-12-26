//! Reads the language ids VS Code's Emmet extension expands abbreviations in, from the pinned source of that extension.

import { rawText } from "./fetch.ts";

export const EMMET_FILE = "extensions/emmet/src/util.ts";

const block = (text: string, opener: string) => {
  const start = text.indexOf(opener);
  if (start < 0) throw new Error(`${EMMET_FILE} has no ${opener}, so the Emmet languages cannot be read`);
  return text.slice(start, text.indexOf("};", start));
};

export async function readEmmetLanguages({ repo, sha }: { repo: string; sha: string }) {
  const text = await rawText(repo, sha, EMMET_FILE);
  const modes = [...block(text, "export const LANGUAGE_MODES").matchAll(/^\s*'([a-z]+)':\s*\[/gm)].map((match) => match[1]!);
  const mapped = [...block(text, "const MAPPED_MODES").matchAll(/^\s*'([a-z]+)':\s*'[a-z]+'/gm)].map((match) => match[1]!);
  if (!modes.length || !mapped.length) throw new Error(`${EMMET_FILE} at ${sha} lists no Emmet languages in LANGUAGE_MODES or MAPPED_MODES`);
  return [...new Set([...modes, ...mapped])];
}
