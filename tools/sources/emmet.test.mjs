import assert from "node:assert/strict";
import { test } from "node:test";
import { readEmmetLanguages } from "./emmet.mjs";

test("the languages of LANGUAGE_MODES and MAPPED_MODES are read and a changed source fails loudly", async (t) => {
  const source = "export const LANGUAGE_MODES: {} = {\n\t'html': ['!'],\n\t'css': [':'],\n};\nconst MAPPED_MODES = {\n\t'php': 'html'\n};\n";
  t.mock.method(globalThis, "fetch", async () => new Response(source));
  assert.deepEqual(await readEmmetLanguages({ repo: "a/b", sha: "a".repeat(40) }), ["html", "css", "php"]);
  t.mock.method(globalThis, "fetch", async () => new Response("nothing"));
  await assert.rejects(readEmmetLanguages({ repo: "a/c", sha: "b".repeat(40) }), /no export const LANGUAGE_MODES/);
});
