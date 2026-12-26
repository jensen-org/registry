import assert from "node:assert/strict";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { INDEX_FILE, RESOURCES, bundleOf, bundleProblems, buildBundles } from "./bundle.ts";
import { architectureCheck } from "./architecture/validate.ts";
import { parseJson, record, sha256, validator } from "./lib.ts";

test("every top level resource gets one bundle and checksums.txt names each by its sha256", () => {
  const files = buildBundles();
  assert.deepEqual([...files.keys()].sort(), [...RESOURCES.map((name) => `${name}.json.zip`), INDEX_FILE, "checksums.txt"].sort());
  const lines = files.get("checksums.txt")!.toString().trim().split("\n");
  assert.equal(lines.length, RESOURCES.length + 1);
  for (const line of lines) {
    const [hash, name] = line.split("  ");
    assert.equal(sha256(files.get(name!)!), hash, name);
  }
});

test("building twice gives the same bytes", () => {
  const [first, second] = [buildBundles(), buildBundles()];
  for (const [name, bytes] of first) assert.ok(bytes.equals(second.get(name)!), name);
});

test("a bundle unzips to the resource it names and nothing else", () => {
  const files = buildBundles();
  for (const resource of RESOURCES) {
    const unzipped = unzipSync(new Uint8Array(files.get(`${resource}.json.zip`)!));
    assert.deepEqual(Object.keys(unzipped), [`${resource}.json`]);
    const parsed = record(parseJson(Buffer.from(unzipped[`${resource}.json`]!).toString()), resource);
    assert.equal(parsed.resource, resource);
    assert.deepEqual(parsed, JSON.parse(JSON.stringify(bundleOf(resource))));
  }
});

test("the real repository builds without a duplicate id", () => {
  assert.deepEqual(bundleProblems(), []);
});

test("the tools bundle carries the merged architecture catalog its schema describes", () => {
  const { architecture } = bundleOf("tools").data;
  assert.equal(architecture.schema_version, 1);
  assert.ok(architecture.types.some((entry) => entry.type === "google_container_cluster"));
  assert.ok(architecture.types.some((entry) => entry.type === "kubernetes_deployment_v1"));
  assert.deepEqual(architectureCheck()("architectureBundle", architecture, "architecture"), []);
});

test("the grammars bundle holds the files its schema describes", () => {
  const check = validator();
  const data = bundleOf("grammars").data;
  assert.deepEqual(Object.keys(data), ["installable"], "the pins are a CI input and never ship");
  assert.deepEqual(check("grammars", "installableFile")(data.installable, "installable"), []);
});
