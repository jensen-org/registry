import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { parseJson, shape } from "./lib.ts";

const folder = fileURLToPath(new URL("./.github/workflows/", import.meta.url));
const localActions = readdirSync(fileURLToPath(new URL("./.github/actions/", import.meta.url))).map((name) => fileURLToPath(new URL(`./.github/actions/${name}/action.yml`, import.meta.url)));
const text = { type: "string" } as const;
const strings = { elements: text } as const;
const open = { additionalProperties: true } as const;
const stepShape = {
  optionalProperties: { id: text, name: text, uses: text, run: text, if: {}, env: { values: {} }, with: { values: {} }, "continue-on-error": {} },
  ...open,
} as const;
const workflowShape = shape({
  properties: {
    jobs: {
      values: {
        properties: { steps: { elements: stepShape } },
        optionalProperties: {
          if: text,
          needs: {},
          permissions: {},
          strategy: { optionalProperties: { "fail-fast": { type: "boolean" }, matrix: { optionalProperties: { include: text }, ...open } }, ...open },
          "continue-on-error": {},
        },
        ...open,
      },
    },
  },
  optionalProperties: { on: { optionalProperties: { push: { optionalProperties: { branches: strings }, ...open } }, ...open }, concurrency: {}, permissions: {} },
  ...open,
});
const issuesShape = shape({ optionalProperties: { blank_issues_enabled: { type: "boolean" }, body: { elements: {} } }, ...open });
const load = (name: string) => workflowShape(parse(readFileSync(`${folder}${name}`, "utf8"), { strict: true, uniqueKeys: true }), name);

test("every workflow is valid yaml without duplicate keys", () => {
  for (const name of readdirSync(folder).filter((file) => /\.ya?ml$/.test(file))) {
    assert.doesNotThrow(() => load(name), name);
  }
});

test("the scheduled track runs on the branch its pull request targets", () => {
  const workflow = load("track.yml");
  const steps = workflow.jobs.track!.steps;
  const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  const pullRequest = steps.find((step) => step.uses?.startsWith("peter-evans/create-pull-request@"));
  assert.equal(checkout!.with!.ref, pullRequest!.with!.base);
});

test("one workflow builds and publishes the grammars, on a push and by hand, never from a pull request", () => {
  const workflow = load("grammars.yml");
  assert.deepEqual(Object.keys(workflow.on!).sort(), ["push", "workflow_dispatch"]);
  assert.deepEqual(workflow.on!.push!.branches, ["develop", "main"]);
  assert.deepEqual(workflow.concurrency, { group: "grammars", "cancel-in-progress": false });
  for (const other of readdirSync(folder).filter((file) => /\.ya?ml$/.test(file) && file !== "grammars.yml")) {
    assert.ok(!/registry\.ts (build|record)|gh release create "\$tag" dist\/grammars/.test(readFileSync(`${folder}${other}`, "utf8")), `${other} builds or publishes grammars`);
  }
});

test("the grammar build runs upstream code with a read only token and the publish job never builds", () => {
  const workflow = load("grammars.yml");
  const { plan, build, publish } = workflow.jobs as Record<"plan" | "build" | "publish", (typeof workflow.jobs)[string]>;
  assert.deepEqual(workflow.permissions, { contents: "read" });
  assert.equal(build.permissions, undefined, "the build job keeps the read only default");
  assert.ok(!JSON.stringify(build).includes("REGISTRY_BUMP_TOKEN") && !JSON.stringify(build).includes("secrets."));
  assert.ok(!build.steps.some((step) => /gh release/.test(step.run ?? "")));
  assert.ok(!publish.steps.some((step) => /registry\.ts build/.test(step.run ?? "")));
  assert.equal(plan.if, "github.ref == 'refs/heads/develop'");
  assert.match(plan.steps.find((step) => step.id === "plan")!.run!, /registry\.ts plan 16/);
  assert.equal(build.strategy!["fail-fast"], false);
  assert.match(build.strategy!.matrix!.include!, /fromJSON\(needs\.plan\.outputs\.shards\)/);
  assert.deepEqual(publish.needs, ["plan", "build"], "publish waits for every shard");
  const install = build.steps.find((step) => /sha256sum -c/.test(step.run ?? ""))!.run!;
  assert.equal((install.match(/sha256sum -c/g) ?? []).length, 2, "both the CLI and the wasi-sdk are checked against a pinned digest");
});

test("a push to main verifies the ledger against the assets built on develop and promotes them, and never builds", () => {
  const { verify, promote, plan, build, publish } = load("grammars.yml").jobs as Record<"verify" | "promote" | "plan" | "build" | "publish", ReturnType<typeof load>["jobs"][string]>;
  assert.equal(verify.if, "github.ref == 'refs/heads/main'");
  assert.ok(verify.steps.some((step) => /registry\.ts verify-built/.test(step.run ?? "")));
  assert.equal(promote.needs, "verify");
  assert.deepEqual(promote.permissions, { contents: "write" });
  assert.ok(!promote.steps.some((step) => step.uses?.startsWith("actions/checkout@")), "the write token never runs repository code");
  for (const job of [plan, build, publish]) assert.ok(JSON.stringify(job).includes("develop") && !JSON.stringify(job).includes("ref: main"), "building and publishing read develop only");
});

test("the nightly track needs no grammar build toolchain", () => {
  const steps = load("track.yml").jobs.track!.steps;
  assert.ok(!steps.some((step) => /wasi-sdk|tree-sitter-cli/.test(step.run ?? "")));
});

test("pull requests from outside the organisation are closed and suggestions go through an issue form", () => {
  const workflow = load("close-outside-prs.yml");
  assert.deepEqual(Object.keys(workflow.on!), ["schedule", "workflow_dispatch"], "GitHub blocks pull_request_target on public repositories by default");
  const job = workflow.jobs.close!;
  assert.equal(job.steps.some((step) => step.uses?.startsWith("actions/checkout@")), false, "never check out the pull request code");
  assert.doesNotMatch(job.steps.map((step) => step.run ?? "").join("\n"), /author_association/, "a private organisation member is not reported as a member, so access is read from the permission API");
  const script = job.steps.map((step) => step.run ?? "").join("\n");
  assert.match(script, /collaborators\/\$AUTHOR\/permission/);
  assert.match(script, /admin\|maintain\|write\) continue/);
  assert.match(script, /is_bot/);
  assert.doesNotMatch(script, /permission=none|\|\|/, "a failed lookup fails the job instead of deciding");
  const issues = fileURLToPath(new URL("./.github/ISSUE_TEMPLATE/", import.meta.url));
  assert.equal(issuesShape(parse(readFileSync(`${issues}config.yml`, "utf8")), "config.yml").blank_issues_enabled, false);
  assert.ok(issuesShape(parse(readFileSync(`${issues}suggest-an-entry.yml`, "utf8")), "suggest-an-entry.yml").body!.length > 0);
});

test("the release publishes the bundles of main as the latest release and of develop as a prerelease, and nothing but the token reaches it", () => {
  const workflow = load("release.yml");
  assert.deepEqual(workflow.on!.push!.branches, ["main", "develop"]);
  const steps = workflow.jobs.release!.steps;
  assert.equal(steps.find((step) => step.uses?.startsWith("actions/checkout@"))!.with!.ref, "${{ github.ref_name }}");
  const index = (match: string) => steps.findIndex((step) => step.run === match);
  assert.ok(index("npm test") >= 0 && index("npm test") < index("node registry.ts bundle"), "the tests gate the bundles");
  assert.ok(index("node registry.ts validate --online") >= 0 && index("node registry.ts validate --online") < index("node registry.ts bundle"), "the online validation gates the bundles");
  const publish = steps.find((step) => /gh release create/.test(step.run ?? ""));
  assert.match(publish!.run!, /dist\/\*/);
  assert.deepEqual(Object.keys(publish!.env!), ["GH_TOKEN"]);
  assert.ok(!/secrets\./.test(JSON.stringify(workflow)), "the release uses only the workflow token");
});

test("every action is pinned to a commit with its tag in a comment and no node version is typed", () => {
  for (const name of [...readdirSync(folder).filter((file) => /\.ya?ml$/.test(file)).map((file) => `${folder}${file}`), ...localActions]) {
    const text = readFileSync(name, "utf8");
    for (const line of text.split("\n").filter((entry) => /^\s*-?\s*uses: [^.]/.test(entry))) {
      assert.match(line, /uses: [^@\s]+@[0-9a-f]{40} # v?\d/, `${name}: ${line.trim()}`);
    }
    assert.doesNotMatch(text, /node-version: \d/, `${name} types a node version`);
  }
});

test("dependencies and actions move in their own job, behind the same cooldown, and never next to a project script", () => {
  const steps = load("deps.yml").jobs.deps!.steps;
  const ncu = steps.findIndex((step) => /ncu --upgrade --cooldown 7/.test(step.run ?? ""));
  const pinact = steps.findIndex((step) => step.uses?.startsWith("suzuki-shunsuke/pinact-action@"));
  assert.ok(ncu >= 0 && pinact >= 0);
  assert.equal(steps[pinact]!.with!.min_age, 7);
  assert.equal(steps[pinact]!.with!.update, true);
  assert.ok(!steps.some((step) => /registry\.ts/.test(step.run ?? "")), "no registry code may run in the deps job");
  const track = load("track.yml").jobs.track!.steps;
  assert.ok(!track.some((step) => /ncu|pinact/.test(`${step.run ?? ""}${step.uses ?? ""}`)), "the track job never bumps dependencies");
  assert.match(readFileSync(fileURLToPath(new URL("./.npmrc", import.meta.url)), "utf8"), /^min-release-age=7$/m);
});

test("validate fails when an action is not pinned", () => {
  const steps = load("validate.yml").jobs.validate!.steps;
  const pinact = steps.findIndex((step) => step.uses?.startsWith("suzuki-shunsuke/pinact-action@"));
  assert.ok(pinact >= 0);
  assert.equal(steps[pinact + 1]!.run, "git diff --exit-code .github");
});

test("the track job provides uv before it locks a pypi mcp server", () => {
  const steps = load("track.yml").jobs.track!.steps;
  const uv = steps.findIndex((step) => step.uses?.startsWith("astral-sh/setup-uv@"));
  const track = steps.findIndex((step) => step.run === "node registry.ts track");
  assert.ok(uv >= 0 && uv < track);
});

test("the release verifies the immutable release it just published", () => {
  const run = load("release.yml").jobs.release!.steps.find((step) => /gh release create/.test(step.run ?? ""))!.run!;
  assert.ok(run.indexOf("gh release verify") > run.indexOf("gh release create"));
});

test("no workflow hides a failure", () => {
  for (const name of readdirSync(folder).filter((file) => /\.ya?ml$/.test(file))) {
    const workflow = load(name);
    for (const [jobName, job] of Object.entries(workflow.jobs)) {
      assert.equal(job["continue-on-error"], undefined, `${name} ${jobName} continues on error`);
      for (const step of job.steps ?? []) {
        const label = `${name} ${jobName} ${step.name ?? step.uses ?? step.run?.slice(0, 30)}`;
        assert.equal(step["continue-on-error"], undefined, `${label} continues on error`);
        assert.doesNotMatch(step.run ?? "", /\|\|\s*(true|:|exit 0)\b/, `${label} swallows an exit status`);
        assert.doesNotMatch(String(step.if ?? ""), /always\(\)/, `${label} runs after a failure and can hide it`);
      }
    }
  }
});

test("a failed validation or release never replaces the published catalog", () => {
  const steps = load("release.yml").jobs.release!.steps;
  const run = steps.find((step) => /gh release create/.test(step.run ?? ""))!.run!;
  assert.match(run, /set -euo pipefail/);
  assert.ok(run.indexOf("--draft") > 0 && run.indexOf("--draft=false") > run.indexOf("diff expected.txt published.txt"), "the release stays a draft until its digests match");
});

test("every workflow sets up node and the dependencies through the one composite action", () => {
  for (const name of ["validate.yml", "release.yml", "track.yml", "deps.yml"]) {
    const steps = Object.values(load(name).jobs).flatMap((job) => job.steps);
    assert.equal(steps.filter((step) => step.uses === "./.github/actions/setup").length, 1, name);
    assert.ok(!steps.some((step) => step.uses?.startsWith("actions/setup-node@") || /npm ci/.test(step.run ?? "")), `${name} repeats the setup`);
  }
});

test("every job that validates, bundles or reads the derived tables materializes them first", () => {
  const readers = /registry\.ts (validate|bundle|queries|verify-built)\b/;
  for (const name of readdirSync(folder).filter((file) => /\.ya?ml$/.test(file))) {
    for (const [jobName, job] of Object.entries(load(name).jobs)) {
      const steps = job.steps ?? [];
      const first = steps.findIndex((step) => readers.test(step.run ?? ""));
      if (first === -1) continue;
      const materialized = steps.findIndex((step) => step.uses === "./.github/actions/materialize" || /registry\.ts track/.test(step.run ?? ""));
      assert.ok(materialized !== -1 && materialized < first, `${name} ${jobName} reads the derived tables before building them`);
    }
  }
});
