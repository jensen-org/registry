//! Derives the tags, imports and metrics queries of a grammar from its node-types.json, for every grammar whose upstream publishes none.

export const GENERATED_MARK = "; generated from node-types.json by registry.mjs\n";
export const GENERATED_NAMES = ["tags", "imports", "metrics"];

const KINDS = [
  ["function", /(^|_)(function|func|fn|procedure|subroutine|def)(_|$)/],
  ["method", /(^|_)method(_|$)/],
  ["class", /(^|_)(class|object)(_|$)/],
  ["interface", /(^|_)(interface|protocol|trait)(_|$)/],
  ["module", /(^|_)(module|namespace|package)(_|$)/],
  ["type", /(^|_)(struct|enum|union|record|type|typedef)(_|$)/],
  ["constant", /(^|_)(const|constant)(_|$)/],
  ["macro", /(^|_)macro(_|$)/],
];
const DEFINITION = /(definition|declaration|item|statement|def|specifier|spec)$/;
const IMPORT_TYPE = /^(import|include|use|require|using|load|source|extern_crate|preproc_include)(_(from|statement|declaration|directive|clause|item|spec|specifier|command|stmt))*$/;
const IMPORT_FIELDS = ["source", "path", "module_name", "module", "name", "argument", "library", "file"];

const FUNCTION_TOKENS = new Set(["function", "method", "lambda", "closure", "procedure", "subroutine", "def", "func", "fn", "arrow"]);
const PARAMETER_FIELDS = ["parameters", "parameter", "params", "formal_parameters"];
const NOT_A_PARAMETER = /comment|attribute|annotation|decorator|modifier|separator/;
const BRANCH_TOKENS = new Set(["if", "elif", "elsif", "elseif", "unless", "case", "catch", "except", "rescue", "when", "guard", "conditional", "ternary", "arm"]);
const LOOP_TOKENS = new Set(["for", "foreach", "while", "do", "loop", "repeat", "until"]);
const NESTING_TOKENS = new Set(["if", "unless", "switch", "match", "try", "with", "select", ...LOOP_TOKENS]);
const SECONDARY_TOKENS = new Set(["arm", "case", "elif", "elsif", "elseif", "when", "guard", "clause", "item"]);
const NOT_FLOW_TOKENS = new Set(["type", "comment", "modifier", "pattern", "directive", "preproc", "label", "block", "body", "keyword"]);
const BOOLEAN_TOKENS = ["&&", "||", "and", "or"];

const concreteNamed = (nodeTypes) => nodeTypes.filter((node) => node.named && typeof node.type === "string" && !node.type.startsWith("_") && !node.subtypes);
const hasField = (node, field) => Object.hasOwn(node.fields ?? {}, field);
const hasToken = (type, wanted) => type.split("_").some((token) => wanted.has(token));
const lines = (rules) => (rules.length ? `${GENERATED_MARK}${[...new Set(rules)].sort().join("\n")}\n` : null);

export function generateTags(nodeTypes) {
  const rules = [];
  for (const node of concreteNamed(nodeTypes)) {
    if (!hasField(node, "name") || !DEFINITION.test(node.type)) continue;
    const kind = KINDS.find(([, pattern]) => pattern.test(node.type))?.[0];
    if (kind) rules.push(`(${node.type} name: (_) @name) @definition.${kind}`);
  }
  return lines(rules);
}

export function generateImports(nodeTypes) {
  const rules = [];
  for (const node of concreteNamed(nodeTypes)) {
    if (!IMPORT_TYPE.test(node.type)) continue;
    const field = IMPORT_FIELDS.find((candidate) => hasField(node, candidate));
    if (field) rules.push(`(${node.type} ${field}: (_) @import)`);
  }
  return lines(rules);
}

function expander(nodeTypes) {
  const byType = new Map(nodeTypes.filter((node) => node.named).map((node) => [node.type, node]));
  const expand = (reference, seen = new Set()) => {
    if (!reference.named || seen.has(reference.type)) return [];
    seen.add(reference.type);
    const node = byType.get(reference.type);
    return node?.subtypes ? node.subtypes.flatMap((subtype) => expand(subtype, seen)) : [reference.type];
  };
  return { byType, expand };
}

function parameterRules(node, { byType, expand }) {
  const rules = [];
  for (const field of PARAMETER_FIELDS.filter((candidate) => hasField(node, candidate))) {
    for (const list of node.fields[field].types.flatMap((reference) => expand(reference))) {
      const members = [...new Set((byType.get(list)?.children?.types ?? []).flatMap((reference) => expand(reference)))].filter((type) => !NOT_A_PARAMETER.test(type)).sort();
      if (members.length) rules.push(`(${list} [${members.map((type) => `(${type})`).join(" ")}] @parameter)`);
      else rules.push(`(${node.type} ${field}: (_) @parameter)`);
    }
  }
  return rules;
}

function booleanRules(node) {
  const tokens = (node.fields?.operator?.types ?? []).filter((reference) => !reference.named && BOOLEAN_TOKENS.includes(reference.type)).map((reference) => reference.type);
  return tokens.length ? [`(${node.type} operator: [${tokens.map((token) => JSON.stringify(token)).join(" ")}]) @boolean`] : [];
}

export function generateMetrics(nodeTypes) {
  const helpers = expander(nodeTypes);
  const all = concreteNamed(nodeTypes);
  const flow = all.filter((node) => !hasToken(node.type, NOT_FLOW_TOKENS));
  const functions = all.filter((node) => hasField(node, "body") && hasToken(node.type, FUNCTION_TOKENS));
  if (!functions.length) return null;
  return lines([
    ...functions.map((node) => `(${node.type}) @function`),
    ...functions.flatMap((node) => parameterRules(node, helpers)),
    ...flow.filter((node) => hasToken(node.type, BRANCH_TOKENS)).map((node) => `(${node.type}) @branch`),
    ...flow.filter((node) => hasToken(node.type, LOOP_TOKENS)).map((node) => `(${node.type}) @loop`),
    ...all.flatMap(booleanRules),
    ...flow.filter((node) => hasToken(node.type, NESTING_TOKENS) && !hasToken(node.type, SECONDARY_TOKENS)).map((node) => `(${node.type}) @nesting`),
  ]);
}

const GENERATORS = { tags: generateTags, imports: generateImports, metrics: generateMetrics };

export function generateQueries(nodeTypes, names = GENERATED_NAMES) {
  return Object.fromEntries(names.map((name) => [name, GENERATORS[name](nodeTypes)]).filter(([, text]) => text !== null));
}

export const isGenerated = (text) => text.startsWith(GENERATED_MARK);
