import assert from "node:assert/strict";
import { test } from "node:test";
import { shape } from "../lib.ts";
import { listServers, applyExceptions, exceptionProblems } from "./exceptions.ts";
import type { Entry } from "../types/exceptions.ts";

const phases = shape({ elements: { properties: { phase: { type: "string" } }, additionalProperties: true } });
const entry = (over: object = {}): Entry => ({ id: "x-config", target: { kind: "linter", id: "x" }, set: { config: ["x.toml"] }, fact: "f", reason: "r", consumer: "a/b.rs", upstream_to_ask: "https://example.test", remove_when: { generated_has: "config" }, ...over });
const file = (...entries: Entry[]) => ({ entries });
type Row = { id: string } & Record<string, unknown>;
const tables = (): Record<"linter" | "formatter" | "server" | "debugger" | "interpreter", Row[]> => ({ linter: [{ id: "x", package: "px" }, { id: "y", package: "px", runnable: false }], formatter: [{ id: "z", package: "px" }], server: [], debugger: [], interpreter: [] });

test("a set field lands on the target and is tagged with its exception", () => {
  const { tables: out, notes, problems } = applyExceptions(tables(), file(entry()), ["linter"]);
  assert.deepEqual(problems, []);
  assert.deepEqual(out.linter[0]!.config, ["x.toml"]);
  assert.deepEqual(notes, [{ table: "linter", id: "x", field: "config", source: "exception:x-config" }]);
});

test("a field upstream now carries fails the entry", () => {
  const input = tables();
  input.linter[0]!.parser = { kind: "json" };
  const parser = entry({ set: { parser: { kind: "regex" } }, remove_when: { generated_has: "parser" } });
  assert.match(applyExceptions(input, file(parser), ["linter"]).problems[0]!, /x-config sets parser of linter x, which upstream now carries/);
});

test("a config name is merged by name, never duplicated, and a plain repeat fails", () => {
  const input = tables();
  input.linter[0]!.config = [".x", "y"];
  const merged = applyExceptions(input, file(entry({ set: { config: [{ name: ".x", code_keys: ["plugins"] }, "z"] } })), ["linter"]);
  assert.deepEqual(merged.tables.linter[0]!.config, [{ name: ".x", code_keys: ["plugins"] }, "y", "z"]);
  assert.match(applyExceptions(input, file(entry({ set: { config: ["y"] } })), ["linter"]).problems[0]!, /lists the config name y/);
});

test("a package target reaches every formatter and linter of the package", () => {
  const { tables: out } = applyExceptions(tables(), file(entry({ target: { kind: "package", id: "px" } })), ["package"]);
  assert.deepEqual([out.linter[0]!.config, out.linter[1]!.config, out.formatter[0]!.config], [["x.toml"], ["x.toml"], ["x.toml"]]);
});

test("a target upstream no longer generates fails the entry", () => {
  assert.match(applyExceptions(tables(), file(entry({ target: { kind: "linter", id: "gone" } })), ["linter"]).problems[0]!, /no longer generates/);
});

test("an exclusion removes an unresolved tool and fails once it resolves", () => {
  const exclusion = entry({ id: "y-gone", target: { kind: "linter", id: "y" }, set: undefined, exclude: { cause: "no-package" }, remove_when: { generated_resolves: true } });
  const done = applyExceptions(tables(), file(exclusion), ["linter"]);
  assert.deepEqual([done.problems, done.tables.linter.map((tool) => tool.id)], [[], ["x"]]);
  assert.match(applyExceptions(tables(), file({ ...exclusion, target: { kind: "linter", id: "x" } }), ["linter"]).problems[0]!, /now resolves in full/);
});

test("the budget may neither be exceeded nor left above the count", () => {
  const outputs = { tables: { linter: [{ id: "x", config: ["x.toml"] }] }, provenance: { linter: { x: { config: "exception:x-config" } } } };
  assert.deepEqual(exceptionProblems({ schema_version: 5, max_entries: 1, entries: [entry()] }, outputs), []);
  assert.match(exceptionProblems({ schema_version: 5, max_entries: 0, entries: [entry()] }, outputs)[0]!, /exceed max_entries/);
  assert.match(exceptionProblems({ schema_version: 5, max_entries: 2, entries: [entry()] }, outputs)[0]!, /lower it/);
});

test("output without the provenance tag or with another value fails", () => {
  const outputs = { tables: { linter: [{ id: "x", config: ["other"] }] }, provenance: { linter: {} } };
  const problems = exceptionProblems({ schema_version: 5, max_entries: 1, entries: [entry()] }, outputs);
  assert.equal(problems.length, 2);
});

test("an entry that holds both a set and an exclusion fails the schema", () => {
  assert.ok(exceptionProblems({ schema_version: 5, max_entries: 1, entries: [entry({ exclude: { cause: "no-package" } })] }, { tables: {}, provenance: {} }).length > 0);
});

test("a quoted fact replaces a configuration field the grammar only declared not applicable", () => {
  const input = { ...tables(), language: [{ id: "l", configuration: { comments: { not_applicable: "no node" }, brackets: [["(", ")"]] } }] };
  const facts = entry({ target: { kind: "language", id: "l" }, set: { configuration: { comments: { lineComment: "#" } } }, remove_when: { generated_has: "configuration" } });
  const out = applyExceptions(input, file(facts), ["language"]);
  assert.deepEqual(out.problems, []);
  assert.deepEqual(Reflect.get(Object(out.tables.language[0]!.configuration), "comments"), { lineComment: "#" });
  const stated = entry({ target: { kind: "language", id: "l" }, set: { configuration: { brackets: [["[", "]"]] } }, remove_when: { generated_has: "configuration" } });
  assert.equal(applyExceptions(input, file(stated), ["language"]).problems.length, 1);
});

test("a language can list more Helix servers and a package can need one more runtime, and both fail once upstream states it", () => {
  const servers = entry({ target: { kind: "language", id: "py" }, set: { servers: ["b"] } });
  const languages = [{ id: "py", servers: [{ id: "a" }] }];
  listServers(languages, file(servers));
  assert.deepEqual(languages[0]!.servers, [{ id: "a" }, { id: "b" }]);
  assert.throws(() => listServers(languages, file(servers)), /upstream now lists/);
  const needs = file(entry({ target: { kind: "requirement", id: "p" }, set: { requires: [{ runtime: "go", programs: ["go"], phase: "run" }] } }));
  const added = applyExceptions({ requirement: [{ id: "p", requires: [{ runtime: "go", programs: ["go"], phase: "install" }] }] }, needs, ["requirement"]);
  assert.deepEqual(phases(added.tables.requirement[0]!.requires, "requires").map((need) => need.phase), ["install", "run"]);
  assert.equal(applyExceptions(added.tables, needs, ["requirement"]).problems.length, 1);
});
