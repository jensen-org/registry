import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ROOT, SCHEMA_VERSION, checksumsText, dump, loadEntries, readYaml, validator, writeText } from "./lib.mjs";
import { QUERIES_DIR } from "./grammars/queries.mjs";
import { baselineProblems, formatReport, loadCoverage, writeBaseline } from "./report.mjs";
import { trackRuntimes } from "./runtimes/track.mjs";
import { validateRuntimes } from "./runtimes/validate.mjs";
import { trackAgents } from "./agents/track.mjs";
import { validateAgents } from "./agents/validate.mjs";
import { trackGrammars } from "./grammars/track.mjs";
import { buildPending, recordBuilt } from "./grammars/built.mjs";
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
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  const grammars = await trackGrammars();
  console.log(`grammar gaps (${grammars.gaps.length}):\n${grammars.gaps.map((line) => `  ${line}`).join("\n")}`);
  await trackPlugins();
  await trackTools();
  writeText("index.yaml", dump({ schema_version: SCHEMA_VERSION, skills, mcp, integrations, agents, runtimes }));
  writeText("checksums.txt", checksumsText());
  console.log(`tracked ${skills.length} skills, ${mcp.length} mcp servers, ${integrations.length} integrations and ${grammars.entries.length} installable and ${grammars.buildable.length} buildable grammars`);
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
  problems.push(...baselineProblems(loadCoverage()), ...bundleProblems(), ...pluginProblems());
  if (online) problems.push(...(await pluginOnlineProblems()));
  if (readFileSync(join(ROOT, "checksums.txt"), "utf8") !== checksumsText()) problems.push("checksums.txt does not match index.yaml, run npm run track");
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`ok: ${index.skills?.length ?? 0} skills, ${index.mcp?.length ?? 0} mcp servers, ${index.integrations?.length ?? 0} integrations`);
}

const [command, flag] = process.argv.slice(2);
const commands = {
  track,
  queries: async () => {
    rmSync(join(ROOT, QUERIES_DIR), { recursive: true, force: true });
    await track();
  },
  report: async () => {
    const result = loadCoverage();
    console.log(formatReport(result));
    if (flag === "--update") writeBaseline(result);
  },
  build: async () => {
    const { buildable } = await trackGrammars();
    const results = await buildPending({ buildable });
    console.log(`${results.filter((result) => !result.failed).length} built, ${results.filter((result) => result.failed).length} failed`);
  },
  record: async () => {
    const failed = await recordBuilt({ tag: flag, env: process.env });
    for (const result of failed) console.error(`${result.id}: ${result.failed}`);
  },
  validate: () => validate(flag === "--online"),
  bundle: async () => {
    const files = writeBundles();
    console.log(`built ${files.size - 1} bundles and checksums.txt in ${DIST_DIR}/`);
  },
};
if (!commands[command]) {
  console.error("usage: node registry.mjs track | build | record <tag> | bundle | queries | report [--update] | validate [--online]");
  process.exit(2);
}
try {
  await commands[command]();
} catch (error) {
  console.error(error);
  process.exit(1);
}
