import assert from "node:assert/strict";
import test from "node:test";
import { validator } from "../lib.ts";

const entry = (pkg: object) => ({
  id: "demo",
  description: "Demo server.",
  advised: false,
  transport: "stdio",
  package: { ecosystem: "npm", name: "demo-mcp", bin: "demo-mcp", ...pkg },
});

test("an mcp entry names a package and can never freeze its version by hand", () => {
  const check = validator()("mcp", "mcpEntry");
  assert.deepEqual(check(entry({}), "demo"), []);
  assert.notDeepEqual(check(entry({ version: "1.0.0" }), "demo"), []);
});
