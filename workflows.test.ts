import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { readYaml } from "./lib.ts";

const DIRECTORY = ".github/workflows";

test("no workflow uses a trigger that GitHub refuses to start on this repository", () => {
  for (const name of readdirSync(DIRECTORY)) {
    const workflow = readYaml(`${DIRECTORY}/${name}`);
    assert.ok(!JSON.stringify(workflow).includes('"pull_request_target"'), `${name} uses pull_request_target, which fails at startup`);
  }
});
