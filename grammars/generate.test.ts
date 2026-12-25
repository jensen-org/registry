import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { Language, Parser, Query } from "web-tree-sitter";
import { parseJson } from "../lib.ts";
import { GENERATED_MARK, generateImports, generateMetrics, generateQueries, generateTags, isGenerated, nodeTypesShape } from "./generate.ts";
import type { NodeType } from "../interfaces/grammars.ts";

const nodeTypes: NodeType[] = [
  { type: "function_definition", named: true, fields: { name: { types: [] }, body: { types: [] } } },
  { type: "class_declaration", named: true, fields: { name: { types: [] } } },
  { type: "struct_item", named: true, fields: { name: { types: [] } } },
  { type: "method_definition", named: true, fields: { name: { types: [] } } },
  { type: "variable_declaration", named: true, fields: { name: { types: [] } } },
  { type: "_hidden_definition", named: true, fields: { name: { types: [] } } },
  { type: "call_expression", named: true, fields: { function: { types: [] } } },
  { type: "import_statement", named: true, fields: { source: { types: [] } } },
  { type: "use_declaration", named: true, fields: { argument: { types: [] } } },
  { type: "preproc_include", named: true, fields: { path: { types: [] } } },
  { type: "import", named: true, fields: {} },
];

test("a definition node with a name field becomes a tag with the kind its type names", () => {
  const text = generateTags(nodeTypes);
  assert.match(text!, /\(function_definition name: \(_\) @name\) @definition\.function/);
  assert.match(text!, /\(class_declaration name: \(_\) @name\) @definition\.class/);
  assert.match(text!, /\(struct_item name: \(_\) @name\) @definition\.type/);
  assert.match(text!, /\(method_definition name: \(_\) @name\) @definition\.method/);
  assert.doesNotMatch(text!, /variable_declaration|_hidden|call_expression/);
});

test("no definition nodes means no query at all rather than an empty one", () => {
  assert.equal(generateTags([{ type: "program", named: true, fields: {} }]), null);
  assert.equal(generateMetrics([{ type: "program", named: true, fields: {} }]), null);
});

test("an import node captures the field that names what is imported, a C include included", () => {
  const text = generateImports(nodeTypes);
  assert.match(text!, /\(import_statement source: \(_\) @import\)/);
  assert.match(text!, /\(use_declaration argument: \(_\) @import\)/);
  assert.match(text!, /\(preproc_include path: \(_\) @import\)/);
  assert.doesNotMatch(text!, /\(import /);
});

test("a module declaration without a body is an import, one with a body is not", () => {
  const found = generateImports([
    { type: "mod_item", named: true, fields: { name: { required: true, types: [] }, body: { required: false, types: [] } } },
    { type: "module_item", named: true, fields: { name: { required: true, types: [] }, body: { required: true, types: [] } } },
  ]);
  assert.match(found!, /\(mod_item name: \(_\) @import !body\)/);
  assert.doesNotMatch(found!, /module_item/);
});

const fieldless: NodeType[] = [
  { type: "function_declaration", named: true, children: { types: [{ type: "simple_identifier", named: true }, { type: "function_value_parameters", named: true }, { type: "function_body", named: true }] } },
  { type: "function_value_parameters", named: true, children: { types: [{ type: "parameter", named: true }] } },
  { type: "import", named: true, children: { types: [{ type: "qualified_identifier", named: true }, { type: "asterisk", named: true }] } },
];

test("a grammar that declares no fields is read through the children its nodes hold", () => {
  assert.match(generateTags(fieldless)!, /\(function_declaration \[\(simple_identifier\)\] @name\) @definition\.function/);
  assert.match(generateImports(fieldless)!, /\(import \[\(qualified_identifier\)\] @import\)/);
  const metrics = generateMetrics(fieldless);
  assert.match(metrics!, /\(function_declaration\) @function/);
  assert.match(metrics!, /\(function_value_parameters \[\(parameter\)\] @parameter\)/);
});

test("every generated query starts with the mark that tells it from an upstream one", () => {
  const found = generateQueries(nodeTypes);
  assert.deepEqual(Object.keys(found).sort(), ["metrics", "tags"]);
  for (const text of Object.values(found)) assert.ok(isGenerated(text) && text.startsWith(GENERATED_MARK));
  assert.ok(!isGenerated("(x) @y"));
});

let python: Language;
let pythonTypes: NodeType[];
let parser: Parser;

before(async () => {
  await Parser.init();
  python = await Language.load(readFileSync(new URL("../node_modules/tree-sitter-python/tree-sitter-python.wasm", import.meta.url)));
  pythonTypes = nodeTypesShape(parseJson(readFileSync(new URL("../node_modules/tree-sitter-python/src/node-types.json", import.meta.url), "utf8")), "python node types");
  parser = new Parser();
  parser.setLanguage(python);
});

function captured(text: string, source: string) {
  const query = new Query(python, text);
  const counts: Record<string, number> = {};
  for (const { name } of query.captures(parser.parse(source)!.rootNode)) counts[name] = (counts[name] ?? 0) + 1;
  query.delete();
  return counts;
}

test("the generated python metrics compile and count functions, parameters, branches, loops, booleans and nesting", () => {
  const source = "def f(a, b=1, *c):\n    if a and b:\n        for x in c:\n            pass\n    return a or b\n";
  assert.deepEqual(captured(generateMetrics(pythonTypes)!, source), { function: 1, parameter: 3, branch: 1, loop: 1, boolean: 2, nesting: 2 });
});

test("the generated python tags and imports compile and find a definition and an import", () => {
  assert.deepEqual(captured(generateTags(pythonTypes)!, "def f():\n    pass\n"), { "definition.function": 1, name: 1 });
  assert.equal(captured(generateImports(pythonTypes)!, "import os\nfrom a import b\n").import, 2);
});

const wasmOf = (grammar: string, file = `tree-sitter-${grammar}`) => readFileSync(new URL(`../node_modules/tree-sitter-${grammar}/${file}.wasm`, import.meta.url));
const typesOf = (grammar: string, dir = "src") => nodeTypesShape(parseJson(readFileSync(new URL(`../node_modules/tree-sitter-${grammar}/${dir}/node-types.json`, import.meta.url), "utf8")), grammar);

async function importLeaves({ grammar, wasm = wasmOf(grammar), types = typesOf(grammar), source }: { grammar: string; wasm?: Uint8Array; types?: NodeType[]; source: string }) {
  const language = await Language.load(wasm);
  const local = new Parser();
  local.setLanguage(language);
  const query = new Query(language, generateImports(types)!);
  const tree = local.parse(source)!;
  const found = query.captures(tree.rootNode);
  const statements = found.filter((capture) => capture.name === "import.statement").map((capture) => [capture.node.startIndex, capture.node.endIndex]);
  const leaves = found.filter((capture) => capture.name === "import.leaf" && statements.some(([from, to]) => capture.node.startIndex >= from && capture.node.endIndex <= to)).map((capture) => capture.node.text);
  query.delete();
  local.delete();
  return [...new Set(leaves)].sort();
}

test("the generated imports capture one leaf per imported name on the real grammars", async () => {
  assert.deepEqual(await importLeaves({ grammar: "rust", source: "use a::b;\nuse c::{d, e::f, g::{h, i as j}};\nuse k::*;\nuse std::io::Result as R;\nextern crate serde;\nmod m;\n" }), ["Result", "b", "d", "f", "h", "i", "m", "serde"]);
  assert.deepEqual(await importLeaves({ grammar: "javascript", source: "import d, { a, b as c } from 'x';\nimport * as ns from 'y';\n" }), ["a", "b", "d", "ns"]);
  assert.deepEqual(await importLeaves({ grammar: "typescript", wasm: wasmOf("typescript", "tree-sitter-typescript"), types: typesOf("typescript", "typescript/src"), source: "import type { T } from 'x';\nimport d, { a } from 'y';\n" }), ["T", "a", "d"].sort());
  assert.deepEqual(await importLeaves({ grammar: "python", source: "import os\nimport a.b.c\nfrom p.q import r, s as t\n" }), ["c", "os", "r", "s"].sort());
  assert.deepEqual(await importLeaves({ grammar: "go", source: 'package m\nimport (\n  "fmt"\n  x "os/exec"\n)\n' }), ['"fmt"', '"os/exec"']);
  assert.deepEqual(await importLeaves({ grammar: "java", source: "import java.util.List;\nimport static a.b.C.d;\n" }), ["List", "d"].sort());
  assert.deepEqual(await importLeaves({ grammar: "c", source: '#include <stdio.h>\n#include "local.h"\n' }), ['"local.h"', "<stdio.h>"].sort());
});
