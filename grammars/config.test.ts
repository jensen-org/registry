import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { Language, Parser, Query } from "web-tree-sitter";
import { ROOT, readYaml, shape } from "../lib.ts";
import { configText, derivedQuery, keysRead, readConfig, sampleOf } from "./config.ts";

const resolve = createRequire(import.meta.url).resolve;
const WASM: Record<string, string> = {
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
const CASES: Record<string, string> = {
  python: `os.getenv("A") => A
os.getenv("A", "x") => A*
os.environ.get("A", 1) => A*
environ.get("A") => A
getenv("A", "x") => A*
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
class C { @Value("literal") String p; } =>
class C { String a = getenv("A"); } => A
class C { @Value("\${servers[0].name}") String p; } => servers[0].name`,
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
process.other.A; =>
x = y ?? process.env.A ?? "d"; => A*
x = y && process.env.A || "d"; => A*
const { foo } = props; =>
function f({ a }) {} =>`,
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
CASES.typescript = CASES.tsx = CASES.javascript!;

const idsShape = shape({ properties: { grammars: { elements: { properties: { id: { type: "string" } }, additionalProperties: true } } }, additionalProperties: true });
const exceptionsShape = shape({
  properties: {
    entries: {
      elements: {
        properties: { target: { optionalProperties: { id: { type: "string" } }, additionalProperties: true } },
        optionalProperties: { set: { optionalProperties: { embeds: { elements: { type: "string" } } }, additionalProperties: true } },
        additionalProperties: true,
      },
    },
  },
  additionalProperties: true,
});

test("each config query reads the keys and defaults of its language", async () => {
  await Parser.init();
  const config = readConfig();
  for (const [id, wasm] of Object.entries(WASM)) {
    const language = await Language.load(id in { c_sharp: 1, ruby: 1, php: 1 } ? wasm : resolve(wasm));
    const query = new Query(language, configText({ config, id, language }));
    const parser = new Parser().setLanguage(language);
    for (const line of CASES[id]!.split("\n")) {
      const [code = "", expected = ""] = line.split(" =>");
      const tree = parser.parse(code)!;
      assert.equal(tree.rootNode.hasError, false, `${id} does not parse: ${code}`);
      assert.deepEqual(keysRead(query, tree.rootNode).sort(), expected.trim() ? expected.trim().split(",").sort() : [], `${id}: ${code}`);
    }
  }
});

test("a read behind a fallback chain reports the line of the reader", async () => {
  await Parser.init();
  const language = await Language.load(resolve(WASM.javascript!));
  const query = new Query(language, configText({ config: readConfig(), id: "javascript", language }));
  const tree = new Parser().setLanguage(language).parse('x = y ||\n process.env.A || "d";')!;
  const rows = query.captures(tree.rootNode).filter((capture) => capture.name === "config.read").map((capture) => capture.node.startPosition.row);
  assert.deepEqual([...new Set(rows)], [1]);
});

test("every grammar has a config query or a reason, and names its documentation", () => {
  const config = readConfig();
  const sources = idsShape(readYaml("grammars/sources.yaml"), "sources").grammars;
  const ids = new Set([...sources, ...idsShape(readYaml("grammars/built.yaml"), "built").grammars].map((grammar) => grammar.id));
  assert.deepEqual([...Object.keys(config.grammars), ...Object.keys(config.unread)].sort(), [...ids].sort());
  for (const [id, entry] of [...Object.entries(config.grammars), ...Object.entries(config.unread)]) assert.match(entry.doc ?? "", /^https?:\/\//, `${id} names no documentation`);
  for (const [id, entry] of Object.entries(config.grammars)) for (const url of entry.refs ?? []) assert.match(url, /^https:\/\//, id);
  for (const [id, entry] of Object.entries(config.unread)) assert.ok(entry.why, `${id} gives no reason`);
});

test("a derived query reads its samples and refuses a sample it cannot prove", async () => {
  await Parser.init();
  const language = await Language.load(resolve("tree-sitter-c/tree-sitter-c.wasm"));
  const sample = sampleOf(readConfig(), "c")!;
  const parser = new Parser().setLanguage(language);
  const query = new Query(language, derivedQuery({ sample, language }));
  const found = keysRead(query, parser.parse('void f() { getenv("A"); secure_getenv("B"); puts("C"); getenv(name); }')!.rootNode);
  assert.deepEqual(found, ["A", "B"]);
  assert.throws(() => derivedQuery({ sample: { ...sample, reads: ['getenv("KEY"'] }, language }), /does not parse/);
});

test("every language a host injects is one its filetype embeds", () => {
  const embeds = new Map(exceptionsShape(readYaml("tools/exceptions.yaml"), "exceptions").entries.filter((entry) => entry.set?.embeds).map((entry) => [entry.target.id, entry.set!.embeds!]));
  const { injections, unread } = readConfig();
  for (const [host, targets] of Object.entries(injections)) {
    if (!embeds.has(host)) assert.match(unread[host]!.why!, /no registry language/, host);
    else assert.deepEqual(Object.keys(targets).filter((target) => !embeds.get(host)!.includes(target)), [], host);
  }
});
