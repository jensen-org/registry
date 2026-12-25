import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { isRecord, record } from "../../lib.ts";
import { DESCRIPTION_LIMIT, headCommit, hoistRepeats, localized, nest, pinnedUrl, prune, readIndex, readSettingsSchemas, settingsSchema } from "./settings.ts";

const lua = `local index = {
  rust_analyzer = 'https://raw.githubusercontent.com/rust-analyzer/rust-analyzer/master/editors/code/package.json',
  zls = 'https://raw.githubusercontent.com/zigtools/zls/master/schema.json',
  lua_ls = 'https://raw.githubusercontent.com/LuaLS/vscode-lua/master/package.json',
  gone = 'https://raw.githubusercontent.com/example/gone/master/package.json',
}

local overrides = {
  lua_ls = {
    translate = true,
  },
  zls = {
    prefix = 'zls.',
  },
}
`;

const at = (value: unknown, ...path: string[]) => path.reduce<unknown>((held, key) => (isRecord(held) ? held[key] : undefined), value);
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

test("the index names every server with its prefix and translation flag", () => {
  const index = readIndex(lua);
  assert.equal(index.size, 4);
  assert.equal(index.get("zls")!.prefix, "zls.");
  assert.equal(index.get("lua_ls")!.translate, true);
  assert.equal(index.get("rust_analyzer")!.prefix, undefined);
});

test("an index with no servers fails instead of yielding nothing", () => {
  assert.throws(() => readIndex("local x = 1\n"), /lists no servers/);
});

test("dotted keys become nested objects", () => {
  const schema = nest({ "a.b.c": { type: "string" }, "a.d": { type: "number" }, top: { type: "boolean" } });
  assert.deepEqual(at(schema, "properties", "a", "properties", "b", "properties", "c"), { type: "string" });
  assert.deepEqual(at(schema, "properties", "a", "properties", "d"), { type: "number" });
  assert.deepEqual(at(schema, "properties", "top"), { type: "boolean" });
});

test("a key that is both a setting and a parent keeps both", () => {
  const schema = nest({ "a.b": { type: "string" }, a: { type: "object", description: "parent" } });
  assert.equal(at(schema, "properties", "a", "description"), "parent");
  assert.deepEqual(at(schema, "properties", "a", "properties", "b"), { type: "string" });
});

test("a segment naming an object member is published as its own key and never reaches the builtin", () => {
  const schema = nest({ "a.toString.b": { type: "string" }, "a.constructor": { type: "number" } });
  assert.deepEqual(at(schema, "properties", "a", "properties", "toString", "properties", "b"), { type: "string" });
  assert.deepEqual(at(schema, "properties", "a", "properties", "constructor"), { type: "number" });
  assert.ok(!Object.hasOwn(Object.prototype.toString, "properties"));
  assert.throws(() => nest({ "a.__proto__.c": { type: "string" } }), /__proto__/);
});

test("pruning keeps the guiding fields and cuts a long description", () => {
  const long = "x".repeat(DESCRIPTION_LIMIT * 2);
  const out = prune({ type: "string", markdownDescription: long, description: "plain", default: "a", enum: ["a", "b"], scope: "window", order: 4, enumDescriptions: ["x", "y"] });
  assert.deepEqual(Object.keys(record(out, "schema node")).sort(), ["default", "description", "enum", "type"]);
  assert.equal(String(at(out, "description")).length, DESCRIPTION_LIMIT);
  assert.ok(String(at(out, "description")).endsWith("…"));
});

test("pruning reaches nested items and properties", () => {
  const out = prune({ type: "array", items: { type: "string", scope: "x", description: "item" }, properties: { inner: { type: "number", order: 1 } } });
  assert.deepEqual(at(out, "items"), { description: "item", type: "string" });
  assert.deepEqual(at(out, "properties", "inner"), { type: "number" });
});

test("contributes.configuration may be one section or a list", () => {
  const one = { contributes: { configuration: { properties: { "s.a": { type: "string" } } } } };
  const many = { contributes: { configuration: [{ properties: { "s.a": { type: "string" } } }, { properties: { "s.b": { type: "number" } } }] } };
  assert.deepEqual(Object.keys(record(at(settingsSchema(one), "properties", "s", "properties"), "schema node")), ["a"]);
  assert.deepEqual(Object.keys(record(at(settingsSchema(many), "properties", "s", "properties"), "schema node")), ["a", "b"]);
});

test("a prefix is put in front of every key", () => {
  const schema = settingsSchema({ properties: { enable: { type: "boolean" } } }, { prefix: "zls." });
  assert.deepEqual(at(schema, "properties", "zls", "properties", "enable"), { type: "boolean" });
});

test("the $schema key is not a setting", () => {
  const schema = settingsSchema({ properties: { $schema: { type: "string" }, a: { type: "string" } } });
  assert.deepEqual(Object.keys(record(at(schema, "properties"), "schema node")), ["a"]);
});

test("a document with no configuration fails loudly", () => {
  assert.throws(() => settingsSchema({ name: "x" }), /no contributes.configuration/);
  assert.throws(() => settingsSchema({ contributes: { configuration: { properties: {} } } }), /declares no settings/);
});

test("a translation key the nls table lacks fails instead of shipping the raw key", () => {
  assert.throws(() => localized({ description: "%missing%" }, {}), /no translation/);
});

test("localized descriptions are looked up in the nls table", () => {
  const out = localized({ description: "%a.b%", nested: { markdownDescription: "%c%", other: "%keep%" } }, { "a.b": "Hello", c: { message: "World" } });
  assert.equal(at(out, "description"), "Hello");
  assert.equal(at(out, "nested", "markdownDescription"), "World");
  assert.equal(at(out, "nested", "other"), "%keep%");
});

const pages: Record<string, string> = {
  "https://raw.githubusercontent.com/rust-analyzer/rust-analyzer/master/editors/code/package.json": JSON.stringify({ contributes: { configuration: { properties: { "rust-analyzer.check.command": { type: "string", default: "check" } } } } }),
  "https://raw.githubusercontent.com/zigtools/zls/master/schema.json": JSON.stringify({ properties: { enable_snippets: { type: "boolean" } } }),
  "https://raw.githubusercontent.com/LuaLS/vscode-lua/master/package.json": JSON.stringify({ contributes: { configuration: { properties: { "Lua.runtime.version": { type: "string", description: "%lua.version%" } } } } }),
  "https://raw.githubusercontent.com/LuaLS/vscode-lua/master/package.nls.json": JSON.stringify({ "lua.version": "Runtime version" }),
};
const COMMIT = "a".repeat(40);
const serve = (table: Record<string, string>) => async (url: string) => {
  const plain = url.replace(`/${COMMIT}/`, "/master/");
  if (!(plain in table)) throw new Error(`404 ${url}`);
  return Buffer.from(table[plain]!);
};
const options = (table: Record<string, string>, extra: Parameters<typeof readSettingsSchemas>[2] = {}) => ({ fetchBytes: serve(table), resolveCommit: async () => COMMIT, ...extra });
const ZLS = "https://raw.githubusercontent.com/zigtools/zls/master/schema.json";

test("a branch url is rewritten to the commit it was read from", () => {
  assert.equal(pinnedUrl(ZLS, COMMIT), `https://raw.githubusercontent.com/zigtools/zls/${COMMIT}/schema.json`);
  assert.equal(pinnedUrl("https://raw.githubusercontent.com/a/b/refs/heads/main/x/y.json", COMMIT), `https://raw.githubusercontent.com/a/b/${COMMIT}/x/y.json`);
  assert.throws(() => pinnedUrl("https://example.test/x.json", COMMIT), /not a raw.githubusercontent.com url/);
});

test("schemas are built for servers the registry has and the rest are reported skipped", async () => {
  const { schemas, pins, skipped } = await readSettingsSchemas(lua, new Set(["rust_analyzer", "zls", "lua_ls"]), options(pages, { repin: true }));
  assert.deepEqual([...schemas.keys()], ["lua_ls", "rust_analyzer", "zls"]);
  assert.equal(at(schemas.get("lua_ls"), "properties", "Lua", "properties", "runtime", "properties", "version", "description"), "Runtime version");
  assert.equal(at(schemas.get("zls"), "properties", "zls", "properties", "enable_snippets", "type"), "boolean");
  assert.deepEqual(skipped, ["gone"]);
  assert.equal(pins.size, 4);
  assert.deepEqual(pins.get(ZLS), { commit: COMMIT, sha256: digest(pages[ZLS]!) });
});

test("a source that cannot be fetched fails the whole run and names it", async () => {
  const table = { ...pages };
  delete table[ZLS];
  await assert.rejects(readSettingsSchemas(lua, new Set(["rust_analyzer", "zls"]), options(table, { repin: true })), /zls \(https:\/\/raw.githubusercontent.com\/zigtools\/zls\/master\/schema.json\): 404/);
});

test("a source that is not a settings document fails the whole run", async () => {
  await assert.rejects(readSettingsSchemas(lua, new Set(["zls"]), options({ ...pages, [ZLS]: "{}" }, { repin: true })), /zls .*no contributes.configuration/);
});

test("a pinned run reads the pinned commit and never asks for a new one", async () => {
  const pinned = new Map([[ZLS, { commit: COMMIT, sha256: digest(pages[ZLS]!) }]]);
  const asked: string[] = [];
  const run = await readSettingsSchemas(lua, new Set(["zls"]), { known: pinned, fetchBytes: async (url: string) => (asked.push(url), Buffer.from(pages[ZLS]!)), resolveCommit: async () => assert.fail("resolved a commit") });
  assert.deepEqual(asked, [pinnedUrl(ZLS, COMMIT)]);
  assert.equal(run.schemas.size, 1);
});

test("bytes that no longer match the pinned sha256 fail the run", async () => {
  const pinned = new Map([[ZLS, { commit: COMMIT, sha256: digest("old") }]]);
  await assert.rejects(readSettingsSchemas(lua, new Set(["zls"]), options(pages, { known: pinned })), /no longer matches its pinned sha256/);
});

test("a source that was never pinned fails unless the run re-pins", async () => {
  await assert.rejects(readSettingsSchemas(lua, new Set(["zls"]), options(pages)), /is not pinned/);
});

test("a subtree repeated in one schema becomes one definition and the schema keeps its meaning", () => {
  const big = { type: "object", properties: { a: { type: "string" }, b: { type: "number" }, c: { enum: ["x", "y"] }, d: { type: "boolean" } } };
  const out = hoistRepeats({ type: "object", properties: { one: big, two: big, three: { type: "string" } } });
  const [name] = Object.keys(record(out.$defs, "schema node"));
  assert.deepEqual(at(out, "properties", "one"), { $ref: `#/$defs/${name}` });
  assert.deepEqual(at(out, "properties", "two"), at(out, "properties", "one"));
  assert.deepEqual(at(out, "$defs", name!), big);
  assert.deepEqual(at(out, "properties", "three"), { type: "string" });
  assert.equal(hoistRepeats({ type: "object", properties: { only: big } }).$defs, undefined);
});

test("a branch is resolved through the branches endpoint, which follows a renamed default branch", async () => {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  process.env.GITHUB_TOKEN ??= "test";
  globalThis.fetch = async (url) => (asked.push(String(url)), new Response(JSON.stringify({ name: "main", commit: { sha: "a".repeat(40) } }), { status: 200, headers: { "content-type": "application/json" } }));
  try {
    assert.equal(await headCommit("https://raw.githubusercontent.com/bash-lsp/bash-language-server/master/vscode-client/package.json"), "a".repeat(40));
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(asked, ["https://api.github.com/repos/bash-lsp/bash-language-server/branches/master"]);
});
