import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { readYaml } from "./lib.ts";

const DIRECTORY = ".github/workflows";

test("no workflow uses a trigger that GitHub refuses to start on this repository", () => {
  for (const name of readdirSync(DIRECTORY)) {
    const workflow = readYaml(`${DIRECTORY}/${name}`);
    assert.ok(!JSON.stringify(workflow).includes('"pull_request_target"'), `${name} uses pull_request_target, which fails at startup`);
  }
});

test("no workflow or action uses a stored secret, only the token of its own run", () => {
  const files = readdirSync(".github", { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".yml"));
  for (const name of files) {
    const used = [...readFileSync(`.github/${name}`, "utf8").matchAll(/secrets\.(\w+)/g)].map((match) => match[1]);
    assert.deepEqual(used.filter((secret) => secret !== "GITHUB_TOKEN"), [], name);
  }
});
