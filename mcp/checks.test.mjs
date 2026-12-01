import assert from "node:assert/strict";
import { test } from "node:test";
import { validator } from "../lib.mjs";

test("an entry that carries a design_bridge is refused by the schema", () => {
  const check = validator()("mcp", "mcpEntry");
  const entry = {
    id: "bridge",
    description: "x",
    advised: false,
    transport: "stdio",
    env: [],
    package: { ecosystem: "npm", name: "x", bin: "x" },
    design_bridge: { script: { tool: "run", code: "code" } },
  };
  assert.ok(check(entry, "mcp/bridge.yaml").length > 0);
});
