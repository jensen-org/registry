//! Derives each grammar's config query from the sample reads in grammars/config.yaml and proves it on that grammar's parser.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Parser, Query } from "web-tree-sitter";
import { ROOT, readYaml } from "../lib.mjs";

export const CONFIG_FILE = "grammars/config.yaml";

const KEY = "QZKEY";
const DEFAULT = "QZDEF";
const ANY = "QZANY";
const SLOT = "§";
const KEY_SHAPE = "[A-Za-z_][A-Za-z0-9_.-]*";
const QUOTES = /^["'`]*$/;
const QUOTED = "[\"'`]";

const literal = (text) => JSON.stringify(text);
const escaped = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
const affixes = (node, word) => node.text.split(word);

export const localFile = (id) => `grammars/config/${id}.scm`;

export function sampleOf(config, id) {
  const own = config.grammars[id];
  if (!own?.like) return own;
  const { like, ...rest } = own;
  return { ...sampleOf(config, like), ...rest, base: like };
}

function outermost(root, word, climbEqual = false) {
  let node = root;
  for (let next = node; next; next = node.children.find((child) => child.text.includes(word))) node = next;
  let found = node;
  for (let parent = node.parent; parent; parent = parent.parent) {
    const parts = affixes(parent, word);
    if (parts.length !== 2 || !parts.every((part) => QUOTES.test(part))) break;
    if (climbEqual || parent.text.length > found.text.length) found = parent;
  }
  return found;
}

function patternOf(root, shape) {
  const predicates = [];
  const key = outermost(root.tree, KEY);
  const separate = root.tree.text.includes(DEFAULT) && !key.text.includes(DEFAULT);
  const fallback = separate ? outermost(root.tree, DEFAULT, true) : null;
  const overflows = key.startIndex < root.start || key.endIndex > root.end;
  if (overflows && key.text.trim().length > root.end - root.start) throw new Error(`the key sits in ${literal(key.text)}, which is larger than the sample`);
  const holds = (node, target) => target && node.startIndex <= target.startIndex && node.endIndex >= target.endIndex;
  let names = 0;
  const write = (node) => {
    if (node.equals(key)) {
      const [before, after] = affixes(node, KEY);
      const quoted = before && after && QUOTES.test(before) && QUOTES.test(after);
      const regex = (text) => escaped(text).replace(DEFAULT, "(?<default>.*?)");
      const wrapped = quoted ? [QUOTED, QUOTED] : [regex(before), regex(after)];
      const [open, close] = [quoted || !before ? "^" : /^\w/.test(before) ? "\\b" : "", quoted || !after ? "$" : /\w$/.test(after) ? "\\b" : ""];
      const anchored = (name) => `${open}${wrapped[0]}${name}${wrapped[1]}${close}`;
      predicates.push(`(#match? @config.key ${literal(anchored(shape).replace("(?<default>", "(?:"))})`);
      if (!quoted && (before || after)) predicates.push(`(#set! config.pattern ${literal(anchored(`(?P<key>${shape})`).replace("(?<default>", "(?P<default>"))})`);
      return `(${node.type}) @config.key`;
    }
    if (node.text === ANY) return "(_)";
    if (fallback && node.equals(fallback)) return "(_) @config.default";
    if (!node.isNamed) return literal(node.type);
    if (!holds(node, key) && !holds(node, fallback) && !node.text.includes(ANY)) {
      const name = `@_${names++}`;
      const bare = node.text.trim();
      predicates.push(bare === node.text ? `(#eq? ${name} ${literal(bare)})` : `(#match? ${name} ${literal(`^\\s*${escaped(bare)}\\s*$`)})`);
      return `(${node.type}) ${name}`;
    }
    const inside = node.children.filter((child) => child.endIndex > root.start && child.startIndex < root.end);
    const whole = inside.length === node.childCount;
    const open = inside.at(-1)?.type === ")" && (holds(inside.at(-2), key) || holds(inside.at(-2), fallback) || inside.at(-2).text.includes(ANY));
    const kept = open ? inside.slice(0, -1) : inside;
    const children = kept.map((child) => {
      const field = node.fieldNameForChild(node.children.findIndex((other) => other.equals(child)));
      return `${field ? `${field}: ` : ""}${write(child)}`;
    });
    return `(${[whole ? node.type : "_", whole ? "." : "", children.join(" . "), whole && !open ? "." : ""].filter(Boolean).join(" ")})`;
  };
  const body = write(root.node);
  const own = root.node.children.every((child) => child.endIndex > root.start && child.startIndex < root.end);
  return `(${body}${own ? " @config.read" : ""}\n  ${predicates.join("\n  ")})`;
}

function parsed(parser, sample, snippet) {
  const [head, tail = ""] = (sample.wrap ?? SLOT).split(SLOT);
  const code = `${head}${snippet}${tail}`;
  const tree = parser.parse(code);
  if (tree.rootNode.hasError) throw new Error(`does not parse ${literal(code)}: ${tree.rootNode}`);
  const [start, end] = [head.length, head.length + snippet.length];
  return { tree: tree.rootNode, node: tree.rootNode.descendantForIndex(start, end - 1), start, end };
}

export function keysRead(query, root) {
  const found = new Map();
  for (const match of query.matches(root)) {
    const captures = new Map(match.captures.map((capture) => [capture.name, capture.node]));
    const node = captures.get("config.key");
    if (!node) continue;
    const settings = match.setProperties ?? query.setProperties?.[match.patternIndex ?? match.pattern] ?? {};
    let name = node.text.replaceAll(/^["'`]+|["'`]+$/g, "");
    let defaulted = captures.has("config.default");
    if (settings["config.pattern"]) {
      const groups = new RegExp(settings["config.pattern"].replaceAll("(?P<", "(?<")).exec(node.text)?.groups;
      if (!groups?.key) continue;
      defaulted ||= groups.default !== undefined;
      name = groups.key;
    }
    found.set(name, found.get(name) || defaulted);
  }
  return [...found].map(([name, defaulted]) => (defaulted ? `${name}*` : name));
}

const filled = (snippet, key, fallback, any = "Zz") => snippet.replaceAll("KEY", key).replaceAll("DEFAULT", fallback).replaceAll("ANY", any);

const misspelled = (snippet) => {
  const word = /(?<![A-Za-z_])(?!KEY|DEFAULT|ANY)[A-Za-z_]{2,}/.exec(snippet);
  return word ? filled(`${snippet.slice(0, word.index)}zz${snippet.slice(word.index)}`, "OTHER", "other") : snippet.includes("DEFAULT") ? "OTHER" : "OTHER_NAME";
};

export function derivedQuery({ sample, language, local = "" }) {
  const parser = new Parser().setLanguage(language);
  const shape = sample.key ?? KEY_SHAPE;
  const patterns = [...new Set(sample.reads.map((snippet) => patternOf(parsed(parser, sample, filled(snippet, KEY, DEFAULT, ANY)), shape)))];
  const text = `${[local.trimEnd(), ...patterns].filter(Boolean).join("\n")}\n`;
  const query = new Query(language, text);
  for (const snippet of sample.reads) {
    const code = parsed(parser, sample, filled(snippet, "OTHER_NAME", "other"));
    const early = query.captures(code.tree).find((capture) => capture.name === "config.read" && capture.node.startIndex < code.start && capture.node.text.trimStart().length === capture.node.text.length);
    if (early) throw new Error(`${literal(snippet)} reports its line from ${literal(early.node.text)}, which starts before the read`);
    const expected = snippet.includes("DEFAULT") ? "OTHER_NAME*" : "OTHER_NAME";
    const read = keysRead(query, code.tree);
    if (read.join() !== expected) throw new Error(`${literal(snippet)} reads [${read}] and not ${expected}`);
    const wrong = misspelled(snippet);
    const [head, tail = ""] = (sample.wrap ?? SLOT).split(SLOT);
    const stray = keysRead(query, parser.parse(`${head}${wrong}${tail}`).rootNode);
    if (stray.length) throw new Error(`${literal(wrong)} must read nothing and reads [${stray}]`);
  }
  query.delete();
  parser.delete();
  return text;
}

export function configText({ config, id, parents = [], language }) {
  const sample = sampleOf(config, id);
  const local = [id, sample?.local ?? sample?.base, ...parents].filter(Boolean).map(localFile).find((path) => existsSync(join(ROOT, path)));
  return derivedQuery({ sample, language, local: local ? readFileSync(join(ROOT, local), "utf8") : "" });
}

export const readConfig = () => readYaml(CONFIG_FILE);
