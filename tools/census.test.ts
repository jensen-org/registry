import assert from "node:assert/strict";
import test from "node:test";
import { censusOf, compare } from "./census.ts";
import type { Census as Catalog } from "../interfaces/tools.ts";

const catalog = (servers: Catalog["servers"], filetypes: Catalog["filetypes"] = []): Catalog => ({ servers, formatters: [], linters: [], debuggers: [], packages: [], filetypes });
const ids = (count: number, runnable = true): Catalog["servers"] => Array.from({ length: count }, (_, index) => ({ id: `s${index}`, ...(runnable ? {} : { runnable: false, unavailable: [{ cause: "missing_field", detail: "cmd" }] }) }));

test("a run that loses more entries than it may stops, and names them", () => {
  const before = censusOf(catalog(ids(40)));
  const small = compare(censusOf(catalog(ids(40).map((entry, index) => (index < 2 ? { ...entry, runnable: false, unavailable: [{ cause: "package_binary", detail: "x" }] } : entry)))), before);
  assert.deepEqual(small.problems, []);
  const large = compare(censusOf(catalog(ids(40).map((entry, index) => (index < 6 ? { ...entry, runnable: false, unavailable: [{ cause: "package_binary", detail: "x" }] } : entry)))), before);
  assert.match(large.problems[0]!, /servers: 6 entries .* more than the 5/);
});

test("a language is placed in the tier its grammar and its usable servers give", () => {
  const filetypes = [{ id: "a", grammar: "a", servers: ["x"] }, { id: "b", servers: ["y"] }, { id: "c", grammar: "c" }];
  const servers = [{ id: "x", package: "x" }, { id: "y", runnable: false, unavailable: [{ cause: "package_binary", detail: "d" }] }];
  const { tiers } = censusOf(catalog(servers, filetypes));
  assert.deepEqual([...tiers], [["grammar, installable server", ["a"]], ["no grammar, server unusable", ["b"]], ["grammar, no server", ["c"]]]);
});
