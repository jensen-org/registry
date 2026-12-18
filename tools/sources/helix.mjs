import { parse } from "smol-toml";
import { byText, compact } from "./common.mjs";
import { rawText } from "./fetch.mjs";

export const HELIX_FILE = "languages.toml";

const names = (list = []) => list.map((item) => (typeof item === "string" ? { id: item } : compact({ id: item.name, only_features: item["only-features"], except_features: item["except-features"] })));

export function readHelix(text) {
  const document = parse(text);
  const languages = document.language.map((language) => {
    const fileTypes = language["file-types"] ?? [];
    return compact({
      id: language.name,
      language_id: language["language-id"] ?? language.name,
      file_types: fileTypes.filter((entry) => typeof entry === "string").sort(byText),
      globs: fileTypes.filter((entry) => typeof entry === "object").map((entry) => entry.glob).sort(byText),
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
  const grammars = document.grammar.map((grammar) => compact({ name: grammar.name, git: grammar.source.git, rev: grammar.source.rev, subpath: grammar.source.subpath }));
  return { languages, servers: servers.sort((a, b) => byText(a.id, b.id)), grammars };
}

export const readHelixSource = async ({ repo, sha }) => readHelix(await rawText(repo, sha, HELIX_FILE));
