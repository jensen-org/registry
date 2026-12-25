import assert from "node:assert/strict";
import test from "node:test";
import { joinGrammars } from "./grammarjoin.ts";
import type { CatalogEntry } from "../../interfaces/sources.ts";

const entry = (name: string, extra: Partial<CatalogEntry> = {}): CatalogEntry => ({ name, terms: [name], extensions: [], filenames: [], interpreters: [], ...extra });
const run = (grammarIds: string[], languages: Parameters<typeof joinGrammars>[0]["languages"], entries: CatalogEntry[]) => joinGrammars({ grammarIds, languages, catalogs: [{ source: "Linguist", entries }] });

test("a grammar joins the language with its normalized name and keeps only unclaimed keys", () => {
  const { joined } = run(["sas"], [{ id: "c", language_id: "c", file_types: ["h"] }], [entry("SAS", { extensions: ["sas", "h"], interpreters: ["sas"] })]);
  assert.deepEqual(joined.map(({ id, file_types, shebangs }) => ({ id, file_types, shebangs })), [{ id: "sas", file_types: ["sas"], shebangs: ["sas"] }]);
});

test("a name that matches two languages, an alias that takes keys of another record and a taken id are reported", () => {
  const languages = [{ id: "bash", language_id: "bash", file_types: ["sh"] }, { id: "starlark", language_id: "starlark", file_types: ["bzl"] }];
  const entries = [entry("Shell", { terms: ["Shell", "zsh"], extensions: ["sh", "zsh"] }), entry("A", { terms: ["A", "x"], extensions: ["a"] }), entry("B", { terms: ["B", "x"], extensions: ["b"] }), entry("Starlark", { extensions: ["star"] })];
  const { joined, unjoined } = run(["zsh", "x", "starlark"], languages, entries);
  assert.deepEqual(joined, []);
  assert.equal(unjoined.length, 3);
  assert.match(unjoined.find((row) => row.id === "x")!.reason, /A, B alike/);
  assert.match(unjoined.find((row) => row.id === "starlark")!.reason, /already exists/);
  assert.match(unjoined.find((row) => row.id === "zsh")!.reason, /only as an alias/);
});

test("a language_id another language holds fails the run", () => {
  assert.throws(() => run(["foo"], [{ id: "bar", language_id: "foo language" }], [entry("Foo Language", { terms: ["Foo Language", "foo"], extensions: ["foo"] })]), /already claimed/);
});

test("a key Linguist gives to another language is not taken from a source that lists it for the grammar", () => {
  const catalogs = [
    { source: "Linguist", entries: [entry("Text", { extensions: ["txt"] })] },
    { source: "tree-sitter.json", entries: [entry("vimdoc", { extensions: ["txt", "vimdoc"] })] },
  ];
  const { joined } = joinGrammars({ grammarIds: ["vimdoc"], languages: [], catalogs });
  assert.deepEqual(joined.map(({ file_types }) => file_types), [["vimdoc"]]);
});

test("a dialect takes the keys its own grammar states from the record that held them, unless Linguist gives them to another language", () => {
  const languages = [{ id: "bash", language_id: "bash", file_types: ["sh", "zsh", "txt"] }];
  const catalogs = [
    { source: "Linguist", entries: [entry("Shell", { terms: ["Shell", "zsh"], extensions: ["sh", "zsh"] }), entry("Text", { extensions: ["txt"] })] },
    { source: "tree-sitter.json", entries: [entry("zsh", { extensions: ["zsh"] }), entry("vimdoc", { extensions: ["txt"] })] },
  ];
  const { joined, unjoined, moves } = joinGrammars({ grammarIds: ["zsh", "vimdoc"], languages, catalogs });
  assert.deepEqual(joined.map(({ id, file_types }) => ({ id, file_types })), [{ id: "zsh", file_types: ["zsh"] }]);
  assert.deepEqual(moves, [{ key: "zsh", from: "bash", to: "zsh" }]);
  assert.deepEqual(unjoined.map((row) => row.id), ["vimdoc"]);
});
