import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { abiOf } from "./build.ts";

test("grammars loaded at the same time each report their own abi", async () => {
  const bytes = readFileSync(new URL("../node_modules/tree-sitter-javascript/tree-sitter-javascript.wasm", import.meta.url));
  const abis = await Promise.all(Array.from({ length: 8 }, () => abiOf(bytes)));
  assert.deepEqual([...new Set(abis)].length, 1);
  assert.ok(abis[0]! >= 13);
});
