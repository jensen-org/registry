//! Turns what each upstream says about a language's editing behaviour into VS Code language configuration fields, then merges them by one ordered precedence per field and names the source of each.

import bidiFactory from "bidi-js";
import { byText } from "./common.mjs";

const bidi = bidiFactory();

export const FIELDS = ["comments", "brackets", "autoClosingPairs", "surroundingPairs", "indent", "wordPattern", "folding", "indentationRules", "onEnterRules"];
export const REQUIRED = ["comments", "brackets", "autoClosingPairs", "surroundingPairs"];

export const PRECEDENCE = {
  comments: ["vscode", "helix"],
  brackets: ["vscode", "highlights", "nvim", "grammar"],
  autoClosingPairs: ["vscode", "helix", "highlights", "nvim", "grammar"],
  surroundingPairs: ["vscode", "highlights", "nvim", "grammar"],
  indent: ["helix"],
  wordPattern: ["vscode"],
  folding: ["vscode"],
  indentationRules: ["vscode"],
  onEnterRules: ["vscode"],
};

const pair = (item) => (Array.isArray(item) ? { open: item[0], close: item[1] } : { open: item.open, close: item.close, ...(item.notIn ? { notIn: [...item.notIn] } : {}) });
const pairs = (list) => list.map(pair);
const drop = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));

export function fromVscode(config) {
  const line = typeof config.comments?.lineComment === "object" ? config.comments.lineComment.comment : config.comments?.lineComment;
  const comments = config.comments ? drop({ lineComment: line, blockComment: config.comments.blockComment }) : undefined;
  const word = config.wordPattern;
  const autoClosing = config.autoClosingPairs ? pairs(config.autoClosingPairs) : config.brackets ? pairs(config.brackets) : undefined;
  return drop({
    comments: comments && Object.keys(comments).length ? comments : undefined,
    brackets: config.brackets,
    autoClosingPairs: autoClosing,
    surroundingPairs: config.surroundingPairs ? pairs(config.surroundingPairs) : autoClosing,
    wordPattern: typeof word === "object" && word ? drop({ pattern: word.pattern, flags: word.flags }) : word,
    folding: config.folding,
    indentationRules: config.indentationRules,
    onEnterRules: config.onEnterRules,
  });
}

const firstBlock = (tokens) => (typeof tokens?.[0] === "string" ? { start: tokens[0], end: tokens[1] } : Array.isArray(tokens) ? tokens[0] : tokens);

export function fromHelix(language) {
  const lines = language.comment_tokens;
  const block = firstBlock(language.block_comment_tokens);
  const comments = drop({ lineComment: lines?.[0], blockComment: block ? [block.start, block.end] : undefined });
  const pairsOf = language.auto_pairs ? Object.entries(language.auto_pairs).map(([open, close]) => ({ open, close })) : undefined;
  return drop({
    comments: Object.keys(comments).length ? comments : undefined,
    autoClosingPairs: pairsOf?.length ? pairsOf : undefined,
    indent: language.indent ? { unit: language.indent.unit, tabSize: language.indent["tab-width"] } : undefined,
  });
}

const BRACKET_CAPTURE = /(\[(?:"(?:[^"\\]|\\.)*"|\s)*\]|"(?:[^"\\]|\\.)*")\s*@punctuation\.bracket\b/g;
const LITERAL = /"((?:[^"\\]|\\.)*)"/g;

export function bracketsOfQuery(text) {
  const tokens = new Set();
  for (const [, group] of text.matchAll(BRACKET_CAPTURE)) for (const [, token] of group.matchAll(LITERAL)) tokens.add(JSON.parse(`"${token}"`));
  return pairsOfTokens(tokens);
}

export const hasCommentNode = (nodeTypes) => nodeTypes.some((node) => /comment/i.test(node.type));

const WRAPPERS = new Set(["TOKEN", "IMMEDIATE_TOKEN", "PREC", "PREC_LEFT", "PREC_RIGHT", "PREC_DYNAMIC", "ALIAS", "FIELD"]);
const TO_LINE_END = /^(?:\.\*|\[\^(?:\\[nr])+\]\*)$/;

const unwrapped = (node) => (WRAPPERS.has(node?.type) && node.content ? unwrapped(node.content) : node);

function commentAlternatives(rules, node, seen) {
  const rule = unwrapped(node);
  if (rule?.type === "CHOICE") return rule.members.flatMap((member) => commentAlternatives(rules, member, seen));
  if (rule?.type === "SYMBOL" && rules[rule.name] && !seen.has(rule.name)) return commentAlternatives(rules, rules[rule.name], new Set([...seen, rule.name]));
  return [rule];
}

export function commentsOfGrammar(grammar) {
  const names = (grammar.extras ?? []).filter((extra) => extra.type === "SYMBOL" && /comment/i.test(extra.name)).map((extra) => extra.name);
  if (!names.length) return {};
  const alternatives = names.flatMap((name) => commentAlternatives(grammar.rules, grammar.rules[name], new Set([name])));
  const lines = [];
  const blocks = [];
  for (const alternative of alternatives) {
    const members = alternative?.type === "SEQ" ? alternative.members.map(unwrapped) : [];
    const [first] = members;
    const last = members.at(-1);
    if (members.length < 2 || first.type !== "STRING") return {};
    if (last.type === "PATTERN" && members.length === 2 && TO_LINE_END.test(last.value)) lines.push(first.value);
    else if (last.type === "STRING") blocks.push([first.value, last.value]);
    else return {};
  }
  if (lines.length > 1 || blocks.length > 1) return {};
  return { ...(lines.length ? { lineComment: lines[0] } : {}), ...(blocks.length ? { blockComment: blocks[0] } : {}) };
}

export const bracketsOfNodeTypes = (nodeTypes) => pairsOfTokens(new Set(nodeTypes.filter((node) => node.named === false).map((node) => node.type)));

function pairsOfTokens(tokens) {
  const found = [];
  for (const open of [...tokens].sort(byText)) {
    const close = [...open].length === 1 ? bidi.openingToClosingBracket(open) : null;
    if (close && tokens.has(close)) found.push([open, close]);
  }
  const pairs = found.map(([open, close]) => ({ open, close }));
  return found.length ? { brackets: found, autoClosingPairs: pairs, surroundingPairs: pairs } : {};
}

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const asPairs = (list) => list.map((item) => (Array.isArray(item) ? { open: item[0], close: item[1] } : item));

const STATING = new Set(["vscode", "helix"]);
const COMMENT_PARTS = ["lineComment", "blockComment"];

function mergeComments(claims) {
  const merged = {};
  const sources = [];
  const conflicts = [];
  for (const part of COMMENT_PARTS) {
    const offered = PRECEDENCE.comments.filter((source) => claims[source]?.comments?.[part] !== undefined).map((source) => ({ source, value: claims[source].comments[part] }));
    if (!offered.length) continue;
    merged[part] = offered[0].value;
    sources.push(offered[0].source);
    for (const other of offered.slice(1)) if (!same(offered[0].value, other.value)) conflicts.push({ field: `comments.${part}`, kept: offered[0].source, dropped: other.source, kept_value: offered[0].value, dropped_value: other.value });
  }
  return { merged, source: [...new Set(sources)].join("+"), conflicts };
}

export function mergeConfiguration(claims) {
  const chosen = {};
  const provenance = {};
  const conflicts = [];
  for (const field of FIELDS) {
    if (field === "comments") {
      const comments = mergeComments(claims);
      if (Object.keys(comments.merged).length) {
        chosen.comments = comments.merged;
        provenance.comments = comments.source;
      }
      conflicts.push(...comments.conflicts);
      if (!Object.keys(comments.merged).length && claims.grammar?.comments) {
        chosen.comments = claims.grammar.comments;
        provenance.comments = "grammar";
      }
      continue;
    }
    const offered = PRECEDENCE[field].filter((source) => claims[source]?.[field] !== undefined).map((source) => ({ source, value: claims[source][field] }));
    if (!offered.length) continue;
    const [winner, ...others] = offered;
    chosen[field] = winner.value;
    provenance[field] = winner.source;
    for (const other of others.filter((entry) => STATING.has(entry.source) && STATING.has(winner.source))) {
      const pairs = field === "brackets" || field.endsWith("Pairs");
      if (!same(pairs ? asPairs(winner.value) : winner.value, pairs ? asPairs(other.value) : other.value)) {
        conflicts.push({ field, kept: winner.source, dropped: other.source, kept_value: winner.value, dropped_value: other.value });
      }
    }
  }
  return { configuration: chosen, provenance, conflicts };
}

export function coverage(rows, fields = FIELDS) {
  return Object.fromEntries(fields.map((field) => [field, rows.filter((row) => row[field] !== undefined).length]));
}

const NAME_JOINS = ["name", "language_id", "injection"];

const preferred = (candidates, language) => candidates.find((candidate) => [language.id, language.language_id].includes(candidate.id)) ?? candidates[0];

export function configurationClaims({ languages, vscode, resolve, highlights, nvimHighlights }) {
  const candidates = new Map();
  const unmatched = [];
  for (const entry of vscode) {
    let ids = [];
    for (const term of [entry.id, ...entry.aliases]) {
      const hit = resolve(term);
      if (hit.ids.length === 1 && NAME_JOINS.includes(hit.how)) {
        ids = hit.ids;
        break;
      }
    }
    if (!ids.length) unmatched.push(entry.id);
    else candidates.set(ids[0], [...(candidates.get(ids[0]) ?? []), entry]);
  }
  const claims = new Map();
  const ignored = [];
  for (const language of languages) {
    const own = candidates.get(language.id) ?? [];
    const chosen = own.length ? preferred(own, language) : undefined;
    ignored.push(...own.filter((entry) => entry !== chosen).map((entry) => `${entry.id} for ${language.id}`));
    const text = highlights(language.id);
    const nvimText = (entry) => nvimHighlights(entry.id) ?? (entry.grammar && entry.grammar !== entry.id ? nvimHighlights(entry.grammar) : undefined);
    claims.set(language.id, { vscode: chosen ? fromVscode(chosen.configuration) : {}, helix: fromHelix(language), highlights: text ? bracketsOfQuery(text) : {}, nvim: nvimText(language) ? bracketsOfQuery(nvimText(language)) : {} });
  }
  return { claims, unmatched: unmatched.sort(byText), ignored: ignored.sort(byText) };
}

export function configurationOf(claims) {
  const merged = new Map();
  for (const [id, claim] of claims) merged.set(id, mergeConfiguration(claim));
  return merged;
}

export const conflictLines = (merged) => [...merged].flatMap(([id, entry]) => entry.conflicts.map((conflict) => `${id} ${conflict.field}: kept ${conflict.kept} ${JSON.stringify(conflict.kept_value)}, dropped ${conflict.dropped} ${JSON.stringify(conflict.dropped_value)}`));

export const isStated = (value) => value !== undefined;

export function missingFields(configurations, ids, required = REQUIRED) {
  return ids.map((id) => ({ id, fields: required.filter((field) => !isStated(configurations.get(id)?.[field])) })).filter((row) => row.fields.length);
}
