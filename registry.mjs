import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, SCHEMA_VERSION, checksumsText, checksummed, dump, loadEntries, readYaml, validator, writeText } from "./lib.mjs";
import { generateQueries } from "./grammars/generate.mjs";
import { buildSparse, loadCatalogs, sparseProblems, writeSparse } from "./sparse.mjs";
import { baselineProblems, formatReport, loadCoverage, writeBaseline } from "./report.mjs";
import { buildShard, mergeShards, parseShard, resolveGrammars, seedGrammars } from "./grammars/seed.mjs";
import { trackRuntimes } from "./runtimes/track.mjs";
import { validateRuntimes } from "./runtimes/validate.mjs";
import { trackAgents } from "./agents/track.mjs";
import { validateAgents } from "./agents/validate.mjs";
import { trackGrammars } from "./grammars/track.mjs";
import { validateGrammars } from "./grammars/validate.mjs";
import { trackIntegrations } from "./integrations/track.mjs";
import { validateIntegrations } from "./integrations/validate.mjs";
import { trackMcpServers } from "./mcp/track.mjs";
import { validateMcp } from "./mcp/validate.mjs";
import { trackSkills } from "./skills/track.mjs";
import { validateSkills } from "./skills/validate.mjs";
import { trackTools } from "./tools/track.mjs";
import { validateTools } from "./tools/validate.mjs";
import { pluginProblems } from "./plugins/validate.mjs";
import { DIST_DIR, bundleProblems, writeBundles } from "./bundle.mjs";
import { stageTargets, tufProblems } from "./tuf.mjs";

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
  await trackTools();
  writeText("index.yaml", dump({ schema_version: SCHEMA_VERSION, skills, mcp, integrations, agents, runtimes }));
  writeSparse(buildSparse(loadCatalogs()));
  writeText("checksums.txt", checksumsText(checksummed()));
  console.log(`tracked ${skills.length} skills, ${mcp.length} mcp servers, ${integrations.length} integrations and ${grammars.length} grammars`);
}

async function validate(online) {
  const check = validator();
  const problems = [];
  const index = readYaml("index.yaml");
  if (index.schema_version !== SCHEMA_VERSION) problems.push(`index.yaml: schema_version must be ${SCHEMA_VERSION}`);
  const same = (label, left, right) => {
    if (JSON.stringify(left ?? null) !== JSON.stringify(right ?? null)) problems.push(`${label} differs from its entry file`);
  };
  const context = { check, index, problems, same, online };
  await validateTools(context);
  await validateGrammars(context);
  problems.push(...baselineProblems(loadCoverage()));
  problems.push(...sparseProblems(buildSparse(loadCatalogs())), ...bundleProblems());
  await validateSkills(context);
  validateMcp(context);
  validateAgents(context);
  validateRuntimes(context);
  validateIntegrations({ ...context, mcpEntries: loadEntries("mcp") });
  if (readFileSync(join(ROOT, "checksums.txt"), "utf8") !== checksumsText(checksummed())) problems.push("checksums.txt does not match the published files");
  problems.push(...pluginProblems(), ...tufProblems());
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`ok: ${index.skills?.length ?? 0} skills, ${index.mcp?.length ?? 0} mcp servers, ${index.integrations?.length ?? 0} integrations`);
}

const [command, flag] = process.argv.slice(2);
const commands = {
  track,
  seed: async () => {
    if (flag === "resolve") await resolveGrammars();
    else if (flag === "merge") {
      mergeShards();
      await generateQueries();
      await track();
    } else if (flag?.includes("/")) await buildShard(parseShard(flag));
    else {
      await seedGrammars({ only: flag });
      await track();
    }
  },
  queries: async () => {
    await generateQueries();
    await track();
  },
  report: async () => {
    const result = loadCoverage();
    console.log(formatReport(result));
    if (flag === "--update") writeBaseline(result);
  },
  validate: () => validate(flag === "--online"),
  bundle: async () => {
    const files = writeBundles();
    console.log(`built ${files.size - 1} bundles and checksums.txt in ${DIST_DIR}/`);
  },
  tuf: async () => {
    if (flag !== "stage" || !process.argv[4]) throw new Error("usage: node registry.mjs tuf stage <empty folder>");
    console.log(`staged ${stageTargets(process.argv[4])} signed targets`);
  },
};
if (!commands[command]) {
  console.error("usage: node registry.mjs track | bundle | seed [id | resolve | index/total | merge] | queries | report [--update] | validate [--online] | tuf stage <folder>");
  process.exit(2);
}
commands[command]().catch((error) => {
  console.error(error);
  process.exit(1);
});
