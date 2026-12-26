//! Turns what each upstream says about a language's editing behaviour into VS Code language configuration fields, then merges them by one ordered precedence per field and names the source of each.

import bidiFactory from "bidi-js";
import { isRecord, parseJson, record, shape } from "../../lib.ts";
import { byText } from "./common.ts";

const bidi = bidiFactory();

export const FIELDS = ["comments", "brackets", "autoClosingPairs", "surroundingPairs", "indent", "wordPattern", "folding", "indentationRules", "onEnterRules"] as const;
export const REQUIRED = ["comments", "brackets", "autoClosingPairs", "surroundingPairs"];

type Field = (typeof FIELDS)[number];
type Comments = { lineComment?: unknown; blockComment?: unknown; not_applicable?: string };
export type Claim = { [Key in Field]?: Key extends "comments" ? Comments : unknown };
type Claims = Partial<Record<string, Claim>>;
type Conflict = { field: string; kept: string; dropped: string; kept_value: unknown; dropped_value: unknown };

export const PRECEDENCE: Record<Field, string[]> = {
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

const unchecked = {} as const;
const configShape = shape({
  optionalProperties: {
    comments: { optionalProperties: { lineComment: unchecked, blockComment: unchecked }, additionalProperties: true },
    autoClosingPairs: { elements: unchecked },
    brackets: { elements: unchecked },
    surroundingPairs: { elements: unchecked },
    wordPattern: unchecked,
    folding: unchecked,
    indentationRules: unchecked,
    onEnterRules: unchecked,
  },
  additionalProperties: true,
});
const objectPairShape = shape({ optionalProperties: { open: unchecked, close: unchecked, notIn: { elements: unchecked } }, additionalProperties: true });

const pair = (item: unknown) => {
  if (Array.isArray(item)) return { open: item[0] as unknown, close: item[1] as unknown };
  const { open, close, notIn } = objectPairShape(item, "a VS Code bracket pair");
  return { open, close, ...(notIn ? { notIn: [...notIn] } : {}) };
};
const pairs = (list: unknown[]) => list.map(pair);
function drop<Held extends object>(object: Held): Held;
function drop(object: object): object {
  return Object.fromEntries(Object.entries(object).filter(([, value]: [string, unknown]) => value !== undefined));
}

export function fromVscode(configuration: unknown): Claim {
  const config = configShape(configuration, "a VS Code language configuration");
  const stated = config.comments?.lineComment;
  const line = typeof stated === "object" ? record(stated, "a VS Code lineComment").comment : stated;
  const comments = config.comments ? drop({ lineComment: line, blockComment: config.comments.blockComment }) : undefined;
  const word = config.wordPattern;
  const autoClosing = config.autoClosingPairs ? pairs(config.autoClosingPairs) : config.brackets ? pairs(config.brackets) : undefined;
  return drop<Claim>({
    comments: comments && Object.keys(comments).length ? comments : undefined,
    brackets: config.brackets,
    autoClosingPairs: autoClosing,
    surroundingPairs: config.surroundingPairs ? pairs(config.surroundingPairs) : autoClosing,
    wordPattern: isRecord(word) ? drop({ pattern: word.pattern, flags: word.flags }) : word,
    folding: config.folding,
    indentationRules: config.indentationRules,
    onEnterRules: config.onEnterRules,
  });
}

const itemOf = (tokens: unknown, index: number): unknown => (typeof tokens === "string" ? tokens[index] : Array.isArray(tokens) ? (tokens[index] as unknown) : undefined);
const firstBlock = (tokens: unknown) => (typeof itemOf(tokens, 0) === "string" ? { start: itemOf(tokens, 0), end: itemOf(tokens, 1) } : Array.isArray(tokens) ? itemOf(tokens, 0) : tokens);

type Editing = { comment_tokens?: unknown; block_comment_tokens?: unknown; auto_pairs?: unknown; indent?: unknown };

export function fromHelix(language: Editing): Claim {
  const lines = language.comment_tokens;
  const block = firstBlock(language.block_comment_tokens);
  const comments = drop<Comments>({ lineComment: itemOf(lines, 0), blockComment: block ? [isRecord(block) ? block.start : undefined, isRecord(block) ? block.end : undefined] : undefined });
  const pairsOf = language.auto_pairs ? Object.entries(record(language.auto_pairs, "Helix auto_pairs")).map(([open, close]) => ({ open, close })) : undefined;
  const indent = language.indent ? record(language.indent, "a Helix indent") : undefined;
  return drop<Claim>({
    comments: Object.keys(comments).length ? comments : undefined,
    autoClosingPairs: pairsOf?.length ? pairsOf : undefined,
    indent: indent ? { unit: indent.unit, tabSize: indent["tab-width"] } : undefined,
  });
}

const BRACKET_CAPTURE = /(\[(?:"(?:[^"\\]|\\.)*"|\s)*\]|"(?:[^"\\]|\\.)*")\s*@punctuation\.bracket\b/g;
const LITERAL = /"((?:[^"\\]|\\.)*)"/g;

export function bracketsOfQuery(text: string) {
  const tokens = new Set<string>();
  for (const [, group = ""] of text.matchAll(BRACKET_CAPTURE)) for (const [, token] of group.matchAll(LITERAL)) tokens.add(String(parseJson(`"${token}"`)));
  return pairsOfTokens(tokens);
}

export const hasCommentNode = (nodeTypes: { type: string }[]) => nodeTypes.some((node) => /comment/i.test(node.type));

const WRAPPERS = new Set(["TOKEN", "IMMEDIATE_TOKEN", "PREC", "PREC_LEFT", "PREC_RIGHT", "PREC_DYNAMIC", "ALIAS", "FIELD"]);
const TO_LINE_END = /^(?:\.\*|\[\^(?:\\[nr])+\]\*)$/;

type Rule = { type?: string; name?: string; value?: unknown; content?: Rule; members?: Rule[] };
type Grammar = { extras?: Rule[]; rules?: Record<string, Rule> };

const unwrapped = (node: Rule | undefined): Rule | undefined => (WRAPPERS.has(node?.type ?? "") && node?.content ? unwrapped(node.content) : node);
const ruleOf = (rules: Record<string, Rule>, name: string) => (Object.hasOwn(rules, name) ? rules[name] : undefined);

function commentAlternatives(rules: Record<string, Rule>, node: Rule | undefined, seen: Set<string>): (Rule | undefined)[] {
  const rule = unwrapped(node);
  if (rule?.type === "CHOICE") return rule.members!.flatMap((member) => commentAlternatives(rules, member, seen));
  const named = rule?.type === "SYMBOL" ? ruleOf(rules, rule.name!) : undefined;
  if (named && !seen.has(rule!.name!)) return commentAlternatives(rules, named, new Set([...seen, rule!.name!]));
  return [rule];
}

export function commentsOfGrammar(grammar: Grammar) {
  const names = (grammar.extras ?? []).filter((extra) => extra.type === "SYMBOL" && /comment/i.test(extra.name!)).map((extra) => extra.name!);
  if (!names.length) return {};
  const rules = grammar.rules!;
  const alternatives = names.flatMap((name) => commentAlternatives(rules, rules[name], new Set([name])));
  const lines: unknown[] = [];
  const blocks: unknown[][] = [];
  for (const alternative of alternatives) {
    const members = alternative?.type === "SEQ" ? alternative.members!.map(unwrapped) : [];
    const [first] = members;
    const last = members.at(-1);
    if (members.length < 2 || first!.type !== "STRING") return {};
    if (last!.type === "PATTERN" && members.length === 2 && TO_LINE_END.test(String(last!.value))) lines.push(first!.value);
    else if (last!.type === "STRING") blocks.push([first!.value, last!.value]);
    else return {};
  }
  if (lines.length > 1 || blocks.length > 1) return {};
  return { ...(lines.length ? { lineComment: lines[0] } : {}), ...(blocks.length ? { blockComment: blocks[0] } : {}) };
}

export const bracketsOfNodeTypes = (nodeTypes: { type: string; named: boolean }[]) => pairsOfTokens(new Set(nodeTypes.filter((node) => node.named === false).map((node) => node.type)));

function pairsOfTokens(tokens: Set<string>): Claim {
  const found: [string, string][] = [];
  for (const open of [...tokens].sort(byText)) {
    const close = [...open].length === 1 ? bidi.openingToClosingBracket(open) : null;
    if (close && tokens.has(close)) found.push([open, close]);
  }
  const pairs = found.map(([open, close]) => ({ open, close }));
  return found.length ? { brackets: found, autoClosingPairs: pairs, surroundingPairs: pairs } : {};
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const asPairs = (list: unknown) => {
  if (!Array.isArray(list)) throw new TypeError("a bracket claim is not a list");
  return list.map((item: unknown) => (Array.isArray(item) ? { open: item[0] as unknown, close: item[1] as unknown } : item));
};

const STATING = new Set(["vscode", "helix"]);
const COMMENT_PARTS = ["lineComment", "blockComment"] as const;

function mergeComments(claims: Claims) {
  const merged: Comments = {};
  const sources: string[] = [];
  const conflicts: Conflict[] = [];
  for (const part of COMMENT_PARTS) {
    const offered = PRECEDENCE.comments.filter((source) => claims[source]?.comments?.[part] !== undefined).map((source) => ({ source, value: claims[source]!.comments![part] }));
    if (!offered.length) continue;
    const kept = offered[0]!;
    merged[part] = kept.value;
    sources.push(kept.source);
    for (const other of offered.slice(1)) if (!same(kept.value, other.value)) conflicts.push({ field: `comments.${part}`, kept: kept.source, dropped: other.source, kept_value: kept.value, dropped_value: other.value });
  }
  return { merged, source: [...new Set(sources)].join("+"), conflicts };
}

export function mergeConfiguration(claims: Claims) {
  const chosen: Claim = {};
  const provenance: Partial<Record<Field, string>> = {};
  const conflicts: Conflict[] = [];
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
    const offered = PRECEDENCE[field].filter((source) => claims[source]?.[field] !== undefined).map((source): { source: string; value: unknown } => ({ source, value: claims[source]![field] }));
    if (!offered.length) continue;
    const [first, ...others] = offered;
    const winner = first!;
    Object.assign(chosen, { [field]: winner.value });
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

export function coverage(rows: object[], fields: readonly string[] = FIELDS) {
  return Object.fromEntries(fields.map((field): [string, number] => [field, rows.filter((row) => Reflect.get(row, field) !== undefined).length]));
}

const NAME_JOINS = ["name", "language_id", "injection"];

type Language = Editing & { id: string; language_id: string; grammar?: string | undefined };
type Vscode = { id: string; aliases: string[]; configuration: unknown };
type Text = (id: string) => string | undefined;
type Options = { languages: Language[]; vscode: Vscode[]; resolve: (term: string) => { ids: string[]; how: string }; highlights: Text; nvimHighlights: Text };

const preferred = (candidates: Vscode[], language: Language) => candidates.find((candidate) => [language.id, language.language_id].includes(candidate.id)) ?? candidates[0];

export function configurationClaims({ languages, vscode, resolve, highlights, nvimHighlights }: Options) {
  const candidates = new Map<string, Vscode[]>();
  const unmatched: string[] = [];
  for (const entry of vscode) {
    let ids: string[] = [];
    for (const term of [entry.id, ...entry.aliases]) {
      const hit = resolve(term);
      if (hit.ids.length === 1 && NAME_JOINS.includes(hit.how)) {
        ids = hit.ids;
        break;
      }
    }
    if (!ids.length) unmatched.push(entry.id);
    else candidates.set(ids[0]!, [...(candidates.get(ids[0]!) ?? []), entry]);
  }
  const claims = new Map<string, Claims>();
  const ignored: string[] = [];
  for (const language of languages) {
    const own = candidates.get(language.id) ?? [];
    const chosen = own.length ? preferred(own, language) : undefined;
    ignored.push(...own.filter((entry) => entry !== chosen).map((entry) => `${entry.id} for ${language.id}`));
    const text = highlights(language.id);
    const nvimText = (entry: Language) => nvimHighlights(entry.id) ?? (entry.grammar && entry.grammar !== entry.id ? nvimHighlights(entry.grammar) : undefined);
    claims.set(language.id, { vscode: chosen ? fromVscode(chosen.configuration) : {}, helix: fromHelix(language), highlights: text ? bracketsOfQuery(text) : {}, nvim: nvimText(language) ? bracketsOfQuery(nvimText(language)!) : {} });
  }
  return { claims, unmatched: unmatched.sort(byText), ignored: ignored.sort(byText) };
}

export function configurationOf(claims: Map<string, Claims>) {
  const merged = new Map<string, ReturnType<typeof mergeConfiguration>>();
  for (const [id, claim] of claims) merged.set(id, mergeConfiguration(claim));
  return merged;
}

export const conflictLines = (merged: Map<string, { conflicts: Conflict[] }>) => [...merged].flatMap(([id, entry]) => entry.conflicts.map((conflict) => `${id} ${conflict.field}: kept ${conflict.kept} ${JSON.stringify(conflict.kept_value)}, dropped ${conflict.dropped} ${JSON.stringify(conflict.dropped_value)}`));

export const isStated = (value: unknown) => value !== undefined;

export function missingFields(configurations: Map<string, object>, ids: string[], required: readonly string[] = REQUIRED) {
  return ids.map((id) => ({ id, fields: required.filter((field) => !isStated(Reflect.get(configurations.get(id) ?? {}, field) as unknown)) })).filter((row) => row.fields.length);
}
