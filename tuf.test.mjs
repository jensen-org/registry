import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT, checksummed } from "./lib.mjs";
import { PLUGIN_INDEX_PATH, ROOTS_DIR, SEPARATOR, pluginIndexProblems, stageTargets, targetName, targetPaths, tufProblems } from "./tuf.mjs";

const PLUGINS = Buffer.from('{"plugins":[]}');

test("a signed target name is the registry path with its separators replaced", () => {
  assert.equal(targetName("sparse/pages/servers/0.json"), `sparse${SEPARATOR}pages${SEPARATOR}servers${SEPARATOR}0.json`);
  assert.equal(targetName("index.yaml"), "index.yaml");
});

test("every file the clients read is a signed target", () => {
  const paths = new Set(targetPaths());
  for (const path of checksummed()) assert.ok(paths.has(path), path);
  assert.ok([...paths].some((path) => path.startsWith("sparse/pages/")));
  assert.ok(!paths.has("checksums.txt"));
});

test("the targets, the root chain and the names are consistent", () => {
  assert.deepEqual(tufProblems(), []);
});

test("the committed roots are signed root metadata that list the four roles", () => {
  const files = readdirSync(join(ROOT, ROOTS_DIR));
  assert.ok(files.length > 0);
  for (const file of files) {
    const root = JSON.parse(readFileSync(join(ROOT, ROOTS_DIR, file), "utf8"));
    assert.equal(root.signed._type, "root");
    assert.equal(root.signed.consistent_snapshot, true);
    assert.deepEqual(Object.keys(root.signed.roles).sort(), ["root", "snapshot", "targets", "timestamp"]);
    assert.ok(root.signatures.length >= root.signed.roles.root.threshold);
    assert.ok(!JSON.stringify(root).includes("PRIVATE KEY"));
  }
});

test("staging writes one flat file per target and refuses a folder that is not empty", () => {
  const folder = mkdtempSync(join(tmpdir(), "stage-"));
  try {
    const count = stageTargets(join(folder, "out"), PLUGINS);
    assert.equal(count, targetPaths().length + 1);
    assert.equal(readdirSync(join(folder, "out")).length, count);
    assert.ok(existsSync(join(folder, "out", targetName(PLUGIN_INDEX_PATH))));
    assert.ok(existsSync(join(folder, "out", "tools~packages.yaml")));
    assert.throws(() => stageTargets(join(folder, "out"), PLUGINS), /is not empty/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the plugin index is signed only when it is a JSON plugin list", () => {
  assert.deepEqual(pluginIndexProblems(PLUGINS), []);
  assert.equal(pluginIndexProblems(Buffer.from("{}")).length, 1);
  assert.equal(pluginIndexProblems(Buffer.from("<html>")).length, 1);
  assert.throws(() => stageTargets("/nonexistent-stage", Buffer.from("{}")), /no plugins list/);
});
