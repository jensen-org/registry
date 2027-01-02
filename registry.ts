import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, SCHEMA_VERSION, checksumsText, conforming, dump, listOf, loadEntries, readYaml, record, validator, writeText } from "./lib.ts";
import { buildBundle, verifyBundle } from "./grammars/render.ts";
import { baselineProblems, formatReport, loadCoverage, writeBaseline } from "./report.ts";
import { trackRuntimes } from "./runtimes/track.ts";
import { validateRuntimes } from "./runtimes/validate.ts";
import { trackAgents } from "./agents/track.ts";
import { validateAgents } from "./agents/validate.ts";
import { trackGrammars } from "./grammars/track.ts";
import { buildPending, loadLedger, loadUnbuildable, pendingOf, recordBuilt, shardsOf, verifyBuilt } from "./grammars/built.ts";
import { grammarLock } from "./grammars/lock.ts";
import { validateGrammars } from "./grammars/validate.ts";
import { trackIntegrations } from "./integrations/track.ts";
import { validateIntegrations } from "./integrations/validate.ts";
import { trackMcpServers } from "./mcp/track.ts";
import { validateMcp } from "./mcp/validate.ts";
import { trackSkills } from "./skills/track.ts";
import { validateSkills } from "./skills/validate.ts";
import { trackTools } from "./tools/track.ts";
import { validateTools } from "./tools/validate.ts";
import { validateRules } from "./rules/validate.ts";
import { validateSandbox } from "./sandbox/validate.ts";
import { validateGuards } from "./guards/validate.ts";
import { validateArchitecture } from "./architecture/validate.ts";
import { moveFolder } from "./keep.ts";
import { trackPlugins } from "./plugins/track.ts";
import { pluginOnlineProblems, pluginProblems } from "./plugins/validate.ts";
import { DIST_DIR, bundleProblems, writeBundles } from "./bundle.ts";
import type { Validation } from "./interfaces/validation.ts";

type Context = Validation & { online: boolean; mcpEntries: ReturnType<typeof loadEntries> };

const KINDS: { name: string; validate: (context: Context) => unknown }[] = [
  { name: "tools", validate: validateTools },
  { name: "rules", validate: validateRules },
  { name: "sandbox", validate: validateSandbox },
  { name: "guards", validate: validateGuards },
  { name: "architecture", validate: validateArchitecture },
  { name: "grammars", validate: validateGrammars },
  { name: "skills", validate: validateSkills },
  { name: "mcp", validate: validateMcp },
  { name: "agents", validate: validateAgents },
  { name: "runtimes", validate: validateRuntimes },
  { name: "integrations", validate: validateIntegrations },
];

async function track(reportPath: string | undefined) {
  const kept: string[] = [];
  const check = validator();
  const previous = existsSync(join(ROOT, "index.yaml")) ? record(readYaml("index.yaml"), "index.yaml") : {};
  const problems: string[] = [];
  const skills = listOf(previous.skills ?? [], "index.yaml skills").map(({ value }) => value);
  const held = listOf(previous.mcp ?? [], "index.yaml mcp").map(({ value }) => value);
  const { mcp, entries: mcpEntries } = await trackMcpServers({ check, problems, previous: held, kept });
  const integrations = trackIntegrations({ check, problems, mcpEntries });
  const agents = trackAgents({ check, problems });
  const runtimes = trackRuntimes({ check, problems });
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  const toolsMoved = await moveFolder({ folder: join(ROOT, "tools"), move: () => trackTools({ kept }), rebuild: () => trackTools({ move: false }), kept });
  const grammarsMoved = await moveFolder({
    folder: join(ROOT, "grammars"),
    move: async () => {
      const { gaps } = await trackGrammars();
      console.log(`grammar gaps (${gaps.length}):\n${gaps.map((line) => `  ${line}`).join("\n")}`);
      const broken = baselineProblems(loadCoverage());
      await validateGrammars({ check: validator(), problems: broken, online: false });
      if (broken.length) throw new Error(broken.join("; "));
    },
    rebuild: () => trackGrammars({ move: false }),
    kept,
  });
  if (!toolsMoved && !grammarsMoved) throw new Error(`neither tools nor grammars could move:\n${kept.join("\n")}`);
  await trackPlugins({ kept });
  await trackTools({ move: false });
  writeText("index.yaml", dump({ schema_version: SCHEMA_VERSION, skills, mcp, integrations, agents, runtimes }));
  writeText("checksums.txt", checksumsText());
  for (const line of kept) console.log(`::warning title=pin kept::${line.replaceAll("**", "").replace(/^- /, "")}`);
  if (reportPath) appendFileSync(reportPath, `\n## Other upstreams\n\n${kept.length ? `Kept at their old version:\n\n${kept.join("\n")}` : "Every upstream answered."}\n`);
  console.log(`tracked ${skills.length} skills, ${mcp.length} mcp servers and ${integrations.length} integrations`);
}

const comparing = (problems: string[]) => (label: string, left: unknown, right: unknown) => {
  if (JSON.stringify(left ?? null) !== JSON.stringify(right ?? null)) problems.push(`${label} differs from its entry file`);
};

async function skills(reportPath: string | undefined) {
  const index = record(readYaml("index.yaml"), "index.yaml");
  const tracked = await trackSkills(listOf(index.skills ?? [], "index.yaml skills").map(({ value }) => value));
  writeText("index.yaml", dump({ ...index, skills: tracked.skills }));
  writeText("checksums.txt", checksumsText());
  const problems: string[] = [];
  const same = comparing(problems);
  await validateSkills({ check: validator(), index: record(readYaml("index.yaml"), "index.yaml"), problems, same, online: false });
  if (problems.length) throw new Error(problems.join("\n"));
  for (const line of tracked.kept) console.log(`::warning title=skill kept::${line.replaceAll("**", "").replace(/^- /, "")}`);
  console.log(tracked.report);
  if (reportPath) writeFileSync(reportPath, `${tracked.report}\n`);
}

async function validate(online: boolean) {
  const check = validator();
  const problems: string[] = [];
  const index = record(readYaml("index.yaml"), "index.yaml");
  if (index.schema_version !== SCHEMA_VERSION) problems.push(`index.yaml: schema_version must be ${SCHEMA_VERSION}`);
  const same = comparing(problems);
  const context = { check, index, problems, same, online, mcpEntries: loadEntries("mcp") };
  for (const kind of KINDS) await kind.validate(context);
  problems.push(...baselineProblems(loadCoverage()), ...bundleProblems(), ...pluginProblems());
  if (online) problems.push(...(await pluginOnlineProblems()));
  if (readFileSync(join(ROOT, "checksums.txt"), "utf8") !== checksumsText()) problems.push("checksums.txt does not match index.yaml, run npm run track");
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  const count = (key: string) => {
    const list = index[key];
    return Array.isArray(list) ? list.length : 0;
  };
  console.log(`ok: ${count("skills")} skills, ${count("mcp")} mcp servers, ${count("integrations")} integrations`);
}

const requiredEnv = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const [command, flag] = process.argv.slice(2);
const commands: Partial<Record<string, () => Promise<void>>> = {
  track: () => track(flag),
  skills: () => skills(flag),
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
    const wanted = new Set(list!.split(","));
    const entries = (await grammarLock()).pinned.filter((entry) => wanted.has(entry.id));
    if (entries.length !== wanted.size) throw new Error(`the grammar lock does not pin ${[...wanted].filter((id) => !entries.some((entry) => entry.id === id)).join(", ")}`);
    await buildPending({ entries, shard: shard! });
    console.log(`${entries.length} built`);
  },
  "verify-built": async () => {
    const wasm = await verifyBuilt({ ledger: loadLedger() });
    const queries = await verifyBundle({ published: conforming("grammars/schema.json#installableFile", readYaml("grammars/grammars.yaml"), "grammars/grammars.yaml") });
    const problems = [...wasm.problems, ...queries.problems];
    if (problems.length) throw new Error(problems.join("\n"));
    console.log([...wasm.tags, ...queries.tags].join("\n"));
  },
  record: async () => {
    const failed = await recordBuilt({ tag: flag!, env: process.env });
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
const run = commands[command ?? ""];
if (!run) {
  console.error("usage: node registry.ts track | skills [report] | plan <shards> | build <shard> <ids> | record <tag> | verify-built | materialize | bundle | queries | report [--update] | validate [--online]");
  process.exit(2);
}
try {
  await run();
} catch (error) {
  console.error(error);
  process.exit(1);
}
