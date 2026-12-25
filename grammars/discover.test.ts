import assert from "node:assert/strict";
import test from "node:test";
import { assetFor, catalogOf, parsePack, parseParsers, repoPath, repositoriesOf } from "./discover.ts";

const LUA = `---@type nvim-ts.parsers
return {
  ada = {
    install_info = {
      revision = 'a45fd9c65a791cbe7d146e85a53fbe43a6d52a61',
      url = 'https://github.com/briot/tree-sitter-ada',
    },
    tier = 2,
  },
  apex = {
    install_info = {
      location = 'apex',
      revision = 'da568eee10ce4724a40f368b2b7e795dacb4f1ba',
      url = 'https://github.com/aheber/tree-sitter-sfapex',
    },
  },
  c_sharp = {
    install_info = {
      revision = 'abc',
      url = 'https://github.com/tree-sitter/tree-sitter-c-sharp.git',
    },
  },
}
`;

test("every parser with a repository is read, with its subfolder when it has one", () => {
  const parsers = parseParsers(LUA);
  assert.deepEqual([...parsers.keys()], ["ada", "apex", "c_sharp"]);
  assert.equal(parsers.get("apex")!.location, "apex");
  assert.equal(parsers.get("ada")!.url, "https://github.com/briot/tree-sitter-ada");
});

test("both upstream lists make one catalog keyed by repository and subfolder, nvim-treesitter naming the id and the revision", () => {
  const helix = [
    { name: "c-sharp", git: "https://github.com/tree-sitter/tree-sitter-c-sharp", rev: "d".repeat(40) },
    { name: "lpf", git: "https://gitlab.com/TheZoq2/tree-sitter-lpf", rev: "e".repeat(40) },
  ];
  const { catalog } = catalogOf({ nvim: parseParsers(LUA), helix });
  assert.deepEqual([...catalog.keys()].sort(), ["ada", "apex", "c_sharp", "lpf"]);
  assert.equal(catalog.get("c_sharp")!.revision, "abc");
  assert.deepEqual(catalog.get("c_sharp")!.origins, ["nvim-treesitter", "helix"]);
  assert.equal(catalog.get("apex")!.location, "apex");
});

test("two repositories claiming one grammar id leave Helix out and say so", () => {
  const helix = [{ name: "ada", git: "https://github.com/other/tree-sitter-ada", rev: "d".repeat(40) }];
  const { catalog, conflicts } = catalogOf({ nvim: parseParsers(LUA), helix });
  assert.equal(catalog.get("ada")!.url, "https://github.com/briot/tree-sitter-ada");
  assert.match(conflicts.join("\n"), /ada: helix names https:\/\/github.com\/other\/tree-sitter-ada/);
});

test("a fork is looked up with its parent after it and a plain repository alone", async () => {
  const io = { lineage: async (repo: string) => (repo.startsWith("tree-sitter-grammars/") ? [repo, repo.replace("tree-sitter-grammars", "tree-sitter")] : [repo]) };
  assert.deepEqual(await repositoriesOf("https://github.com/tree-sitter-grammars/tree-sitter-haskell", io), ["tree-sitter-grammars/tree-sitter-haskell", "tree-sitter/tree-sitter-haskell"]);
  assert.deepEqual(await repositoriesOf("https://github.com/briot/tree-sitter-ada", io), ["briot/tree-sitter-ada"]);
  assert.deepEqual(await repositoriesOf("https://codeberg.org/o/tree-sitter-x", io), []);
});

test("a wasm asset is tree-sitter-<id>.wasm, and only when tree-sitter.json lists that grammar", () => {
  const config = { grammars: [{ name: "c-sharp" }] };
  const assets = [{ name: "tree-sitter-c_sharp.wasm" }, { name: "other.wasm" }];
  assert.equal(assetFor("c_sharp", config, assets).asset!.name, "tree-sitter-c_sharp.wasm");
  assert.equal(assetFor("c-sharp", config, assets).asset!.name, "tree-sitter-c_sharp.wasm");
  assert.match(assetFor("go", config, assets).problem!, /lists no grammar named go/);
  assert.match(assetFor("c_sharp", config, [{ name: "other.wasm" }]).problem!, /no asset named tree-sitter-c_sharp.wasm/);
});

test("a parser with a url and no revision is a changed upstream shape", () => {
  assert.throws(() => parseParsers("\n  ada = {\n    install_info = {\n      url = 'https://github.com/o/r',\n    },\n  },\n"), /ada has a url and no revision/);
});

test("releases are read on github.com only and a lookalike host is no forge at all", () => {
  assert.equal(repoPath("https://github.com/tree-sitter/tree-sitter-c-sharp.git"), "tree-sitter/tree-sitter-c-sharp");
  assert.throws(() => repoPath("https://gitlab.com/owner/tree-sitter-x"), /not a github.com repository/);
  assert.throws(() => repoPath("https://github.com.evil.test/owner/tree-sitter-x"), /the only forges/);
});

test("language pack definitions give a repository, its commit and subfolder, and a local one points into the pack itself", () => {
  const pack = { repo: "o/pack", sha: "d".repeat(40) };
  const text = JSON.stringify({ abl: { repo: "https://github.com/u/tree-sitter-abl", rev: "e".repeat(40), directory: "sub", generate: true }, graphql: { local: "grammars/graphql" } });
  assert.deepEqual(parsePack(text, pack), [
    { id: "abl", url: "https://github.com/u/tree-sitter-abl", revision: "e".repeat(40), location: "sub", generate: true },
    { id: "graphql", url: "https://github.com/o/pack", revision: pack.sha, location: "grammars/graphql", generate: false },
  ]);
  assert.throws(() => parsePack(JSON.stringify({ broken: {} }), pack), /broken names neither/);
});
