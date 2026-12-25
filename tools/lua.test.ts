import assert from "node:assert/strict";
import { test } from "node:test";
import { ForbiddenKey, isIndexable, readModule } from "./lua.ts";
import type { LuaValue } from "../interfaces/sources.ts";

const tableOf = (value: LuaValue) => {
  assert.ok(isIndexable(value));
  return value;
};

test("literal tables, concatenation and locals are read", () => {
  const { value, misses } = readModule(`
    local name = "ruff"
    return { cmd = { name .. "-lsp", "--stdio" }, filetypes = { "python" }, flag = true, n = 3 }
  `);
  assert.deepEqual(structuredClone(value), { cmd: ["ruff-lsp", "--stdio"], filetypes: ["python"], flag: true, n: 3 });
  assert.deepEqual(misses, []);
});

test("functions are counted with their field path and left out", () => {
  const { value, misses } = readModule(`return { command = "x", args = function() return {} end, nested = { a = 1, b = function() end } }`);
  assert.deepEqual(structuredClone(value), { command: "x", nested: { a: 1 } });
  assert.deepEqual(misses.sort(), ["args", "nested.b"]);
});

test("known helpers are recognised by name", () => {
  const { value } = readModule(`
    local util = require("conform.util")
    return { command = util.from_node_modules("prettier"), cwd = util.root_file({ "a.toml", ".b" }) }
  `);
  assert.deepEqual(structuredClone(value), { command: "prettier", cwd: { root_markers: ["a.toml", ".b"] } });
});

test("severity constants and parser helpers resolve", () => {
  const { value } = readModule(`
    local severities = { error = vim.diagnostic.severity.ERROR, warning = vim.diagnostic.severity.WARN }
    return { parser = require('lint.parser').from_pattern('(%d+): (.*)', { 'lnum', 'message' }, severities, { source = 'x' }) }
  `);
  assert.deepEqual(structuredClone(tableOf(tableOf(value).parser).severity), { error: 1, warning: 2 });
  assert.equal(tableOf(tableOf(value).parser).pattern, "(%d+): (.*)");
});

test("module tables built by assignment are read", () => {
  const { value } = readModule(`local M = {}\nM.python = { "py" }\nM["go"] = { "go" }\nreturn M`);
  assert.deepEqual(structuredClone(value), { python: ["py"], go: ["go"] });
});

test("or falls back to the literal side", () => {
  assert.deepEqual(structuredClone(readModule(`return { a = vim.fn.foo() or "b" }`).value), { a: "b" });
});

test("buffer path functions read as the file placeholder", () => {
  const { value } = readModule(`return { args = { "--stdin", function() return vim.api.nvim_buf_get_name(0) end } }`);
  assert.deepEqual(tableOf(value).args, ["--stdin", "{file}"]);
});

test("exepath resolves to a bin name and shifted arrays are dropped", async () => {
  const { dropShiftedArrays } = await import("./lua.ts");
  const { value, misses } = readModule(`return { command = vim.fn.exepath("debugpy-adapter"), args = { "a", function() return 1 end, "c" } }`);
  assert.deepEqual(structuredClone(tableOf(value).command), { bin: "debugpy-adapter" });
  assert.deepEqual(tableOf(dropShiftedArrays(value, misses)).args, undefined);
});

test("long bracket strings keep their content", () => {
  assert.equal(tableOf(readModule("return { a = [[(%d+):(.*)]], b = [=[x[1]y]=] }").value).a, "(%d+):(.*)");
  assert.equal(tableOf(readModule("return { b = [=[x[1]y]=] }").value).b, "x[1]y");
});

test("a cmd function that falls back to a literal reads as that literal", () => {
  const { value } = readModule(`local bin = "eslint"\nreturn { cmd = function() local p = x() return fs(p) and p or bin end, other = function() return a or "b" end }`);
  assert.equal(tableOf(value).cmd, "eslint");
  assert.equal(tableOf(value).other, undefined);
});

test("a cmd function that starts an rpc client reads as its command", () => {
  const { value } = readModule(`return { cmd = function(dispatchers, config) local cmd = 'biome' if config then cmd = 'x' end return vim.lsp.rpc.start({ cmd, 'lsp-proxy' }, dispatchers) end }`);
  assert.deepEqual(tableOf(value).cmd, ["biome", "lsp-proxy"]);
});

test("a command with an unreadable element is not guessed", () => {
  const { value } = readModule(`return { cmd = function(d) local c = { 'jdtls', '-data', vim.fn.foo() } return vim.lsp.rpc.start(c, d) end }`);
  assert.equal(tableOf(value).cmd, undefined);
});

test("a local function that returns the buffer path becomes the file placeholder", () => {
  const { value } = readModule(`local function name() return vim.api.nvim_buf_get_name(0) end\nreturn { args = { "check", "--stdin-filename", name, "-" } }`);
  assert.deepEqual(tableOf(value).args, ["check", "--stdin-filename", "{file}", "-"]);
});

test("a hostile key is refused and never reaches a prototype", () => {
  for (const source of [
    "local M = {}\nM.__proto__.polluted = 1\nreturn M",
    'local M = {}\nM["constructor"].prototype.polluted = 1\nreturn M',
    "return { __proto__ = { polluted = 1 } }",
    'return { ["prototype"] = 1 }',
    "local M = {}\nreturn M.constructor",
  ]) {
    assert.throws(() => readModule(source), ForbiddenKey, source);
  }
  assert.equal(Reflect.get({}, "polluted"), undefined);
  const inherited = readModule("local M = {}\nreturn { a = M.toString, b = x.valueOf(1), c = vim.diagnostic.severity.toString }");
  assert.deepEqual(structuredClone(inherited.value), {});
});
