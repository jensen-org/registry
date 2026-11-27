import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "./lib.mjs";
import { ROOTS_DIR, SEPARATOR, stageTargets, targetName, targetPaths, tufProblems } from "./tuf.mjs";

test("a signed target name is the registry path with its separators replaced", () => {
  assert.equal(targetName("sparse/pages/servers/0.json"), `sparse${SEPARATOR}pages${SEPARATOR}servers${SEPARATOR}0.json`);
  assert.equal(targetName("index.yaml"), "index.yaml");
});

test("the one signed target is the checksums.txt that lists every bundle", () => {
  assert.deepEqual(targetPaths(), ["checksums.txt"]);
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

test("staging writes the built checksums.txt and refuses a folder that is not empty", () => {
  const folder = mkdtempSync(join(tmpdir(), "stage-"));
  try {
    assert.equal(stageTargets(join(folder, "out")), 1);
    assert.deepEqual(readdirSync(join(folder, "out")), ["checksums.txt"]);
    assert.ok(readFileSync(join(folder, "out", "checksums.txt"), "utf8").includes("tools.json.zip"));
    assert.throws(() => stageTargets(join(folder, "out")), /is not empty/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
