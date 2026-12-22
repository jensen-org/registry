import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { architectureFiles, architectureProblems } from "./architecture/validate.mjs";
import { ROOT, readYaml, schemaCheck, validator } from "./lib.mjs";

const RESOURCES = ["agents", "clients", "grammars", "integrations", "mcp", "plugins", "runtimes", "skills", "tools"];
const schemaOf = (resource) => JSON.parse(readFileSync(join(ROOT, resource, "schema.json"), "utf8"));

test("each top level resource has one schema of its own that names itself", () => {
  for (const resource of RESOURCES) {
    assert.ok(existsSync(join(ROOT, resource, "schema.json")), `${resource}/schema.json is missing`);
    const schema = schemaOf(resource);
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema", resource);
    assert.equal(schema.$id, `https://github.com/jensen-org/registry/${resource}/schema.json`, resource);
  }
});

test("the grammars schema refuses a broken entry", () => {
  const check = validator();
  const broken = { schema_version: 1, grammars: [{ id: "x", version: "branch", source: { repo: "https://bitbucket.org/a/b", revision: "main" }, queries: [] }] };
  assert.ok(check("grammars", "pinsFile")(broken, "broken").length >= 3);
});

test("the architecture schema accepts the published files and each rule refuses a broken one", () => {
  const files = architectureFiles();
  assert.deepEqual(architectureProblems(files), []);
  const broken = [{ path: "architecture/google.yaml", entry: { schema_version: 1, provider: "google", types: [{ type: "google_a", service: "A", purpose: "A", role: "network", group_parent: ["google_missing"] }] } }];
  const problems = architectureProblems(broken);
  assert.ok(problems.some((problem) => problem.includes("needs group_parent and parent_ref together")));
  assert.ok(problems.some((problem) => problem.includes("google_missing, which no file maps")));
  assert.ok(architectureProblems([{ path: "architecture/google.yaml", entry: { schema_version: 1, provider: "google", types: [{ type: "google_a", service: "A", purpose: "A", role: "bogus", icon: "x" }] } }]).length >= 2);
});

test("the tools schema reaches every kind and refuses a broken server file", () => {
  const servers = schemaCheck("tools/schema/servers.json");
  assert.ok(servers({ schema_version: 2, servers: [{ nope: true }] }, "broken").length > 0);
});

test("an entry marked not runnable must say why, and a reason without the mark is refused", () => {
  const linters = schemaCheck("tools/schema/linters.json");
  const file = (entry) => ({ schema_version: 5, upstream: {}, linters: [{ id: "x", ...entry }] });
  assert.deepEqual(linters(file({ runnable: false, unavailable: [{ cause: "missing_field", detail: "parser" }] }), "ok"), []);
  assert.ok(linters(file({ runnable: false }), "no reason").length > 0);
  assert.ok(linters(file({ unavailable: [{ cause: "missing_field", detail: "parser" }] }), "no mark").length > 0);
  assert.ok(linters(file({ runnable: false, unavailable: [{ cause: "other", detail: "x" }] }), "unknown cause").length > 0);
});

test("the clients schema carries lock files as plain file names and the published clients declare the eight the app used to hand keep", () => {
  const client = schemaCheck("clients/schema.json");
  assert.ok(client({ id: "x", kind: "package-manager", lock_files: ["a/b"] }, "broken").some((problem) => problem.includes("lock_files")));
  const declared = new Set();
  for (const name of ["npm", "cargo", "pypi", "gem", "composer"]) {
    const entry = readYaml(`clients/${name}.yaml`);
    for (const file of entry.lock_files ?? []) declared.add(file);
  }
  assert.deepEqual([...declared].sort(), ["Cargo.lock", "Gemfile.lock", "Pipfile.lock", "composer.lock", "package-lock.json", "pnpm-lock.yaml", "poetry.lock", "yarn.lock"]);
});
