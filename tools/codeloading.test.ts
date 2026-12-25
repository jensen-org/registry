import assert from "node:assert/strict";
import { test } from "node:test";
import { codeLoadingProblems, interpreterTrustProblems, loadCodeLoading, markConfig, markTables, runsBuildTool } from "./codeloading.ts";
import type { ConfigEntry } from "../interfaces/tools.ts";

const rules = loadCodeLoading();
const context = { rules, programming: new Set(["js", "php"]) };

test("every config variant of a tool gets the code keys of its format", () => {
  assert.deepEqual(markConfig([".oxlintrc.json", ".oxlintrc.jsonc"], context), [
    { name: ".oxlintrc.json", code_keys: ["jsPlugins", "plugins"] },
    { name: ".oxlintrc.jsonc", code_keys: ["jsPlugins", "plugins"] },
  ]);
  assert.deepEqual(markConfig(["mypy.ini", ".mypy.ini", "setup.cfg"], context).map((item) => (typeof item === "string" ? undefined : item.code_keys)), [["plugins"], ["plugins"], ["plugins"]]);
});

test("an extensionless rc file that holds code is marked from the declared list", () => {
  assert.deepEqual(markConfig([".luacheckrc", "eslint.config.js", ".shellcheckrc"], context), [{ name: ".luacheckrc", executes: true }, { name: "eslint.config.js", executes: true }, ".shellcheckrc"]);
});

test("config set by an exception cannot bypass the marks, and build tool linters get their project files", () => {
  type Tool = { id: string; cmd?: string; config?: ConfigEntry[] };
  const tables: Record<"formatter" | "linter", Tool[]> = { formatter: [{ id: "mix", cmd: "mix", config: [] }], linter: [{ id: "credo", cmd: "mix" }, { id: "dialyxir", cmd: "mix" }, { id: "golangcilint", config: [".golangci.yml"] }] };
  const marked = markTables(tables, context);
  assert.deepEqual(marked.linter[0]!.config, [{ name: "mix.exs", executes: true }, { name: ".credo.exs", executes: true }]);
  assert.deepEqual(marked.linter[1]!.config, [{ name: "mix.exs", executes: true }]);
  assert.deepEqual(marked.formatter[0]!.config, [{ name: "mix.exs", executes: true }, { name: ".formatter.exs", executes: true }]);
  assert.deepEqual(marked.linter[2]!.config, [{ name: ".golangci.yml", code_keys: ["linters.settings.custom", "linters-settings.custom"] }]);
  assert.deepEqual(codeLoadingProblems({ formatters: marked.formatter, linters: marked.linter }, rules), []);
});

test("a tool that runs a build tool without an executes marker is refused", () => {
  assert.ok(runsBuildTool({ cmd: "mix" }) && runsBuildTool({ cmd: "python3", args: ["-m", "x"] }) && !runsBuildTool({ cmd: "ruff" }));
  assert.equal(codeLoadingProblems({ formatters: [], linters: [{ id: "credo", cmd: "mix", config: ["mix.exs"] }] }, rules).length, 2);
});

test("a documented code loading key without its marker is refused, and one format carries one mark", () => {
  const linters = [{ id: "mypy", config: ["mypy.ini"] }, { id: "oxlint", config: [{ name: ".oxlintrc.json", code_keys: ["plugins"] }, ".oxlintrc.jsonc"] }];
  const problems = codeLoadingProblems({ formatters: [], linters }, rules);
  assert.ok(problems.some((line) => line.includes("mypy.ini loads code through plugins")));
  assert.ok(problems.some((line) => line.includes("jsPlugins")));
  assert.ok(problems.some((line) => line.includes("one format")));
});

test("an interpreter that reads workspace markers must require trust", () => {
  assert.equal(interpreterTrustProblems([{ id: "python", marker: "*/pyvenv.cfg" }]).length, 1);
  assert.deepEqual(interpreterTrustProblems([{ id: "python", marker: "*/pyvenv.cfg", requires_trust: true }, { id: "node" }]), []);
});
