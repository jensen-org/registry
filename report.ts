import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, compactJson, conforming, readYaml, shape } from "./lib.ts";
import type { CoveredGrammar, Coverage, CoverageInputs, CoveredTool, CoveredType } from "./interfaces/report.ts";

type Floor = ReturnType<typeof floorOf>;

const strings = { elements: { type: "string" } } as const;
const counts = { values: { type: "uint32" } } as const;
const floorShape = shape({
  optionalProperties: {
    grammars: { type: "uint32" },
    withGrammar: { type: "uint32" },
    withServer: { type: "uint32" },
    withFormatter: { type: "uint32" },
    withLinter: { type: "uint32" },
    queries: counts,
    queryIds: { values: strings },
  },
  additionalProperties: true,
});

const QUERY_KINDS = ["tags", "locals", "injections", "imports", "metrics"];

export function coverage({ filetypes, grammars, formatters, linters }: CoverageInputs): Coverage {
  const grammarIds = new Set(grammars.map((grammar) => grammar.id));
  const covered = (type: CoveredType, lists: CoveredTool[][]) => lists.some((list) => list.some((entry) => (entry.filetypes ?? []).includes(type.id)));
  const grammarOf = (type: CoveredType) => [type.id, type.grammar, ...(type.related ?? [])].some((name) => name && grammarIds.has(name));
  const missing = (test: (type: CoveredType) => unknown) => filetypes.filter((type) => !test(type)).map((type) => type.id);
  const queries = Object.fromEntries(QUERY_KINDS.map((kind) => [kind, grammars.filter((grammar) => (grammar.queries ?? []).some((query) => query.name === kind)).length]));
  const queryIds = Object.fromEntries(QUERY_KINDS.map((kind) => [kind, grammars.filter((grammar) => (grammar.queries ?? []).some((query) => query.name === kind)).map((grammar) => grammar.id).sort()]));
  const generated = Object.fromEntries(QUERY_KINDS.map((kind) => [kind, grammars.filter((grammar) => (grammar.queries ?? []).some((query) => query.name === kind && query.generated)).length]));
  const totalBytes = grammars.length;
  return {
    filetypes: filetypes.length,
    grammars: totalBytes,
    queries,
    queryIds,
    generated,
    withGrammar: filetypes.length - missing(grammarOf).length,
    withServer: filetypes.length - missing((type) => type.servers?.length).length,
    withFormatter: filetypes.length - missing((type) => covered(type, [formatters])).length,
    withLinter: filetypes.length - missing((type) => covered(type, [linters])).length,
    withoutGrammar: missing(grammarOf),
    withoutServer: missing((type) => type.servers?.length),
    grammarsWithoutImports: grammars.filter((grammar) => !(grammar.queries ?? []).some((query) => query.name === "imports")).map((grammar) => grammar.id),
  };
}

export function loadCoverage() {
  const pins = conforming("grammars/schema.json#pinsFile", readYaml("grammars/pins.yaml"), "grammars/pins.yaml");
  const installable = conforming("grammars/schema.json#installableFile", readYaml("grammars/grammars.yaml"), "grammars/grammars.yaml");
  return coverage({
    filetypes: conforming("tools/schema/filetypes.json", readYaml("tools/filetypes.yaml"), "tools/filetypes.yaml").filetypes,
    grammars: [...new Map([...pins.grammars, ...installable.grammars].map((grammar): [string, CoveredGrammar] => [grammar.id, grammar])).values()],
    formatters: conforming("tools/schema/formatters.json", readYaml("tools/formatters.yaml"), "tools/formatters.yaml").formatters,
    linters: conforming("tools/schema/linters.json", readYaml("tools/linters.yaml"), "tools/linters.yaml").linters,
  });
}

export function formatReport(result: Coverage) {
  const lines = [
    `filetypes ${result.filetypes}, grammars ${result.grammars}`,
    `filetypes with a grammar ${result.withGrammar}, a server ${result.withServer}, a formatter ${result.withFormatter}, a linter ${result.withLinter}`,
    `grammars with queries: ${Object.entries(result.queries).map(([kind, count]) => `${kind} ${count} (${result.generated[kind]} generated)`).join(", ")}`,
    `grammars without an imports query: ${result.grammarsWithoutImports.length}`,
  ];
  return lines.join("\n");
}

export const BASELINE_FILE = "coverage.baseline.json";

const floorOf = (result: Coverage) => ({
  grammars: result.grammars,
  withGrammar: result.withGrammar,
  withServer: result.withServer,
  withFormatter: result.withFormatter,
  withLinter: result.withLinter,
  queries: result.queries,
  queryIds: result.queryIds,
});

export function regressions(result: Coverage, baseline: ReturnType<typeof floorShape>) {
  const now = floorOf(result);
  const found: string[] = [];
  for (const [key, floor] of Object.entries(baseline)) {
    if (key === "queries") {
      for (const [kind, count] of Object.entries(baseline.queries!)) if ((now.queries[kind] ?? 0) < count) found.push(`${kind} queries dropped from ${count} to ${now.queries[kind] ?? 0}`);
    } else if (key === "queryIds") {
      for (const [kind, ids] of Object.entries(baseline.queryIds!)) {
        const lost = ids.filter((id) => !(now.queryIds[kind] ?? []).includes(id));
        if (lost.length) found.push(`${kind} query lost by ${lost.join(", ")}`);
      }
    } else if (isCount(key) && typeof floor === "number" && now[key] < floor) found.push(`${key} dropped from ${floor} to ${now[key]}`);
  }
  return found;
}

const isCount = (key: string): key is "grammars" | "withGrammar" | "withServer" | "withFormatter" | "withLinter" => ["grammars", "withGrammar", "withServer", "withFormatter", "withLinter"].includes(key);

export function writeBaseline(result: Coverage) {
  writeFileSync(join(ROOT, BASELINE_FILE), `${compactJson(floorOf(result))}\n`);
}

export function baselineProblems(result: Coverage) {
  const file = join(ROOT, BASELINE_FILE);
  if (!existsSync(file)) return [`${BASELINE_FILE} is missing, run node registry.ts report --update`];
  return regressions(result, floorShape(JSON.parse(readFileSync(file, "utf8")), BASELINE_FILE)).map((line) => `coverage regressed: ${line}`);
}
