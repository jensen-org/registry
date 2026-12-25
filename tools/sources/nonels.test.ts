import assert from "node:assert/strict";
import test from "node:test";
import { harmonized } from "../generate.ts";
import { harmonizer } from "../harmonize.ts";
import { helixFormatterLanguages, readNonels } from "./nonels.ts";

const builtin = (name: string, filetypes: string[], command: string) =>
  Buffer.from(`return require("null-ls.helpers").make_builtin({ name = "${name}", filetypes = { ${filetypes.map((term) => `"${term}"`).join(", ")} }, generator_opts = { command = "${command}" } })`);

test("a tool without a package takes the languages that none-ls and Helix declare for its command", () => {
  const files = new Map([
    ["lua/null-ls/builtins/formatting/gofmt.lua", builtin("gofmt", ["go"], "gofmt")],
    ["lua/null-ls/builtins/diagnostics/cppcheck.lua", builtin("cppcheck", ["c", "cpp"], "cppcheck")],
  ]);
  const found = readNonels(files);
  assert.deepEqual(found.formatter.get("gofmt"), ["go"]);
  assert.deepEqual(found.linter.get("cppcheck"), ["c", "cpp"]);
  assert.deepEqual(helixFormatterLanguages([{ id: "zig", formatter: "zig" }, { id: "go" }]).get("zig"), ["zig"]);

  const resolve = harmonizer([{ id: "go", file_types: ["go"] }, { id: "zig", file_types: ["zig"] }]);
  const byCommand = new Map([["gofmt", ["go"]], ["zig", ["zig"]]]);
  const entries = [{ id: "gofmt", command: "gofmt" }, { id: "zigfmt", command: "zig" }, { id: "unknown", command: "nope" }, { id: "black", package: "black", command: "gofmt" }];
  const { kept, dropped, joined } = harmonized(entries, [{ id: "black", languages: [] }], resolve, [], byCommand, (entry) => entry.command);
  assert.deepEqual(kept.map((entry) => [entry.id, entry.filetypes]), [["gofmt", ["go"]], ["zigfmt", ["zig"]]]);
  assert.deepEqual(dropped, ["unknown", "black"]);
  assert.deepEqual(joined, ["gofmt", "zigfmt"]);
});
