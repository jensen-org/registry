//! Derives the tags, imports and metrics queries of a grammar from its node-types.json, for every grammar whose upstream publishes none.

import { isRecord, shape } from "../lib.ts";

const references = { elements: { properties: { type: { type: "string" }, named: { type: "boolean" } }, additionalProperties: true } } as const;
const holder = { properties: { types: references }, optionalProperties: { required: { type: "boolean" } }, additionalProperties: true } as const;
const nodesShape = shape({
  elements: {
    properties: { type: { type: "string" }, named: { type: "boolean" } },
    optionalProperties: { fields: { values: holder }, children: holder, subtypes: references },
    additionalProperties: true,
  },
});

const isMarker = (entry: unknown) => isRecord(entry) && "@generated" in entry;
export const nodeTypesShape = (value: unknown, label: string) => nodesShape(Array.isArray(value) ? value.filter((entry) => !isMarker(entry)) : value, label);

export type NodeType = ReturnType<typeof nodesShape>[number];
type Reference = NonNullable<NodeType["subtypes"]>[number];
type Edge = { field: string | null; type: string };

export const GENERATED_MARK = "; generated from node-types.json by registry.mjs\n";
export const GENERATED_NAMES = ["tags", "imports", "metrics"] as const;
export type GeneratedName = (typeof GENERATED_NAMES)[number];

const KINDS: [string, RegExp][] = [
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
const NAME_CHILD = /identifier/;
const PATH_CHILD = /identifier|path|name|string|module|package/;
const PARAMETER_LIST = /(^|_)(parameters|parameter_list|params)$/;
const BODY_CHILD = /(^|_)(body|block)$/;
const IMPORT_TYPE = /^(namespace_)?(import|include|use|require|using|load|source|extern_crate|preproc_include)(_(from|statement|declaration|directive|clause|item|spec|specifier|command|stmt))*$/;
const MODULE_DECLARATION = /^mod(ule)?_item$/;
const IMPORT_FIELDS =["source", "path", "module_name", "module", "name", "argument", "library", "file"];

const FUNCTION_TOKENS = new Set(["function", "method", "lambda", "closure", "procedure", "subroutine", "def", "func", "fn", "arrow"]);
const PARAMETER_FIELDS = ["parameters", "parameter", "params", "formal_parameters"];
const NOT_A_PARAMETER = /comment|attribute|annotation|decorator|modifier|separator/;
const BRANCH_TOKENS = new Set(["if", "elif", "elsif", "elseif", "unless", "case", "catch", "except", "rescue", "when", "guard", "conditional", "ternary", "arm"]);
const LOOP_TOKENS = new Set(["for", "foreach", "while", "do", "loop", "repeat", "until"]);
const NESTING_TOKENS = new Set(["if", "unless", "switch", "match", "try", "with", "select", ...LOOP_TOKENS]);
const SECONDARY_TOKENS = new Set(["arm", "case", "elif", "elsif", "elseif", "when", "guard", "clause", "item"]);
const NOT_FLOW_TOKENS = new Set(["type", "comment", "modifier", "pattern", "directive", "preproc", "label", "block", "body", "keyword"]);
const BOOLEAN_TOKENS = ["&&", "||", "and", "or"];

const concreteNamed = (nodeTypes: NodeType[]) => nodeTypes.filter((node) => node.named && typeof node.type === "string" && !node.type.startsWith("_") && !node.subtypes);
const hasField = (node: NodeType, field: string) => Object.hasOwn(node.fields ?? {}, field);
const hasToken = (type: string, wanted: Set<string>) => type.split("_").some((token) => wanted.has(token));
const lines = (rules: string[]) => (rules.length ? `${GENERATED_MARK}${[...new Set(rules)].sort().join("\n")}\n` : null);

function expander(nodeTypes: NodeType[]) {
  const byType = new Map(nodeTypes.filter((node) => node.named).map((node) => [node.type, node]));
  const expand = (reference: Reference, seen = new Set<string>()): string[] => {
    if (!reference.named || seen.has(reference.type)) return [];
    seen.add(reference.type);
    const node = byType.get(reference.type);
    return node?.subtypes ? node.subtypes.flatMap((subtype) => expand(subtype, seen)) : [reference.type];
  };
  const childTypes = (node: NodeType | undefined) => [...new Set((node?.children?.types ?? []).flatMap((reference) => expand(reference)))].sort();
  return { byType, expand, childTypes };
}

const alternation = (types: string[]) => `[${types.map((type) => `(${type})`).join(" ")}]`;

export function generateTags(nodeTypes: NodeType[]) {
  const { childTypes } = expander(nodeTypes);
  const rules: string[] = [];
  for (const node of concreteNamed(nodeTypes)) {
    if (!DEFINITION.test(node.type)) continue;
    const kind = KINDS.find(([, pattern]) => pattern.test(node.type))?.[0];
    if (!kind) continue;
    if (hasField(node, "name")) rules.push(`(${node.type} name: (_) @name) @definition.${kind}`);
    else {
      const names = childTypes(node).filter((type) => NAME_CHILD.test(type));
      if (names.length) rules.push(`(${node.type} ${alternation(names)} @name) @definition.${kind}`);
    }
  }
  return lines(rules);
}

const LEAF_TYPE = /(identifier|name|string|word|symbol|ident|variable|module|id)$/;
const ALIAS_FIELD = /^(alias|as|rename|local)$/;
const QUALIFIER_FIELD = /^(path|scope|qualifier|module|namespace|prefix)$/;
const IMPORT_CONTAINER = /(import|use|export|require|include|list|clause|specifier|spec|alias|tree|group|names|items|path|selector|dotted|namespace|extern|from|binding)/;
const NOT_A_NAME = /wildcard|glob|asterisk|star/;

function importLeafRules(nodeTypes: NodeType[], statements: string[]) {
  const { byType, expand } = expander(nodeTypes);
  const edgesOf = (type: string): Edge[] =>
    [
      ...Object.entries(byType.get(type)?.fields ?? {}).flatMap(([field, spec]) => spec.types.flatMap((reference) => expand(reference)).map((target): Edge => ({ field, type: target }))),
      ...(byType.get(type)?.children?.types ?? []).flatMap((reference) => expand(reference)).map((target): Edge => ({ field: null, type: target })),
    ].filter((edge) => byType.has(edge.type));
  const childless = (type: string) => edgesOf(type).length === 0;
  const isLeaf = (type: string) => LEAF_TYPE.test(type) && Object.keys(byType.get(type)!.fields ?? {}).length === 0 && !(edgesOf(type).length > 0 && edgesOf(type).every((edge) => LEAF_TYPE.test(edge.type)));
  const qualified = (type: string) => hasField(byType.get(type)!, "name") && Object.keys(byType.get(type)!.fields!).some((field) => QUALIFIER_FIELD.test(field));
  const tailEdges = (type: string) => edgesOf(type).filter((edge) => !QUALIFIER_FIELD.test(edge.field ?? ""));
  const segmented = (type: string) => !qualified(type) && tailEdges(type).length > 0 && Object.keys(byType.get(type)!.fields ?? {}).every((field) => QUALIFIER_FIELD.test(field)) && tailEdges(type).every((edge) => isLeaf(edge.type));
  const container = (type: string) => IMPORT_CONTAINER.test(type) && !/modifier|attribute|comment/.test(type) && !childless(type) && !isLeaf(type) && !qualified(type) && !segmented(type) && !NOT_A_NAME.test(type);
  const parents = new Map<string, Set<string>>();
  for (const node of concreteNamed(nodeTypes)) for (const edge of edgesOf(node.type)) parents.set(edge.type, new Set([...(parents.get(edge.type) ?? []), node.type]));
  const roots = new Set(statements.filter((type) => ![...(parents.get(type) ?? [])].some((parent) => statements.includes(parent))));
  const inside = new Set<string>();
  const frontier = [...roots];
  while (frontier.length && inside.size < 40) {
    for (const edge of edgesOf(frontier.pop()!)) if (container(edge.type) && !inside.has(edge.type) && !roots.has(edge.type)) {
      inside.add(edge.type);
      frontier.push(edge.type);
    }
  }
  const leafRules = (owner: string, edges: Edge[], stringModule: boolean) => {
    const nested = edges.some((edge) => inside.has(edge.type));
    const rules: string[] = [];
    for (const { field, type } of edges) {
      if (ALIAS_FIELD.test(field ?? "") || (field && QUALIFIER_FIELD.test(field) && nested)) continue;
      const aliased = Object.keys(byType.get(owner)?.fields ?? {}).some((name) => ALIAS_FIELD.test(name));
      const at = field ? `${field}: ` : aliased ? ". " : "";
      if (isLeaf(type) && !/string/.test(type)) rules.push(`(${owner} ${at}(${type}) @import.leaf)`);
      else if (stringModule && /string/.test(type)) rules.push(`(${owner} ${at}(${type}) @import.leaf)`);
      else if (qualified(type)) rules.push(`(${owner} ${at}(${type} name: (_) @import.leaf))`);
      else if (segmented(type)) rules.push(`(${owner} ${at}(${type} ${alternation([...new Set(tailEdges(type).map((edge) => edge.type))])} @import.leaf .))`);
    }
    return rules;
  };
  const rules = [...roots].map((type) => `(${type}) @import.statement`);
  for (const type of inside) rules.push(...leafRules(type, edgesOf(type), false));
  for (const type of roots) {
    const node = byType.get(type)!;
    const field = IMPORT_FIELDS.find((candidate) => hasField(node, candidate));
    const edges = edgesOf(type);
    const module = edges.filter((edge) => field && edge.field === field);
    const stringModule = module.some((edge) => /string/.test(edge.type));
    const others = edges.filter((edge) => !module.includes(edge) && !(stringModule && field !== "name" && edge.field === "name"));
    const named = leafRules(type, others, stringModule);
    const direct = named.length || others.some((edge) => inside.has(edge.type)) ? named : leafRules(type, module, stringModule);
    if (direct.length) rules.push(...direct);
    else if (stringModule && !others.some((edge) => inside.has(edge.type))) rules.push(`(${type} ${field}: (_) @import.leaf)`);
  }
  return rules;
}

export function generateImports(nodeTypes: NodeType[]) {
  const { childTypes } = expander(nodeTypes);
  const rules: string[] = [];
  const statements: string[] = [];
  for (const node of concreteNamed(nodeTypes)) {
    if (MODULE_DECLARATION.test(node.type) && hasField(node, "name") && node.fields!.body?.required === false) {
      rules.push(`(${node.type} name: (_) @import !body)`, `(${node.type} name: (_) @import.leaf !body)`, `(${node.type} !body) @import.statement`);
      continue;
    }
    if (!IMPORT_TYPE.test(node.type)) continue;
    const field = IMPORT_FIELDS.find((candidate) => hasField(node, candidate));
    if (field) rules.push(`(${node.type} ${field}: (_) @import)`);
    else {
      const paths = childTypes(node).filter((type) => PATH_CHILD.test(type));
      if (paths.length) rules.push(`(${node.type} ${alternation(paths)} @import)`);
      else continue;
    }
    statements.push(node.type);
  }
  rules.push(...importLeafRules(nodeTypes, statements));
  return lines(rules);
}

function parameterRules(node: NodeType, { byType, expand, childTypes }: ReturnType<typeof expander>) {
  const declared = PARAMETER_FIELDS.filter((candidate) => hasField(node, candidate)).flatMap((field) => node.fields![field]!.types.flatMap((reference) => expand(reference)).map((list): [string | null, string] => [field, list]));
  const inferred = declared.length ? [] : childTypes(node).filter((type) => PARAMETER_LIST.test(type)).map((list): [string | null, string] => [null, list]);
  const rules: string[] = [];
  for (const [field, list] of [...declared, ...inferred]) {
    const members = childTypes(byType.get(list)).filter((type) => !NOT_A_PARAMETER.test(type));
    if (members.length) rules.push(`(${list} ${alternation(members)} @parameter)`);
    else if (field) rules.push(`(${node.type} ${field}: (_) @parameter)`);
  }
  return rules;
}

function booleanRules(node: NodeType) {
  const tokens = (node.fields?.operator?.types ?? []).filter((reference) => !reference.named && BOOLEAN_TOKENS.includes(reference.type)).map((reference) => reference.type);
  return tokens.length ? [`(${node.type} operator: [${tokens.map((token) => JSON.stringify(token)).join(" ")}]) @boolean`] : [];
}

export function generateMetrics(nodeTypes: NodeType[]) {
  const helpers = expander(nodeTypes);
  const all = concreteNamed(nodeTypes);
  const flow = all.filter((node) => !hasToken(node.type, NOT_FLOW_TOKENS));
  const hasBody = (node: NodeType) => hasField(node, "body") || helpers.childTypes(node).some((type) => BODY_CHILD.test(type));
  const functions = all.filter((node) => hasBody(node) && hasToken(node.type, FUNCTION_TOKENS));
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

const GENERATORS: Record<string, (nodeTypes: NodeType[]) => string | null> = { tags: generateTags, imports: generateImports, metrics: generateMetrics };

export const hasImportLeaf = (text: string | null) => text !== null && text.includes("@import.leaf");

export function generateQueries(nodeTypes: NodeType[], names: readonly string[] = GENERATED_NAMES): Record<string, string> {
  const generated = names.map((name): [string, string | null] => [name, GENERATORS[name]!(nodeTypes)]);
  return Object.fromEntries(generated.filter((pair): pair is [string, string] => pair[1] !== null && (pair[0] !== "imports" || hasImportLeaf(pair[1]))));
}

export const isGenerated = (text: string) => text.startsWith(GENERATED_MARK);
