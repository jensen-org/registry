//! Derives each grammar's config query from the sample reads in grammars/config.yaml and proves it on that grammar's parser.

import { Parser, Query } from "web-tree-sitter";
import { readYaml } from "../lib.mjs";

export const CONFIG_FILE = "grammars/config.yaml";

const KEY = "QZKEY";
const DEFAULT = "QZDEF";
const ANY = "QZANY";
const SLOT = "§";
const KEY_SHAPE = "[A-Za-z_][A-Za-z0-9_.-]*";
const QUOTES = /^["'`]*$/;
const QUOTED = "[\"'`]";
const PUNCTUATION = new Set(["(", ")", "{", "}", ","]);

const literal = (text) => JSON.stringify(text);
const escaped = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
const affixes = (node, word) => node.text.split(word);

export function sampleOf(config, id) {
  const own = config.grammars[id];
  if (!own?.like) return own;
  const { like, ...rest } = own;
  return { ...sampleOf(config, like), ...rest };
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

const spans = (node, start, end) => node.startIndex === start && node.endIndex === end;

function textPattern({ node, pattern }, shape) {
  const test = pattern.replace("{key}", shape).replace("(?P<default>", "(?:");
  const nodes = [node].flat().map((type) => `(${type})`).join(" ");
  return `([${nodes}] @config.key\n  (#match? @config.key ${literal(test)})\n  (#set! config.pattern ${literal(pattern.replace("{key}", `(?P<key>${shape})`))}))`;
}

function patternOf(root, shape, { open: loose = [], case: casing, declares, defaulted, inner }) {
  const predicates = [];
  const key = outermost(root.tree, KEY);
  const separate = root.tree.text.includes(DEFAULT) && !key.text.includes(DEFAULT);
  const fallback = separate ? outermost(root.tree, DEFAULT, true) : null;
  const overflows = key.startIndex < root.start || key.endIndex > root.end;
  if (overflows && key.text.trim().length > root.end - root.start) throw new Error(`the key sits in ${literal(key.text)}, which is larger than the sample`);
  const holds = (node, target) => target && node.startIndex <= target.startIndex && node.endIndex >= target.endIndex;
  let names = 0;
  let marked = false;
  const write = (node) => {
    const here = inner && !marked && spans(node, ...inner) && node.isNamed;
    if (here) marked = true;
    const written = shaped(node);
    return here ? `${written} @config.read` : written;
  };
  const shaped = (node) => {
    if (node.equals(key)) {
      const [before, after] = affixes(node, KEY);
      const quoted = before && after && QUOTES.test(before) && QUOTES.test(after);
      const regex = (text) => escaped(text).replace(DEFAULT, "(?<default>.*?)");
      const wrapped = quoted ? [QUOTED, QUOTED] : [regex(before), regex(after)];
      const [open, close] = [quoted || !before ? "^" : /^\w/.test(before) ? "\\b" : "", quoted || !after ? "$" : /\w$/.test(after) ? "\\b" : ""];
      const anchored = (name) => `${open}${wrapped[0]}${name}${wrapped[1]}${close}`;
      predicates.push(`(#match? @config.key ${literal(anchored(shape).replace("(?<default>", "(?:"))})`);
      if (!quoted && (before || after)) predicates.push(`(#set! config.pattern ${literal(anchored(`(?P<key>${shape})`).replace("(?<default>", "(?P<default>"))})`);
      return `(${node.type}) ${declares ? "@config.defaulted " : ""}@config.key`;
    }
    if (node.text === ANY) return "(_)";
    if (!node.childCount && node.text.endsWith(ANY)) {
      const name = `@_${names++}`;
      predicates.push(`(#match? ${name} ${literal(`^${escaped(node.text.slice(0, -ANY.length))}`)})`);
      return `(${node.type}) ${name}`;
    }
    if (fallback && node.equals(fallback)) return "(_) @config.default";
    if (!node.isNamed) return literal(node.type);
    if (!holds(node, key) && !holds(node, fallback) && !node.text.includes(ANY)) {
      const name = `@_${names++}`;
      const bare = node.text.trim();
      predicates.push(bare === node.text ? `(#eq? ${name} ${literal(bare)})` : `(#match? ${name} ${literal(`^\\s*${escaped(bare)}\\s*$`)})`);
      return `(${node.type}) ${name}`;
    }
    const child = (one) => {
      const field = node.fieldNameForChild(node.children.findIndex((other) => other.equals(one)));
      return `${field ? `${field}: ` : ""}${write(one)}`;
    };
    if (loose.includes(node.type)) {
      let last = -2;
      const runs = node.children.flatMap((one, at) => {
        if (PUNCTUATION.has(one.type) || one.text === ANY) return [];
        const joint = at === last + 1 ? ". " : "";
        last = at;
        return [`${joint}${child(one)}`];
      });
      return `(${node.type} ${runs.join(" ")})`;
    }
    const inside = node.children.filter((child) => child.endIndex > root.start && child.startIndex < root.end);
    const whole = inside.length === node.childCount;
    const open = inside.at(-1)?.type === ")" && (holds(inside.at(-2), key) || holds(inside.at(-2), fallback) || inside.at(-2).text.includes(ANY));
    const kept = open ? inside.slice(0, -1) : inside;
    const children = kept.map(child);
    return `(${[whole ? node.type : "_", whole ? "." : "", children.join(" . "), whole && !open ? "." : ""].filter(Boolean).join(" ")})`;
  };
  const body = write(root.node);
  const own = root.node.children.every((child) => child.endIndex > root.start && child.startIndex < root.end);
  if (casing) predicates.push(`(#set! config.case ${literal(casing)})`);
  const captures = `${own && !marked && !inner ? " @config.read" : ""}${defaulted ? " @config.default" : ""}`;
  return `(${body}${captures}\n  ${predicates.join("\n  ")})`;
}

function parsed(parser, wrap, snippet) {
  const [head, tail = ""] = wrap.split(SLOT);
  const code = `${head}${snippet}${tail}`;
  const tree = parser.parse(code);
  if (tree.rootNode.hasError) throw new Error(`does not parse ${literal(code)}: ${tree.rootNode}`);
  const [start, end] = [head.length, head.length + snippet.length];
  return { tree: tree.rootNode, node: tree.rootNode.descendantForIndex(start, end - 1), start, end };
}

export function keysRead(query, root) {
  const found = new Map();
  const declared = new Set();
  for (const match of query.matches(root)) {
    const captures = new Map(match.captures.map((capture) => [capture.name, capture.node]));
    const node = captures.get("config.key") ?? captures.get("config.defaulted");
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
    if (settings["config.case"] === "env") name = name.replaceAll(/[.-]/g, "_").toUpperCase();
    if (captures.has("config.defaulted")) declared.add(name);
    else found.set(name, found.get(name) || defaulted);
  }
  const unread = [...declared].filter((name) => !found.has(name)).map((name) => `${name}?`);
  return [...[...found].map(([name, defaulted]) => (defaulted || declared.has(name) ? `${name}*` : name)), ...unread];
}

const filled = (snippet, key, fallback, any = "Zz") => snippet.replaceAll("KEY", key).replaceAll("DEFAULT", fallback).replaceAll("ANY", any);

const misspelled = (snippet) => {
  const word = /(?<![A-Za-z_])(?!KEY|DEFAULT|[A-Za-z_]*ANY)[A-Za-z_]{2,}/.exec(snippet);
  return word ? filled(`${snippet.slice(0, word.index)}zz${snippet.slice(word.index)}`, "OTHER", "other") : snippet.includes("DEFAULT") ? "OTHER" : "OTHER_NAME";
};

export function samplesOf(sample) {
  return [sample, ...(sample.more ?? []).map((group) => ({ wrap: sample.wrap, key: sample.key, ...group }))].flatMap((group) => {
    const wrap = group.wrap ?? SLOT;
    const plain = group.reads.map((snippet) => ({ ...group, wrap, snippet }));
    const wrapped = (group.fallbacks ?? []).flatMap((template) =>
      group.reads.map((read) => {
        const [before, after] = template.split(SLOT);
        return { ...group, wrap, snippet: `${before}${read}${after}`, defaulted: true, within: [before.length, read.length] };
      }),
    );
    return [...plain, ...wrapped];
  });
}

const expectedOf = ({ snippet, defaulted, declares }) => (declares ? "OTHER_NAME?" : defaulted || snippet.includes("DEFAULT") ? "OTHER_NAME*" : "OTHER_NAME");

export function derivedQuery({ sample, language }) {
  const parser = new Parser().setLanguage(language);
  const samples = samplesOf(sample);
  const patterns = [...new Set(samples.map((one) => {
    if (one.match) return textPattern(one.match, one.key ?? KEY_SHAPE);
    const root = parsed(parser, one.wrap, filled(one.snippet, KEY, DEFAULT, ANY));
    const [before, length] = one.within ?? [];
    const inner = one.within && [root.start + filled(one.snippet.slice(0, before), KEY, DEFAULT, ANY).length, root.start + filled(one.snippet.slice(0, before + length), KEY, DEFAULT, ANY).length];
    return patternOf(root, one.key ?? KEY_SHAPE, { ...one, inner });
  }))];
  const text = `${patterns.join("\n")}\n`;
  const query = new Query(language, text);
  for (const one of samples) {
    const { snippet, wrap } = one;
    const code = parsed(parser, wrap, filled(snippet, "OTHER_NAME", "other"));
    const early = query.captures(code.tree).find((capture) => capture.name === "config.read" && capture.node.startIndex < code.start && capture.node.text.trimStart().length === capture.node.text.length);
    if (early) throw new Error(`${literal(snippet)} reports its line from ${literal(early.node.text)}, which starts before the read`);
    const read = keysRead(query, code.tree);
    if (read.join() !== expectedOf(one)) throw new Error(`${literal(snippet)} reads [${read}] and not ${expectedOf(one)}`);
    const wrong = misspelled(snippet);
    const [head, tail = ""] = wrap.split(SLOT);
    const stray = keysRead(query, parser.parse(`${head}${wrong}${tail}`).rootNode);
    if (stray.length) throw new Error(`${literal(wrong)} must read nothing and reads [${stray}]`);
  }
  query.delete();
  parser.delete();
  return text;
}

export const configText = ({ config, id, language }) => derivedQuery({ sample: sampleOf(config, id), language });

export function injectionsText({ config, id, language }) {
  const text = `${Object.entries(config.injections[id])
    .map(([target, pattern]) => `(${pattern}\n  (#set! injection.language ${literal(target)}))`)
    .join("\n")}\n`;
  new Query(language, text).delete();
  return text;
}

export const derivedText = ({ name, ...rest }) => (name === "injections" ? injectionsText(rest) : configText(rest));

export const readConfig = () => readYaml(CONFIG_FILE);
