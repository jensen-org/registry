// Reads the MPL-2.0 resource docs of hashicorp/terraform-provider-aws into the pinned input snapshot of generate-aws.ts.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib.ts";

export const SNAPSHOT_FILE = "architecture/aws-snapshot.json";
const REFERENCE_LIKE = /(_id|_ids|_arn|_arns|_name|_names|_identifier|_identifiers|_url)$|^(subnets?|security_groups?|vpc|cluster|bucket|role|queue|topic|function|table|domain|key|stream|repository)$/;
const MAX_DESCRIPTION = 200;

const plain = (text: string) =>
  text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const firstSentence = (text: string) => {
  const match = plain(text).match(/^(.+?[.!?])(\s|$)/);
  return (match ? match[1]! : plain(text)).slice(0, MAX_DESCRIPTION);
};

function frontmatterOf(text: string) {
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) throw new Error("docs file without frontmatter");
  const subcategory = match[1]!.match(/^subcategory:\s*"?(.*?)"?\s*$/m)?.[1] ?? "";
  const description = match[1]!.match(/^description:\s*\|?-?\s*\n?\s*(.+)$/m)?.[1] ?? "";
  return { subcategory, description, body: text.slice(match[0].length) };
}

function introOf(body: string, fallback: string) {
  const after = body.split(/^# Resource:.*$/m)[1] ?? "";
  for (const paragraph of after.split(/\n\s*\n/)) {
    const text = paragraph.trim();
    if (!text || /^(~>|->|!>|```|#|\{|\*|\||<)/.test(text)) continue;
    return firstSentence(text);
  }
  return firstSentence(fallback);
}

export function argumentsOf(body: string) {
  const section = body.match(/^## Arguments? Reference\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1] ?? "";
  const names = new Set<string>();
  let prefix = "";
  for (const line of section.split("\n")) {
    const heading = line.match(/^###\s+`?([a-z0-9_]+)`?\s+(?:Configuration )?Block/i);
    if (heading) prefix = heading[1]!;
    else if (/^###\s/.test(line)) prefix = "\u0000";
    const bullet = line.match(/^\* `([a-z][a-z0-9_]*)`/);
    if (!bullet) continue;
    const name = bullet[1]!;
    if (prefix === "") names.add(name);
    else if (prefix !== "\u0000" && REFERENCE_LIKE.test(name)) names.add(`${prefix}.${name}`);
  }
  return [...names].sort();
}

export function providerTypes(repo: string) {
  const types = new Set<string>();
  for (const service of readdirSync(join(repo, "internal/service"))) {
    const file = join(repo, "internal/service", service, "service_package_gen.go");
    if (!existsSync(file)) continue;
    for (const part of readFileSync(file, "utf8").split(/^func \(p \*servicePackage\) /m).slice(1)) {
      if (!/^(FrameworkResources|SDKResources)\b/.test(part)) continue;
      for (const match of part.matchAll(/TypeName:\s*"(aws_[a-z0-9_]+)"/g)) types.add(match[1]!);
    }
  }
  return [...types].sort();
}

export function snapshotOf(repo: string, version: string, commit: string) {
  const docs = join(repo, "website/docs/r");
  const page = (name: string) => join(docs, `${name}.html.markdown`);
  const types = providerTypes(repo).map((type) => {
    const file = existsSync(page(type.slice(4))) ? page(type.slice(4)) : page(type.slice(4).replace(/^alb/, "lb"));
    if (!existsSync(file)) throw new Error(`${type} has no docs page`);
    const { subcategory, description, body } = frontmatterOf(readFileSync(file, "utf8"));
    return { t: type, c: subcategory, d: introOf(body, description), a: argumentsOf(body) };
  });
  return { provider: "aws", provider_version: version, source: "hashicorp/terraform-provider-aws internal/service/*/service_package_gen.go and website/docs/r", source_commit: commit, source_licence: "MPL-2.0", types };
}

export const snapshotText = (snapshot: { types: object[] }) => {
  const { types, ...head } = snapshot;
  return `${JSON.stringify(head).slice(0, -1)},"types":[\n${types.map((type) => JSON.stringify(type)).join(",\n")}\n]}\n`;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const [repo, version, commit] = process.argv.slice(2);
  if (!repo || !version || !commit) throw new Error("usage: extract-aws.ts <terraform-provider-aws checkout> <provider version> <source commit>");
  const snapshot = snapshotOf(repo, version, commit);
  writeFileSync(join(ROOT, SNAPSHOT_FILE), snapshotText(snapshot));
  console.log(`${snapshot.types.length} resource types from aws ${version}`);
}
