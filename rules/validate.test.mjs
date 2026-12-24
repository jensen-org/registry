import assert from "node:assert/strict";
import { test } from "node:test";
import { readYaml } from "../lib.mjs";
import { linguistLockFiles } from "../tools/sources/linguist.mjs";
import { missingRules, ruleNames, ruleProblems } from "./validate.mjs";

test("lock file names come out of Linguist's patterns and open patterns are reported", () => {
  const method = (name, pattern) => `    def ${name}_lock?\n      !!name.match(/${pattern}/)\n    end\n`;
  const ruby = method("go", "(Gopkg|glide)\\.lock") + method("bun", "(?:^|\\/)bun\\.lockb?$") + method("mise", "(?:^|\\/)mise(?:\\.[^\\/]+)?\\.lock$");
  const found = linguistLockFiles(ruby);
  assert.deepEqual(found.names.sort(), ["Gopkg.lock", "bun.lock", "bun.lockb", "glide.lock"]);
  assert.equal(found.open.length, 1);
});

test("every rules file passes and what Jensen cannot read is refused", () => {
  assert.equal(missingRules(ruleNames().filter((name) => name !== "guard")).length, 1);
  for (const name of ruleNames()) assert.deepEqual(ruleProblems(name, readYaml(`rules/${name}.yaml`)), [], name);
  const broken = (name, change) => {
    const copy = structuredClone(readYaml(`rules/${name}.yaml`));
    change(copy);
    return ruleProblems(name, copy).length > 0;
  };
  assert.ok(broken("run-files", (copy) => (copy.run_files[0].format = "rake")));
  assert.ok(broken("migrations", (copy) => (copy.migrations.hazards[0].hazard = "vacuum")));
  assert.ok(broken("logs", (copy) => copy.logs.frames.push("(?<=x)y")));
  assert.ok(broken("guard", (copy) => (copy.guard.programs[0].reads = [])));
  assert.ok(broken("generated-files", (copy) => copy.generated_files.markers.push("(?!x)")));
  assert.ok(broken("guard", (copy) => delete copy.guard.tiers));
  assert.ok(broken("environment", (copy) => delete copy.environment.dangerous));
});
