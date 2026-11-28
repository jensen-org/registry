import assert from "node:assert/strict";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { RESOURCES, bundleOf, bundleProblems, buildBundles } from "./bundle.mjs";
import { sha256, validator } from "./lib.mjs";

test("every top level resource gets one bundle and checksums.txt names each by its sha256", () => {
  const files = buildBundles();
  assert.deepEqual([...files.keys()].sort(), [...RESOURCES.map((name) => `${name}.json.zip`), "checksums.txt"].sort());
  const lines = files.get("checksums.txt").toString().trim().split("\n");
  assert.equal(lines.length, RESOURCES.length);
  for (const line of lines) {
    const [hash, name] = line.split("  ");
    assert.equal(sha256(files.get(name)), hash, name);
  }
});

test("building twice gives the same bytes", () => {
  const [first, second] = [buildBundles(), buildBundles()];
  for (const [name, bytes] of first) assert.ok(bytes.equals(second.get(name)), name);
});

test("a bundle unzips to the resource it names and nothing else", () => {
  const files = buildBundles();
  for (const resource of RESOURCES) {
    const unzipped = unzipSync(new Uint8Array(files.get(`${resource}.json.zip`)));
    assert.deepEqual(Object.keys(unzipped), [`${resource}.json`]);
    const parsed = JSON.parse(Buffer.from(unzipped[`${resource}.json`]).toString());
    assert.equal(parsed.resource, resource);
    assert.deepEqual(parsed, JSON.parse(JSON.stringify(bundleOf(resource))));
  }
});

test("the real repository builds without a duplicate id", () => {
  assert.deepEqual(bundleProblems(), []);
});

test("the grammars bundle holds the files its schema describes", () => {
  const check = validator();
  const { installable, buildable } = bundleOf("grammars").data;
  assert.deepEqual(check("grammars", "installableFile")(installable, "installable"), []);
  assert.deepEqual(check("grammars", "buildableFile")(buildable, "buildable"), []);
});
