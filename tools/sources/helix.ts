import { parse } from "smol-toml";
import { record, shape } from "../../lib.ts";
import { byText, compact } from "./common.ts";
import { rawText } from "./fetch.ts";

export const HELIX_FILE = "languages.toml";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const helixShape = shape({
  properties: {
    language: {
      elements: {
        properties: { name: text },
        optionalProperties: {
          "language-id": text,
          "file-types": { elements: {} },
          shebangs: { elements: text },
          roots: { elements: text },
          "injection-regex": text,
          "comment-tokens": {},
          "comment-token": {},
          "block-comment-tokens": {},
          indent: {},
          "auto-pairs": {},
          grammar: text,
          formatter: { optionalProperties: { command: text }, ...open },
          "language-servers": { elements: {} },
        },
        ...open,
      },
    },
    "language-server": { values: { optionalProperties: { command: text, args: { elements: text }, config: {}, environment: {}, timeout: {} }, ...open } },
    grammar: { elements: { properties: { name: text, source: { optionalProperties: { git: text, rev: text, subpath: text }, ...open } }, ...open } },
  },
  ...open,
});

const serverName = (item: unknown) => {
  if (typeof item === "string") return { id: item };
  const fields = record(item, `${HELIX_FILE} language server`);
  return compact({ id: typeof fields.name === "string" ? fields.name : undefined, only_features: fields["only-features"], except_features: fields["except-features"] });
};
const names = (list: unknown[] = []) => list.map(serverName);

export function readHelix(source: string) {
  const document = helixShape(parse(source), HELIX_FILE);
  const languages = document.language.map((language) => {
    const fileTypes = language["file-types"] ?? [];
    return compact({
      id: language.name,
      language_id: language["language-id"] ?? language.name,
      file_types: fileTypes.filter((entry) => typeof entry === "string").sort(byText),
      globs: fileTypes.filter((entry) => typeof entry === "object").map((entry) => String(record(entry, `${HELIX_FILE} file type`).glob)).sort(byText),
      shebangs: [...(language.shebangs ?? [])].sort(byText),
      roots: language.roots,
      injection_regex: language["injection-regex"],
      comment_tokens: language["comment-tokens"] ?? (language["comment-token"] ? [language["comment-token"]].flat() : undefined),
      block_comment_tokens: language["block-comment-tokens"],
      indent: language.indent,
      auto_pairs: typeof language["auto-pairs"] === "object" ? language["auto-pairs"] : undefined,
      grammar: language.grammar ?? language.name,
      formatter: language.formatter?.command,
      servers: names(language["language-servers"]),
    });
  });
  const servers = Object.entries(document["language-server"]).map(([id, server]) =>
    compact({ id, command: server.command, args: server.args, settings: server.config, environment: server.environment, timeout: server.timeout }),
  );
  const grammars = document.grammar.map((grammar) => compact({ name: grammar.name, git: grammar.source.git!, rev: grammar.source.rev!, subpath: grammar.source.subpath }));
  return { languages, servers: servers.sort((a, b) => byText(a.id, b.id)), grammars };
}

export const readHelixSource = async ({ repo, sha }: { repo: string; sha: string }) => readHelix(await rawText(repo, sha, HELIX_FILE));
