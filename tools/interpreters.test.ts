import assert from "node:assert/strict";
import { test } from "node:test";
import { interpreterKeyProblems, unverifiedInterpreterKeys } from "./interpreters.ts";

const server = (path: string[], schema?: object) => ({ id: "s", settings_schema: schema, interpreter: { receives: { in: "settings", path, value: "executable" } } });
const schema = { properties: { "pylsp.plugins.jedi.environment": {}, nested: { properties: { "a.b": {} } } } };

test("a receiving key is found as a flat dotted property or a nested one and a wrong key fails", () => {
  assert.deepEqual(interpreterKeyProblems([server(["pylsp", "plugins", "jedi", "environment"], schema), server(["nested", "a", "b"], schema)]), []);
  assert.equal(interpreterKeyProblems([server(["pylsp", "wrong"], schema)]).length, 1);
});

test("a key with no schema to check it is listed", () => {
  assert.equal(unverifiedInterpreterKeys([server(["a"], undefined)]).length, 1);
  assert.equal(unverifiedInterpreterKeys([server(["a"], schema)]).length, 0);
});

test("a receiving key behind a hoisted definition is found", () => {
  const hoisted = { properties: { nested: { $ref: "#/$defs/a" } }, $defs: { a: { properties: { "a.b": {} } } } };
  assert.deepEqual(interpreterKeyProblems([server(["nested", "a", "b"], hoisted)]), []);
});
