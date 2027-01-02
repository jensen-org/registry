//! Guards that one failing upstream keeps its own pin without stopping the others.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { moveEach, moveFolder } from "./keep.ts";

const down = () => Promise.reject(new Error("upstream\nis down"));

test("a failing pin is kept and named while the others move", async () => {
  const kept: string[] = [];
  const results = await moveEach([{ name: "a", previous: "a1", next: down }, { name: "b", previous: "b1", next: () => "b2" }], kept);
  assert.deepEqual(results, ["a1", "b2"]);
  assert.deepEqual(kept, ["- **a** upstream is down"]);
});

test("a run fails when a new pin fails or every pin fails", async () => {
  await assert.rejects(moveEach([{ name: "a", previous: undefined, next: down }], []), /a: upstream/);
  await assert.rejects(moveEach([{ name: "a", previous: 1, next: down }, { name: "b", previous: 2, next: down }], []), /every item failed/);
});

test("a failing folder goes back to what it held", async () => {
  const folder = mkdtempSync(join(tmpdir(), "keep-"));
  writeFileSync(join(folder, "pins.yaml"), "old");
  const kept: string[] = [];
  const moved = await moveFolder({
    folder,
    kept,
    rebuild: async () => {},
    move: () => {
      writeFileSync(join(folder, "pins.yaml"), "half");
      writeFileSync(join(folder, "extra.json"), "{}");
      return down();
    },
  });
  assert.equal(moved, false);
  assert.equal(readFileSync(join(folder, "pins.yaml"), "utf8"), "old");
  assert.deepEqual(readdirSync(folder), ["pins.yaml"]);
  assert.match(kept.join(), /upstream is down/);
  rmSync(folder, { recursive: true });
});
