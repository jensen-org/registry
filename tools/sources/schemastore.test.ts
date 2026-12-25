import assert from "node:assert/strict";
import { test } from "node:test";
import { programmingExtensions } from "./linguist.ts";
import { parseJson, record } from "../../lib.ts";
import { configNames, globRegex, schemaEntries, schemaStoreLookup } from "./schemastore.ts";

const catalog = JSON.stringify({
  schemas: [
    { name: "Stylua Config", url: "https://www.schemastore.org/stylua.json", fileMatch: [".stylua.toml", "stylua.toml"] },
    { name: "oxlint", url: "https://www.schemastore.org/configuration_schema.json", fileMatch: ["**/.oxlintrc.json", "**/data/*.json"] },
    { name: "Rubocop", url: "https://www.schemastore.org/rubocop.json", fileMatch: ["*.rubocop.yml"] },
    { name: "Twin", url: "https://www.schemastore.org/dup.json", fileMatch: ["a.json"] },
    { name: "Twin", url: "https://www.schemastore.org/dup2.json", fileMatch: ["b.json"] },
  ],
});

test("config names come from literal file matches of the schema named like the tool", () => {
  const lookup = schemaStoreLookup(catalog);
  assert.deepEqual(configNames(lookup, "stylua"), [".stylua.toml", "stylua.toml"]);
  assert.deepEqual(configNames(lookup, "none", "oxlint"), [".oxlintrc.json"]);
});

test("a schema with only glob matches or no match names nothing, and two matches fail", () => {
  const lookup = schemaStoreLookup(catalog);
  assert.equal(configNames(lookup, "rubocop"), undefined);
  assert.equal(configNames(lookup, "unknown"), undefined);
  assert.throws(() => configNames(lookup, "twin"), /names 2 schemas/);
});

test("only languages typed programming make their extensions executable", () => {
  const extensions = programmingExtensions("JavaScript:\n  type: programming\n  extensions: ['.js', '.mjs']\nJSON:\n  type: data\n  extensions: ['.json']\n");
  assert.deepEqual([...extensions], ["js", "mjs"]);
});

test("a TOML glob becomes a regular expression of the dialect taplo reads, and a glob it cannot convert fails loudly", () => {
  assert.equal(new RegExp(globRegex("**/.cargo/config.toml")).test("/home/a/.cargo/config.toml"), true);
  assert.equal(new RegExp(globRegex("**/.cargo/config.toml")).test("/home/a/.cargo/config.tomls"), false);
  assert.equal(new RegExp(globRegex("pants*.toml")).test("/p/pants.ci.toml"), true);
  assert.equal(new RegExp(globRegex("pyproject.toml")).test("/p/xpyproject.toml"), false);
  assert.throws(() => globRegex("a/!(b).toml"), /does not cover/);
});

const listed = (): unknown[] => {
  const { schemas } = record(parseJson(catalog), "catalog");
  assert.ok(Array.isArray(schemas));
  return schemas;
};

test("every schema with globs is a pointer to the filetypes its globs reach", () => {
  const found = schemaEntries(JSON.stringify({ schemas: listed().slice(0, 3) }), [{ id: "toml", file_types: ["toml"] }, { id: "json", file_types: ["json"] }]);
  assert.deepEqual(found.entries.find((entry) => entry.id === "stylua-config"), { id: "stylua-config", url: "https://www.schemastore.org/stylua.json", file_match: [".stylua.toml", "stylua.toml"], file_match_regex: ["(^|/)\\.stylua\\.toml$", "(^|/)stylua\\.toml$"], filetypes: ["toml"] });
  assert.deepEqual(found.unmatched, ["Rubocop"]);
});
