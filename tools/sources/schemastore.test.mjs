import assert from "node:assert/strict";
import { test } from "node:test";
import { programmingExtensions } from "./linguist.mjs";
import { configNames, schemaStoreLookup } from "./schemastore.mjs";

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
