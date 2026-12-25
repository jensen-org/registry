import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "../lib.ts";
import { TYPES_DIR, generatedTypes } from "./types.ts";

test("the committed types are the ones the schemas generate", async () => {
  const expected = await generatedTypes();
  assert.deepEqual(readdirSync(join(ROOT, TYPES_DIR)).sort(), [...expected.keys()].sort(), "run npm run types");
  for (const [name, text] of expected) assert.equal(readFileSync(join(ROOT, TYPES_DIR, name), "utf8"), text, `${name} is stale, run npm run types`);
});
