import assert from "node:assert/strict";
import { test } from "node:test";
import { grammarResolver, harmonizer } from "./harmonize.mjs";

test("a grammar is found by name, with hyphens read as underscores, then by the repository it is built from", () => {
  const resolve = grammarResolver(
    [{ name: "c-sharp", git: "https://github.com/tree-sitter/tree-sitter-c-sharp" }, { name: "csharp", git: "https://github.com/tree-sitter/tree-sitter-c-sharp" }, { name: "none", git: "https://example.test/x" }],
    [{ id: "c_sharp", source: { repo: "https://github.com/tree-sitter/tree-sitter-c-sharp" } }, { id: "go", url: "https://github.com/tree-sitter/tree-sitter-go/releases/download/v1/x.wasm" }],
  );
  assert.deepEqual(resolve("go"), { id: "go", how: "name" });
  assert.deepEqual(resolve("c-sharp"), { id: "c_sharp", how: "name" });
  assert.deepEqual(resolve("csharp"), { id: "c_sharp", how: "repository" });
  assert.equal(resolve("none"), undefined);
});

test("a language wins a tool term by the plain file names it claims as well as its extensions", () => {
  const resolve = harmonizer([
    { id: "vim", file_types: ["vim"], globs: [".vimrc", ".exrc", "*.vimrc"] },
    { id: "vb", file_types: ["vba"] },
  ]);
  const evidence = () => ({ extensions: ["vim", "vba"], filenames: [".vimrc", ".exrc"] });
  assert.deepEqual(resolve("VimScript", evidence), { ids: ["vim"], how: "files" });
});
