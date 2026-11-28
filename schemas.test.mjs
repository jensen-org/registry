import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import { architectureFiles, architectureProblems } from "./architecture/validate.mjs";
import { ROOT, readYaml, validator } from "./lib.mjs";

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

test("the grammars schema accepts the published files and refuses a broken entry", () => {
  const check = validator();
  assert.deepEqual(check("grammars", "installableFile")(readYaml("grammars/grammars.yaml"), "grammars.yaml"), []);
  assert.deepEqual(check("grammars", "buildableFile")(readYaml("grammars/buildable.yaml"), "buildable.yaml"), []);
  const broken = { schema_version: 1, grammars: [{ id: "x", version: "branch", source: { repo: "https://gitlab.com/a/b", revision: "main" }, queries: [] }] };
  assert.ok(check("grammars", "buildableFile")(broken, "broken").length >= 3);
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
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
  const tools = schemaOf("tools");
  for (const kind of Object.keys(tools.$defs)) ajv.addSchema(JSON.parse(readFileSync(join(ROOT, "tools/schema", `${kind}.json`), "utf8")));
  ajv.addSchema(tools);
  const servers = ajv.getSchema(`${tools.$id}#/$defs/servers`);
  assert.equal(servers(readYaml("tools/servers.yaml")), true, JSON.stringify(servers.errors));
  assert.equal(servers({ schema_version: 2, servers: [{ nope: true }] }), false);
});
