//! Loads the wasm of a grammar, checks it against its digest, and reports whether a query compiles against it.

import { setFlagsFromString } from "node:v8";
import { Language, Parser, Query } from "web-tree-sitter";
import { getBytes, sha256 } from "../lib.mjs";

export function queryError(text, language) {
  const errors = [];
  try {
    new Query(language, text).delete();
  } catch (error) {
    errors.push(String(error.message ?? error).split("\n")[0]);
  }
  return errors[0] ?? null;
}

const NATIVE_REGEX = /^Invalid regular expression/;

export const isGrammarMismatch = (error) => error !== null && !NATIVE_REGEX.test(error);

// V8 runs out of memory optimising the lexers of some grammar wasms.
setFlagsFromString("--wasm-tiering-budget=2000000000");

let loading = Promise.resolve();

export async function languageOf({ id, url, sha256: expected }, fetch = getBytes) {
  const bytes = await fetch(url);
  if (sha256(bytes) !== expected) throw new Error(`${id} wasm at ${url} does not match its sha256, so no query is checked against it`);
  await Parser.init();
  const load = loading.then(() => Language.load(bytes));
  loading = load.then(() => undefined, () => undefined);
  return load;
}

export async function compilerFor(wasm) {
  const language = await languageOf(wasm);
  return async (text) => {
    const error = queryError(text, language);
    return isGrammarMismatch(error) ? error : null;
  };
}
