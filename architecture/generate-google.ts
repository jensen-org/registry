import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Document, isScalar, visit } from "yaml";
import { parseJson } from "../lib.ts";
import { googleInputShape } from "./shapes.ts";
import type { GoogleInput, Row } from "../interfaces/architecture.ts";
import {
  ACRONYMS, COMPACT_PATTERNS, COMPACT_TYPES, CONTAINERS, COMPUTE_ROLE_RULES, CURATED, FACT_LIMIT, IAM_SUFFIX, PRODUCTS,
  ROLE_BY_FIRST_TOKEN, ROLE_RULES, SERVICE_OVERRIDES,
} from "./google.rules.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
export const INPUT_PATH = join(HERE, "google.input.json");
export const OUTPUT_PATH = join(HERE, "google.yaml");
const SERVICE_MAX = 40;
const PURPOSE_MAX = 140;
const LEVEL_MAX = 4;
const TRAILING_WORDS = new Set(["a", "an", "the", "of", "and", "or", "to", "in", "for", "with", "that", "which", "by", "on", "as", "is", "are", "without", "from", "into", "at", "between", "when", "where", "if", "but", "not", "can", "be", "has", "have", "will", "such", "both"]);
const IAM_KINDS: Record<string, string> = { member: "IAM member", binding: "IAM binding", policy: "IAM policy", audit_config: "IAM audit config" };
const IAM_PURPOSES: Record<string, (base: string) => string> = {
  member: (base: string) => `Grants one identity one role on ${base}`,
  binding: (base) => `Grants one role to a list of identities on ${base}`,
  policy: (base) => `Sets the whole IAM policy of ${base}, replacing every binding`,
  audit_config: (base) => `Sets which data access audit logs are written for ${base}`,
};

export const loadInput = () => googleInputShape(parseJson(readFileSync(INPUT_PATH, "utf8")), INPUT_PATH);

type Types = GoogleInput["types"];
type Entry = Types[string];

const tokensOf = (type: string) => type.replace(/^google_/, "").split("_");
const word = (token: string) => ACRONYMS[token] ?? token;
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function humanName(type: string) {
  const tokens = tokensOf(type);
  const split = [3, 2, 1].find((size) => (size < tokens.length || (size === tokens.length && size > 1)) && PRODUCTS[tokens.slice(0, size).join("_")]) ?? 0;
  const rest = tokens.slice(split).map(word).join(" ");
  const product = split ? PRODUCTS[tokens.slice(0, split).join("_")] : "";
  return { product, rest, full: [product, rest].filter(Boolean).join(" ") || sentence(tokens.map(word).join(" ")) };
}

function fit(name: string, type: string) {
  if (name.length <= SERVICE_MAX) return name;
  const { rest } = humanName(type);
  const words = (rest || name).split(" ");
  while (words.length > 1 && words.join(" ").length > SERVICE_MAX) words.shift();
  const short = sentence(words.join(" "));
  if (short.length > SERVICE_MAX) throw new Error(`${type}: service name ${short} is longer than ${SERVICE_MAX}`);
  return short;
}

function serviceOf(type: string): string {
  if (SERVICE_OVERRIDES[type]) return SERVICE_OVERRIDES[type];
  const iam = type.match(IAM_SUFFIX);
  if (iam) {
    const base = type.replace(IAM_SUFFIX, "");
    const baseName = SERVICE_OVERRIDES[base] ?? humanName(base).full;
    const suffix = IAM_KINDS[iam[1]!];
    const joined = `${baseName} ${suffix}`;
    return joined.length <= SERVICE_MAX ? joined : fit(sentence(`${humanName(base).rest} ${suffix}`), type);
  }
  return fit(humanName(type).full, type);
}

function trimPurpose(raw: string) {
  let text = raw
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_]{1,2}(?=\S)/g, "")
    .replace(/\s[-–—]\s/g, ", ")
    .replace(/[–—]/g, ",")
    .trim();
  text = text.split(/(?<=[a-z0-9)])\.(?:\s|$)/)[0]!.replace(/[.:;,]+$/, "").trim();
  if (text.length > PURPOSE_MAX) text = text.replace(/\s*\([^()]*\)/g, "");
  if (text.length <= PURPOSE_MAX) return text;
  const comma = text.lastIndexOf(",", PURPOSE_MAX);
  let cut = comma > 40 ? text.slice(0, comma) : text.slice(0, text.lastIndexOf(" ", PURPOSE_MAX));
  const words = cut.split(" ");
  while (words.length > 1 && TRAILING_WORDS.has(words.at(-1)!.toLowerCase())) words.pop();
  cut = words.join(" ").replace(/[.:;,]+$/, "");
  return cut;
}

function purposeOf(type: string, entry: Entry, service: string) {
  if (CURATED[type]?.purpose) return CURATED[type].purpose;
  const iam = type.match(IAM_SUFFIX);
  if (iam) {
    const base = type.replace(IAM_SUFFIX, "");
    const baseName = SERVICE_OVERRIDES[base] ?? humanName(base).full;
    const purpose = IAM_PURPOSES[iam[1]!]!;
    const text = purpose(`one ${baseName}`);
    return text.length <= PURPOSE_MAX ? text : purpose("one resource");
  }
  if (entry.desc) {
    const text = trimPurpose(entry.desc);
    if (text.length >= 8) return text;
  }
  return `Manages one ${service} in Google Cloud`;
}

function roleOf(type: string): string {
  if (CURATED[type]?.role) return CURATED[type].role;
  for (const [pattern, role] of ROLE_RULES) if (pattern.test(type)) return role;
  if (type.startsWith("google_compute_")) for (const [pattern, role] of COMPUTE_ROLE_RULES) if (pattern.test(type)) return role;
  if (type.startsWith("google_compute_")) return "compute";
  const first = tokensOf(type)[0]!;
  for (const [role, tokens] of Object.entries(ROLE_BY_FIRST_TOKEN)) if (tokens.includes(first)) return role;
  return "platform";
}

const isCompact = (type: string) => CURATED[type]?.compact ?? (COMPACT_TYPES.has(type) || COMPACT_PATTERNS.some((pattern) => pattern.test(type)));

function iamCandidates(base: string) {
  const tokens = tokensOf(base);
  const names: string[] = [];
  for (let size = 1; size <= Math.min(3, tokens.length); size += 1) {
    const tail = tokens.slice(-size).join("_");
    names.push(tail, `${tail}_id`, `${tail}_name`);
  }
  return [...names, "name"];
}

function parentsOf(types: Types) {
  const known = new Set(Object.keys(types));
  const containers = CONTAINERS.filter((container) => {
    if (!known.has(container.type)) throw new Error(`rules name ${container.type}, which the provider snapshot does not have`);
    return !isCompact(container.type);
  });
  const found = new Map<string, Map<string, string[]>>();
  const add = (type: string, parent: string, path: string) => {
    const entry = found.get(type) ?? new Map<string, string[]>();
    entry.set(parent, [...(entry.get(parent) ?? []), path]);
    found.set(type, entry);
  };
  for (const [type, entry] of Object.entries(types)) {
    const iam = type.match(IAM_SUFFIX);
    if (iam) {
      const base = type.replace(IAM_SUFFIX, "");
      if (!known.has(base) || isCompact(base)) continue;
      const attrs = new Set(entry.attrs ?? []);
      const named = iamCandidates(base).filter((name) => attrs.has(name));
      const paths = named.length ? named.slice(0, 2) : [...attrs].filter((name) => name !== "project").slice(0, 3);
      for (const path of paths) add(type, base, path);
      continue;
    }
    const hits: { parent: string; path: string }[] = [];
    for (const container of containers) {
      if (container.type === type || !new RegExp(container.scope).test(type)) continue;
      for (const path of entry.refs ?? []) {
        if (container.aliases.includes(path.split(".").pop()!) && path.split(".").length <= 2) hits.push({ parent: container.type, path });
      }
    }
    const direct = hits.filter((hit) => !hit.path.includes("."));
    for (const hit of direct.length ? direct : hits) add(type, hit.parent, hit.path);
  }
  return found;
}

function levelsOf(found: Map<string, Map<string, string[]>>) {
  const levels = new Map<string, number>();
  const walking = new Set<string>();
  const level = (type: string): number => {
    if (levels.has(type)) return levels.get(type)!;
    if (walking.has(type)) throw new Error(`${type} nests in itself through ${[...walking].join(", ")}`);
    walking.add(type);
    const parents = [...(found.get(type)?.keys() ?? [])];
    const value = parents.length ? 1 + Math.max(...parents.map(level)) : 1;
    walking.delete(type);
    levels.set(type, value);
    return value;
  };
  for (const type of found.keys()) level(type);
  return levels;
}

function showOf(type: string, entry: Entry) {
  if (CURATED[type]?.show) return CURATED[type].show;
  if (IAM_SUFFIX.test(type)) {
    const facts = entry.facts ?? [];
    return ["role", facts.includes("member") ? "member" : "members", "audit_log_config"].filter((name) => facts.includes(name)).slice(0, 2);
  }
  return (entry.facts ?? []).slice(0, FACT_LIMIT);
}

export function generate(input: GoogleInput) {
  const types = input.types;
  const found = parentsOf(types);
  const withChildren = new Set([...found.values()].flatMap((parents) => [...parents.keys()]));
  const levels = levelsOf(found);
  const levelOf = (type: string) => Math.min(levels.get(type) ?? 1, LEVEL_MAX);
  const out: Row[] = [];
  for (const type of Object.keys(types).sort()) {
    const entry = types[type]!;
    const service = serviceOf(type);
    const row: Row = { type, service, purpose: purposeOf(type, entry, service), role: roleOf(type) };
    if (withChildren.has(type)) row.group_level = levelOf(type);
    const parents = found.get(type);
    if (parents) {
      const ordered = [...parents.keys()].sort((a, b) => levelOf(b) - levelOf(a) || a.localeCompare(b));
      row.group_parent = ordered;
      row.parent_ref = [...new Set(ordered.flatMap((parent) => parents.get(parent)!))];
    }
    const show = showOf(type, entry);
    if (show.length) row.show = show;
    if (isCompact(type)) row.compact = true;
    out.push(row);
  }
  return out;
}

export function yamlOf(rows: Row[], version: string) {
  const document = new Document({ schema_version: 1, provider: "google", types: rows });
  visit(document, { Seq(_, node) { if (node.items.every(isScalar)) node.flow = true; } });
  document.commentBefore = ` Generated by architecture/generate-google.ts from architecture/google.input.json (hashicorp/terraform-provider-google ${version}, MPL-2.0). Edit the rules or the snapshot, then regenerate.`;
  return document.toString({ lineWidth: 0, flowCollectionPadding: false });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const input = loadInput();
  writeFileSync(OUTPUT_PATH, yamlOf(generate(input), input.provider_version));
}
