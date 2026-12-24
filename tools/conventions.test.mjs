import assert from "node:assert/strict";
import { test } from "node:test";
import { readYaml } from "../lib.mjs";
import { linguistLockFiles } from "./sources/linguist.mjs";
import { conventionProblems } from "./validate.mjs";

test("lock file names come out of Linguist's patterns and open patterns are reported", () => {
  const method = (name, pattern) => `    def ${name}_lock?\n      !!name.match(/${pattern}/)\n    end\n`;
  const ruby = method("go", "(Gopkg|glide)\\.lock") + method("bun", "(?:^|\\/)bun\\.lockb?$") + method("mise", "(?:^|\\/)mise(?:\\.[^\\/]+)?\\.lock$");
  const found = linguistLockFiles(ruby);
  assert.deepEqual(found.names.sort(), ["Gopkg.lock", "bun.lock", "bun.lockb", "glide.lock"]);
  assert.equal(found.open.length, 1);
});

test("the published conventions refuse what Jensen cannot read", () => {
  const conventions = readYaml("tools/conventions.yaml");
  assert.deepEqual(conventionProblems(conventions), []);
  const broken = (change) => {
    const copy = structuredClone(conventions);
    change(copy);
    return conventionProblems(copy).length > 0;
  };
  assert.ok(broken((copy) => (copy.run_files[0].format = "rake")));
  assert.ok(broken((copy) => (copy.migrations.hazards[0].hazard = "vacuum")));
  assert.ok(broken((copy) => copy.logs.frames.push("(?<=x)y")));
});
