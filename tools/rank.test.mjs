import assert from "node:assert/strict";
import { test } from "node:test";
import { grammarResolver, rankServers } from "./rank.mjs";

test("a server listed after another in any language ranks below it", () => {
  const ranks = rankServers(["a", "b", "c"], [{ servers: ["a", "b"] }, { servers: ["b", "c"] }, { servers: ["c", "d"] }]);
  assert.deepEqual([...ranks], [["a", 0], ["b", -1], ["c", -2]]);
});

test("conflicting orders stop the run", () => {
  assert.throws(() => rankServers(["a", "b"], [{ servers: ["a", "b"] }, { servers: ["b", "a"] }]), /cycle/);
});

test("a grammar is found by name, then by the repository it is built from", () => {
  const resolve = grammarResolver(
    [{ name: "c-sharp", git: "https://github.com/tree-sitter/tree-sitter-c-sharp" }, { name: "none", git: "https://example.test/x" }],
    [{ id: "c_sharp", source: { repo: "https://github.com/tree-sitter/tree-sitter-c-sharp" } }, { id: "go", url: "https://github.com/tree-sitter/tree-sitter-go/releases/download/v1/x.wasm" }],
  );
  assert.deepEqual(resolve("go"), { id: "go", how: "name" });
  assert.deepEqual(resolve("c-sharp"), { id: "c_sharp", how: "repository" });
  assert.equal(resolve("none"), undefined);
});
