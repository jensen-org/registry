import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { listOf, readYaml, record } from "./lib.ts";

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

test("a job that may write runs no project or third party code", () => {
  for (const name of readdirSync(DIRECTORY)) {
    const workflow = record(readYaml(`${DIRECTORY}/${name}`), name);
    assert.ok(!JSON.stringify(workflow.permissions ?? {}).includes('"write"'), `${name} grants write to every job`);
    for (const [id, job] of Object.entries(record(workflow.jobs, `${name} jobs`))) {
      const { permissions, steps } = record(job, `${name} ${id}`);
      if (!JSON.stringify(permissions ?? {}).includes('"write"')) continue;
      const executed = listOf(steps, `${name} ${id} steps`).map(({ value }) => {
        const { uses, run } = record(value, `${name} ${id} step`);
        return `${uses ?? ""} ${run ?? ""}`;
      });
      assert.doesNotMatch(JSON.stringify(steps), /"ref":"[^"]*needs\./, `${name} ${id} lets another job choose the code it runs`);
      assert.doesNotMatch(executed.join("\n"), /actions\/(setup|materialize)|\b(npm|npx|node|uvx?|pip|cargo) /, `${name} ${id}`);
    }
  }
});
