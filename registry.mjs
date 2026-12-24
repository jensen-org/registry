import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, SCHEMA_VERSION, checksumsText, dump, loadEntries, readYaml, validator, writeText } from "./lib.mjs";
import { buildBundle, verifyBundle } from "./grammars/render.mjs";
import { baselineProblems, formatReport, loadCoverage, writeBaseline } from "./report.mjs";
import { trackRuntimes } from "./runtimes/track.mjs";
import { validateRuntimes } from "./runtimes/validate.mjs";
import { trackAgents } from "./agents/track.mjs";
import { validateAgents } from "./agents/validate.mjs";
import { playbookLists } from "./playbooks/track.mjs";
import { trackGrammars } from "./grammars/track.mjs";
import { buildPending, loadLedger, loadUnbuildable, pendingOf, recordBuilt, shardsOf, verifyBuilt } from "./grammars/built.mjs";
import { grammarLock } from "./grammars/lock.mjs";
import { validateGrammars } from "./grammars/validate.mjs";
import { trackIntegrations } from "./integrations/track.mjs";
import { validateIntegrations } from "./integrations/validate.mjs";
import { trackMcpServers } from "./mcp/track.mjs";
import { validateMcp } from "./mcp/validate.mjs";
import { trackSkills } from "./skills/track.mjs";
import { validateSkills } from "./skills/validate.mjs";
import { trackTools } from "./tools/track.mjs";
import { validateTools } from "./tools/validate.mjs";
import { validateSandbox } from "./sandbox/validate.mjs";
import { validateArchitecture } from "./architecture/validate.mjs";
import { trackPlugins } from "./plugins/track.mjs";
import { pluginOnlineProblems, pluginProblems } from "./plugins/validate.mjs";
import { DIST_DIR, bundleProblems, writeBundles } from "./bundle.mjs";
import { footprintProblems } from "./tools/footprint.mjs";

const KINDS = [
  { name: "tools", validate: validateTools },
  { name: "sandbox", validate: validateSandbox },
  { name: "architecture", validate: validateArchitecture },
  { name: "grammars", validate: validateGrammars },
  { name: "skills", validate: validateSkills },
  { name: "mcp", validate: validateMcp },
  { name: "agents", validate: validateAgents },
  { name: "runtimes", validate: validateRuntimes },
  { name: "integrations", validate: validateIntegrations },
  { name: "playbooks", validate: ({ check, index, problems, same }) => Object.entries(playbookLists({ check, problems })).forEach(([key, list]) => same(`index.yaml ${key}`, index[key], list)) },
];

async function track() {
  const check = validator();
  const previous = existsSync(join(ROOT, "index.yaml")) ? readYaml("index.yaml") : {};
  const problems = [];
  const skills = await trackSkills({ check, previous, problems });
  const { mcp, entries: mcpEntries } = await trackMcpServers({ check, previous, problems });
  const integrations = trackIntegrations({ check, problems, mcpEntries });
  const agents = trackAgents({ check, problems });
  const runtimes = trackRuntimes({ check, problems });
  const playbooks = playbookLists({ check, problems });
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  await trackTools();
  const grammars = await trackGrammars();
  console.log(`grammar gaps (${grammars.gaps.length}):\n${grammars.gaps.map((line) => `  ${line}`).join("\n")}`);
  await trackPlugins();
  await trackTools({ move: false });
  writeText("index.yaml", dump({ schema_version: SCHEMA_VERSION, skills, mcp, integrations, agents, runtimes, ...playbooks }));
  writeText("checksums.txt", checksumsText());
  console.log(`tracked ${skills.length} skills, ${mcp.length} mcp servers, ${integrations.length} integrations and ${grammars.entries.length} installable and ${grammars.pins.length} pins grammars`);
}

async function validate(online) {
  const check = validator();
  const problems = [];
  const index = readYaml("index.yaml");
  if (index.schema_version !== SCHEMA_VERSION) problems.push(`index.yaml: schema_version must be ${SCHEMA_VERSION}`);
  const same = (label, left, right) => {
    if (JSON.stringify(left ?? null) !== JSON.stringify(right ?? null)) problems.push(`${label} differs from its entry file`);
  };
  const context = { check, index, problems, same, online, mcpEntries: loadEntries("mcp") };
  for (const kind of KINDS) await kind.validate(context);
  problems.push(...baselineProblems(loadCoverage()), ...bundleProblems(), ...pluginProblems(), ...footprintProblems());
  if (online) problems.push(...(await pluginOnlineProblems()));
  if (readFileSync(join(ROOT, "checksums.txt"), "utf8") !== checksumsText()) problems.push("checksums.txt does not match index.yaml, run npm run track");
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`ok: ${index.skills?.length ?? 0} skills, ${index.mcp?.length ?? 0} mcp servers, ${index.integrations?.length ?? 0} integrations`);
}

const requiredEnv = (name) => {
  if (!process.env[name]) throw new Error(`${name} is not set`);
  return process.env[name];
};

const [command, flag] = process.argv.slice(2);
const commands = {
  track,
  queries: async () => {
    console.log((await buildBundle()).tag);
  },
  report: async () => {
    const result = loadCoverage();
    console.log(formatReport(result));
    if (flag === "--update") writeBaseline(result);
  },
  plan: async () => {
    const toolchain = { cli: requiredEnv("TREE_SITTER_VERSION"), wasi_sdk: requiredEnv("WASI_SDK_VERSION") };
    const pending = pendingOf((await grammarLock()).pinned, loadLedger(), toolchain, loadUnbuildable());
    const shards = shardsOf(pending, Number(flag));
    console.log(JSON.stringify({ pending: pending.length, shards: shards.map((ids, index) => ({ shard: index, ids: ids.join(",") })) }));
  },
  build: async () => {
    const [, shard, list] = process.argv.slice(2);
    const wanted = new Set(list.split(","));
    const entries = (await grammarLock()).pinned.filter((entry) => wanted.has(entry.id));
    if (entries.length !== wanted.size) throw new Error(`the grammar lock does not pin ${[...wanted].filter((id) => !entries.some((entry) => entry.id === id)).join(", ")}`);
    await buildPending({ entries, shard });
    console.log(`${entries.length} built`);
  },
  "verify-built": async () => {
    const wasm = await verifyBuilt({ ledger: loadLedger() });
    const queries = await verifyBundle({ published: readYaml("grammars/grammars.yaml") });
    const problems = [...wasm.problems, ...queries.problems];
    if (problems.length) throw new Error(problems.join("\n"));
    console.log([...wasm.tags, ...queries.tags].join("\n"));
  },
  record: async () => {
    const failed = await recordBuilt({ tag: flag, env: process.env });
    for (const result of failed) console.error(`${result.id}: ${result.failed}`);
  },
  materialize: async () => {
    await trackTools({ move: false });
    const grammars = await trackGrammars({ move: false });
    console.log(`materialized the derived tools tables and ${grammars.entries.length} installable and ${grammars.pins.length} pinned grammars from the lock`);
  },
  validate: () => validate(flag === "--online"),
  bundle: async () => {
    const files = writeBundles();
    console.log(`built ${files.size - 1} bundles and checksums.txt in ${DIST_DIR}/`);
  },
};
if (!commands[command]) {
  console.error("usage: node registry.mjs track | plan <shards> | build <shard> <ids> | record <tag> | verify-built | materialize | bundle | queries | report [--update] | validate [--online]");
  process.exit(2);
}
try {
  await commands[command]();
} catch (error) {
  console.error(error);
  process.exit(1);
}
