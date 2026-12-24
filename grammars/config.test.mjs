import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { Language, Parser, Query } from "web-tree-sitter";
import { ROOT, readYaml } from "../lib.mjs";
import { derivedQuery, keysRead, localFile, readConfig, sampleOf } from "./config.mjs";

const resolve = createRequire(import.meta.url).resolve;
const WASM = {
  python: "tree-sitter-python/tree-sitter-python.wasm",
  go: "tree-sitter-go/tree-sitter-go.wasm",
  rust: "tree-sitter-rust/tree-sitter-rust.wasm",
  java: "tree-sitter-java/tree-sitter-java.wasm",
  javascript: "tree-sitter-javascript/tree-sitter-javascript.wasm",
  typescript: "tree-sitter-typescript/tree-sitter-typescript.wasm",
  tsx: "tree-sitter-typescript/tree-sitter-tsx.wasm",
};
const OTHERS = process.env.CONFIG_WASM_DIR;
for (const id of ["c_sharp", "ruby", "php"]) if (OTHERS) WASM[id] = join(OTHERS, `${id}.wasm`);

// Each line is "code => expected reads", a trailing * marks a read with a default.
const CASES = {
  python: `os.getenv("A") => A
os.getenv("A", "x") => A*
os.environ.get("A", 1) => A*
environ.get("A") => A
getenv("A", "x") => A
os.environ["A"] => A
environ['A'] => A
os.getenv(f"A_{x}") =>
os.getenv(name) =>
other.get("A") =>`,
  go: `package p; var _ = os.Getenv("A") => A
package p; var _, _ = os.LookupEnv("A") => A
package p; var _ = viper.GetString("db.max-size") => DB_MAX_SIZE
package p; func f() { viper.SetDefault("db.port", 1); viper.GetInt("db.port") } => DB_PORT*
package p; var _ = os.Open("A") =>`,
  rust: `fn f() { std::env::var("A"); } => A
fn f() { env::var_os("A").map_or(1, g); } => A*
fn f() { env::var("A").unwrap_or_default(); } => A*
fn f() { env::var("A").ok().unwrap_or_else(g); } => A*
fn f() { env::var("A").ok(); } => A
struct S { #[arg(long, env = "A")] a: u8 } => A
struct S { #[arg(env = "A", default_value = "1")] a: u8 } => A*
struct S { #[arg(default_value_t = 1, env = "A")] a: u8 } => A*`,
  java: `class C { String a = System.getenv("A"); } => A
class C { @Value("\${server.port:80}") int p; } => server.port*
class C { @Value("\${server.port}") int p; } => server.port
class C { @Value("literal") String p; } =>`,
  javascript: `process.env.A; => A
import.meta.env.A; => A
process.env["A"]; => A
Deno.env.get("A"); => A
x = process.env.A || "d"; => A*
x = process.env["A"] ?? "d"; => A*
x = y || process.env.A || "d"; => A*
x = Deno.env.get("A") ?? "d"; => A*
const {A, B = 1, C: d, E: f = 2} = process.env; => A,B*,C,E*
const {A} = import.meta.env; => A
process.other.A; =>`,
  c_sharp: `class C { string a = Environment.GetEnvironmentVariable("A"); } => A
class C { string a = System.Environment.GetEnvironmentVariable("A") ?? "d"; } => A*`,
  ruby: `ENV.fetch("A") => A
ENV.fetch("A", "d") => A*
ENV["A"] => A
x = ENV['A'] || "d" => A*`,
  php: `<?php getenv("A"); => A
<?php $x = $_ENV['A'] ?? 'd'; => A*
<?php echo $_SERVER["A"]; => A
<?php $x = getenv('A') || 1; => A*`,
};
CASES.typescript = CASES.tsx = CASES.javascript;

function reads(query, tree) {
  const found = new Map();
  const defaulted = new Set();
  for (const match of query.matches(tree.rootNode)) {
    const captures = Object.fromEntries(match.captures.map((capture) => [capture.name, capture.node]));
    const node = captures["config.key"] ?? captures["config.defaulted"];
    const settings = match.setProperties ?? query.setProperties?.[match.patternIndex ?? match.pattern] ?? {};
    let name = node.text;
    let hasDefault = "config.default" in captures;
    if (settings["config.pattern"]) {
      const groups = new RegExp(settings["config.pattern"].replaceAll("(?P<", "(?<")).exec(name)?.groups;
      if (!groups?.key) continue;
      hasDefault ||= groups.default !== undefined;
      name = groups.key;
    }
    if (settings["config.case"] === "env") name = name.replaceAll(/[.-]/g, "_").toUpperCase();
    if ("config.defaulted" in captures) defaulted.add(name);
    else {
      const key = `${node.startIndex}:${name}`;
      found.set(key, [name, found.get(key)?.[1] || hasDefault]);
    }
  }
  return [...found.values()].map(([name, hasDefault]) => (hasDefault || defaulted.has(name) ? `${name}*` : name)).sort();
}

test("each config query reads the keys and defaults of its language", async () => {
  await Parser.init();
  for (const [id, wasm] of Object.entries(WASM)) {
    const language = await Language.load(id in { c_sharp: 1, ruby: 1, php: 1 } ? wasm : resolve(wasm));
    const source = ["typescript", "tsx"].includes(id) ? "javascript" : id;
    const query = new Query(language, readFileSync(join(ROOT, `grammars/config/${source}.scm`), "utf8"));
    const parser = new Parser().setLanguage(language);
    for (const line of CASES[id].split("\n")) {
      const [code, expected] = line.split(" =>");
      const tree = parser.parse(code);
      assert.equal(tree.rootNode.hasError, false, `${id} does not parse: ${code}`);
      assert.deepEqual(reads(query, tree), expected.trim() ? expected.trim().split(",").sort() : [], `${id}: ${code}`);
    }
  }
});

test("every grammar is classified for configuration reads exactly once", () => {
  const config = readConfig();
  const sources = readYaml("grammars/sources.yaml").grammars;
  const ids = new Set([...sources, ...readYaml("grammars/built.yaml").grammars].map((grammar) => grammar.id));
  const inherited = sources.filter((grammar) => grammar.inherit_queries?.some((parent) => existsSync(join(ROOT, localFile(parent))))).map((grammar) => grammar.id);
  const queried = new Set([...Object.keys(config.grammars), ...inherited, ...[...ids].filter((id) => existsSync(join(ROOT, localFile(id))))]);
  const reasoned = [config.none, config.embedded, config.pending].flatMap((group) => Object.values(group).flat());
  assert.deepEqual([...queried, ...reasoned].sort(), [...ids].sort());
});

test("a derived query reads its samples and refuses a sample it cannot prove", async () => {
  await Parser.init();
  const language = await Language.load(resolve("tree-sitter-c/tree-sitter-c.wasm"));
  const sample = sampleOf(readConfig(), "c");
  const parser = new Parser().setLanguage(language);
  const query = new Query(language, derivedQuery({ sample, language }));
  const found = keysRead(query, parser.parse('void f() { getenv("A"); secure_getenv("B"); puts("C"); getenv(name); }').rootNode);
  assert.deepEqual(found, ["A", "B"]);
  assert.throws(() => derivedQuery({ sample: { ...sample, reads: ['getenv("KEY"'] }, language }), /does not parse/);
});
