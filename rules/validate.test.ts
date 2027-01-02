import assert from "node:assert/strict";
import { test } from "node:test";
import { shape } from "../lib.ts";
import { linguistLockFiles } from "../tools/sources/linguist.ts";
import { missingInterpreters, missingRules, readRule, ruleNames, ruleProblems } from "./validate.ts";

const strings = { elements: { type: "string" } } as const;
const open = { additionalProperties: true } as const;
const mutable = shape({
  optionalProperties: {
    run_files: { elements: { properties: { format: { type: "string" } }, ...open } },
    migrations: { properties: { hazards: { elements: { properties: { hazard: { type: "string" } }, ...open } } }, ...open },
    logs: { properties: { frames: strings }, ...open },
    guard: { optionalProperties: { programs: { elements: { optionalProperties: { reads: strings }, ...open } }, tiers: {} }, ...open },
    generated_files: { properties: { markers: strings }, ...open },
    environment: { optionalProperties: { dangerous: {} }, ...open },
  },
  additionalProperties: true,
});
type Mutable = ReturnType<typeof mutable>;
const shellsShape = shape({
  properties: { profiles: { elements: { properties: { shells: strings }, ...open } }, interpreters: strings },
  additionalProperties: true,
});

test("lock file names come out of Linguist's patterns and open patterns are reported", () => {
  const method = (name: string, pattern: string) => `    def ${name}_lock?\n      !!name.match(/${pattern}/)\n    end\n`;
  const ruby = method("go", "(Gopkg|glide)\\.lock") + method("bun", "(?:^|\\/)bun\\.lockb?$") + method("mise", "(?:^|\\/)mise(?:\\.[^\\/]+)?\\.lock$");
  const found = linguistLockFiles(ruby);
  assert.deepEqual(found.names.sort(), ["Gopkg.lock", "bun.lock", "bun.lockb", "glide.lock"]);
  assert.equal(found.open.length, 1);
});

test("every rules file passes and what Jensen cannot read is refused", () => {
  assert.equal(missingRules(ruleNames().filter((name) => name !== "guard")).length, 1);
  for (const name of ruleNames()) assert.deepEqual(ruleProblems(name, readRule(name)), [], name);
  const broken = (name: string, change: (copy: Mutable) => unknown) => {
    const copy = mutable(structuredClone(readRule(name)), name);
    change(copy);
    return ruleProblems(name, copy).length > 0;
  };
  assert.ok(broken("run-files", (copy) => (copy.run_files![0]!.format = "rake")));
  assert.ok(broken("migrations", (copy) => (copy.migrations!.hazards[0]!.hazard = "vacuum")));
  assert.ok(broken("logs", (copy) => copy.logs!.frames.push("(?<=x)y")));
  assert.ok(broken("guard", (copy) => (copy.guard!.programs![0]!.reads = [])));
  assert.ok(broken("generated-files", (copy) => copy.generated_files!.markers.push("(?!x)")));
  assert.ok(broken("guard", (copy) => delete copy.guard!.tiers));
  assert.ok(broken("environment", (copy) => delete copy.environment!.dangerous));
});

test("every shell with a profile stays a known interpreter", () => {
  const shells = shellsShape(readRule("shells").shells, "shells");
  assert.deepEqual(missingInterpreters(shells), []);
  assert.equal(missingInterpreters({ ...shells, interpreters: shells.interpreters.filter((name) => name !== "tcsh") }).length, 1);
});

const secretive = shape({ properties: { guard: { properties: { programs: { elements: { properties: { name: { type: "string" } }, optionalProperties: { secret_operations: { elements: strings } }, ...open } } }, ...open } }, ...open });
const privacy = shape({ properties: { environment: { properties: { private_directories: strings }, ...open } }, ...open });

test("reads that print a credential are secret operations", () => {
  const { programs } = secretive(readRule("guard"), "guard").guard;
  const refused = (name: string) => programs.find((program) => program.name === name)!.secret_operations!.map((operation) => operation.join(" "));
  for (const operation of ["get values", "status -o", "status --output", "env"]) assert.ok(refused("helm").includes(operation), operation);
  for (const tool of ["terraform", "tofu"]) assert.ok(refused(tool).includes("console"), tool);
  for (const tool of ["kubectl", "oc"]) for (const operation of ["get -f -o", "get --filename --output", "get -k -o"]) assert.ok(refused(tool).includes(operation), `${tool} ${operation}`);
  assert.ok(refused("tofu").includes("-show-sensitive"));
  assert.ok(refused("gh").includes("config get oauth_token"));
  assert.ok(refused("glab").includes("config get token"));
});

test("the credential directories are private", () => {
  const { private_directories: directories } = privacy(readRule("environment"), "environment").environment;
  for (const directory of [".oci", ".terraform.d", ".password-store"]) assert.ok(directories.includes(directory), directory);
  for (const directory of [".config/gh", ".config/gcloud"]) assert.ok(directories.includes(directory), directory);
});
