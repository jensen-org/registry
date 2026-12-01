import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { Language, Parser, Query } from "web-tree-sitter";
import { GENERATED_MARK, generateImports, generateMetrics, generateQueries, generateTags, isGenerated } from "./generate.mjs";

const nodeTypes = [
  { type: "function_definition", named: true, fields: { name: {}, body: {} } },
  { type: "class_declaration", named: true, fields: { name: {} } },
  { type: "struct_item", named: true, fields: { name: {} } },
  { type: "method_definition", named: true, fields: { name: {} } },
  { type: "variable_declaration", named: true, fields: { name: {} } },
  { type: "_hidden_definition", named: true, fields: { name: {} } },
  { type: "call_expression", named: true, fields: { function: {} } },
  { type: "import_statement", named: true, fields: { source: {} } },
  { type: "use_declaration", named: true, fields: { argument: {} } },
  { type: "preproc_include", named: true, fields: { path: {} } },
  { type: "import", named: true, fields: {} },
];

test("a definition node with a name field becomes a tag with the kind its type names", () => {
  const text = generateTags(nodeTypes);
  assert.match(text, /\(function_definition name: \(_\) @name\) @definition\.function/);
  assert.match(text, /\(class_declaration name: \(_\) @name\) @definition\.class/);
  assert.match(text, /\(struct_item name: \(_\) @name\) @definition\.type/);
  assert.match(text, /\(method_definition name: \(_\) @name\) @definition\.method/);
  assert.doesNotMatch(text, /variable_declaration|_hidden|call_expression/);
});

test("no definition nodes means no query at all rather than an empty one", () => {
  assert.equal(generateTags([{ type: "program", named: true, fields: {} }]), null);
  assert.equal(generateMetrics([{ type: "program", named: true, fields: {} }]), null);
});

test("an import node captures the field that names what is imported, a C include included", () => {
  const text = generateImports(nodeTypes);
  assert.match(text, /\(import_statement source: \(_\) @import\)/);
  assert.match(text, /\(use_declaration argument: \(_\) @import\)/);
  assert.match(text, /\(preproc_include path: \(_\) @import\)/);
  assert.doesNotMatch(text, /\(import /);
});

test("a module declaration without a body is an import, one with a body is not", () => {
  const found = generateImports([
    { type: "mod_item", named: true, fields: { name: { required: true }, body: { required: false } } },
    { type: "module_item", named: true, fields: { name: { required: true }, body: { required: true } } },
  ]);
  assert.match(found, /\(mod_item name: \(_\) @import !body\)/);
  assert.doesNotMatch(found, /module_item/);
});

const fieldless = [
  { type: "function_declaration", named: true, children: { types: [{ type: "simple_identifier", named: true }, { type: "function_value_parameters", named: true }, { type: "function_body", named: true }] } },
  { type: "function_value_parameters", named: true, children: { types: [{ type: "parameter", named: true }] } },
  { type: "import", named: true, children: { types: [{ type: "qualified_identifier", named: true }, { type: "asterisk", named: true }] } },
];

test("a grammar that declares no fields is read through the children its nodes hold", () => {
  assert.match(generateTags(fieldless), /\(function_declaration \[\(simple_identifier\)\] @name\) @definition\.function/);
  assert.match(generateImports(fieldless), /\(import \[\(qualified_identifier\)\] @import\)/);
  const metrics = generateMetrics(fieldless);
  assert.match(metrics, /\(function_declaration\) @function/);
  assert.match(metrics, /\(function_value_parameters \[\(parameter\)\] @parameter\)/);
});

test("every generated query starts with the mark that tells it from an upstream one", () => {
  const found = generateQueries(nodeTypes);
  assert.deepEqual(Object.keys(found).sort(), ["imports", "metrics", "tags"]);
  for (const text of Object.values(found)) assert.ok(isGenerated(text) && text.startsWith(GENERATED_MARK));
  assert.ok(!isGenerated("(x) @y"));
});

let python;
let pythonTypes;
let parser;

before(async () => {
  await Parser.init();
  python = await Language.load(readFileSync(new URL("../node_modules/tree-sitter-python/tree-sitter-python.wasm", import.meta.url)));
  pythonTypes = JSON.parse(readFileSync(new URL("../node_modules/tree-sitter-python/src/node-types.json", import.meta.url), "utf8"));
  parser = new Parser();
  parser.setLanguage(python);
});

function captured(text, source) {
  const query = new Query(python, text);
  const counts = {};
  for (const { name } of query.captures(parser.parse(source).rootNode)) counts[name] = (counts[name] ?? 0) + 1;
  query.delete();
  return counts;
}

test("the generated python metrics compile and count functions, parameters, branches, loops, booleans and nesting", () => {
  const source = "def f(a, b=1, *c):\n    if a and b:\n        for x in c:\n            pass\n    return a or b\n";
  assert.deepEqual(captured(generateMetrics(pythonTypes), source), { function: 1, parameter: 3, branch: 1, loop: 1, boolean: 2, nesting: 2 });
});

test("the generated python tags and imports compile and find a definition and an import", () => {
  assert.deepEqual(captured(generateTags(pythonTypes), "def f():\n    pass\n"), { "definition.function": 1, name: 1 });
  assert.equal(captured(generateImports(pythonTypes), "import os\nfrom a import b\n").import, 2);
});
