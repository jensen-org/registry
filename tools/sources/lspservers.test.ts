import assert from "node:assert/strict";
import test from "node:test";
import { harmonizer } from "../harmonize.ts";
import { lspconfigServers } from "./lspservers.ts";

const config = (cmd: string[], filetypes: string[]) => Buffer.from(`return { cmd = { ${cmd.map((part) => `"${part}"`).join(", ")} }, filetypes = { ${filetypes.map((term) => `"${term}"`).join(", ")} } }`);
const language = (id: string, ...types: string[]) => ({ id, file_types: types });

test("a server of the nvim-lspconfig registry fills a language that has none, and a generic one does not", () => {
  const resolve = harmonizer([language("xml", "xml"), language("sql", "sql"), language("go", "go"), language("a", "a"), language("b", "b"), language("c", "c"), language("d", "d"), language("e", "e")]);
  const files = new Map([
    ["lsp/lemminx.lua", config(["lemminx"], ["xml"])],
    ["lsp/gopls.lua", config(["gopls"], ["go"])],
    ["lsp/wide.lua", config(["wide"], ["a", "b", "c", "d", "e"])],
    ["lsp/dynamic.lua", Buffer.from("return { cmd = function() end, filetypes = { 'sql' } }")],
  ]);
  const packages = ["lemminx", "gopls", "wide", "dynamic", "taken"].map((id) => ({ id, lspconfig: id, categories: ["LSP"] }));
  const found = lspconfigServers({ files, packages, linked: new Set(["gopls"]), taken: new Set(["taken"]), installable: new Set(), resolve, evidence: [] });
  assert.deepEqual(found.servers, [{ id: "lemminx", package: "lemminx", cmd: ["lemminx"], filetypes: ["xml"] }]);
  assert.deepEqual([...found.links], [["xml", ["lemminx"]]]);
  assert.equal(found.generic.length, 1);
  assert.equal(found.unreadable.length, 1);
  assert.equal(found.named.length, 1);
});
