import assert from "node:assert/strict";
import test from "node:test";
import { bracketsOfQuery, commentsOfGrammar, fromHelix, fromVscode, mergeConfiguration } from "./langconfig.ts";

test("a VS Code file with brackets only closes and surrounds them, as VS Code does", () => {
  const claim = fromVscode({ comments: { lineComment: "//", blockComment: ["/*", "*/"] }, brackets: [["{", "}"], ["(", ")"]] });
  assert.deepEqual(claim.autoClosingPairs, [{ open: "{", close: "}" }, { open: "(", close: ")" }]);
  assert.deepEqual(claim.surroundingPairs, claim.autoClosingPairs);
  assert.deepEqual(claim.comments, { lineComment: "//", blockComment: ["/*", "*/"] });
});

test("Helix gives the first comment token, the first block pair and the indent unit", () => {
  const claim = fromHelix({ comment_tokens: ["//", "///"], block_comment_tokens: [{ start: "/*", end: "*/" }], indent: { "tab-width": 4, unit: "    " } });
  assert.deepEqual(claim, { comments: { lineComment: "//", blockComment: ["/*", "*/"] }, indent: { unit: "    ", tabSize: 4 } });
});

test("Helix writes a block comment as a table, a list of tables or a pair of strings", () => {
  assert.deepEqual(fromHelix({ block_comment_tokens: ["#-", "-#"] }).comments!.blockComment, ["#-", "-#"]);
  assert.deepEqual(fromHelix({ block_comment_tokens: { start: "{{#", end: "#}}" } }).comments!.blockComment, ["{{#", "#}}"]);
});

test("brackets come from the tokens a highlights query captures, and an angle bracket is not paired", () => {
  const query = `["(" ")" "[" "]" "<" ">"] @punctuation.bracket\n"{" @punctuation.bracket\n"}" @punctuation.bracket\n"," @punctuation.delimiter`;
  assert.deepEqual(bracketsOfQuery(query).brackets, [["(", ")"], ["[", "]"], ["{", "}"]]);
  assert.deepEqual(bracketsOfQuery(`"," @punctuation.delimiter`), {});
});

test("the higher source wins, its name is recorded, and a disagreement is reported", () => {
  const merged = mergeConfiguration({ vscode: { comments: { lineComment: "#" } }, helix: { comments: { lineComment: ";" }, indent: { unit: "  ", tabSize: 2 } } });
  assert.deepEqual(merged.configuration, { comments: { lineComment: "#" }, indent: { unit: "  ", tabSize: 2 } });
  assert.deepEqual(merged.provenance, { comments: "vscode", indent: "helix" });
  assert.equal(merged.conflicts.length, 1);
  assert.equal(merged.conflicts[0]!.field, "comments.lineComment");
  assert.deepEqual(mergeConfiguration({ helix: {} }).configuration, {});
});

test("a line comment from one source and a block comment from another are joined, and a derived source never conflicts", () => {
  const merged = mergeConfiguration({ vscode: { comments: { lineComment: "//" } }, helix: { comments: { lineComment: "//", blockComment: ["/*", "*/"] } }, highlights: { brackets: [["(", ")"]] } });
  assert.deepEqual(merged.configuration.comments, { lineComment: "//", blockComment: ["/*", "*/"] });
  assert.equal(merged.provenance.comments, "vscode+helix");
  assert.equal(merged.conflicts.length, 0);
});

const str = (value: string) => ({ type: "STRING", value });
const grammar = (comment: NonNullable<NonNullable<Parameters<typeof commentsOfGrammar>[0]["rules"]>[string]>) => ({ extras: [{ type: "SYMBOL", name: "comment" }], rules: { comment } });

test("a grammar comment rule gives its line and block tokens only when every alternative is classified", () => {
  const line = { type: "TOKEN", content: { type: "SEQ", members: [str("//"), { type: "PATTERN", value: ".*" }] } };
  const block = { type: "SEQ", members: [str("/*"), { type: "PATTERN", value: "[^*]*" }, str("*/")] };
  assert.deepEqual(commentsOfGrammar(grammar({ type: "CHOICE", members: [line, block] })), { lineComment: "//", blockComment: ["/*", "*/"] });
  const second = { type: "SEQ", members: [str("#"), { type: "PATTERN", value: ".*" }] };
  assert.deepEqual(commentsOfGrammar(grammar({ type: "CHOICE", members: [line, second] })), {});
  assert.deepEqual(commentsOfGrammar(grammar({ type: "PATTERN", value: "#.*" })), {});
});

test("a comment extra that no rule declares, such as an external scanner token, derives nothing", () => {
  assert.deepEqual(commentsOfGrammar({ extras: [{ type: "SYMBOL", name: "comment" }], rules: {} }), {});
});
