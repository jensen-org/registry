import assert from "node:assert/strict";
import test from "node:test";
import { assetFor, canonicalParser, crateNameOf, parseParsers, repoPath, resolveCrates, wantedParsers } from "./discover.mjs";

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
  assert.equal(parsers.get("apex").location, "apex");
  assert.equal(parsers.get("ada").url, "https://github.com/briot/tree-sitter-ada");
});

test("every parser of a language the catalog knows is wanted, subfolder grammars included", () => {
  const filetypes = { filetypes: [{ id: "ada" }, { id: "csharp", related: ["c_sharp"] }, { id: "apex" }] };
  const wanted = wantedParsers(parseParsers(LUA), filetypes).map(([name]) => name);
  assert.deepEqual(wanted, ["ada", "apex", "c_sharp"]);
});

const cargo = (files) => async (repo, revision, dir) => files[dir] ?? null;

test("the crate is the package name of the nearest Cargo.toml, from the subfolder up to the root", async () => {
  const parser = { url: "https://github.com/tree-sitter-grammars/tree-sitter-markdown", revision: "abc", location: "tree-sitter-markdown-inline" };
  const io = { cargo: cargo({ "": '[package]\nname = "tree-sitter-md"\n' }) };
  assert.equal(await crateNameOf(parser, io), "tree-sitter-md");
  assert.equal(await crateNameOf({ ...parser, location: undefined }, io), "tree-sitter-md");
});

test("a workspace manifest without a package, or no manifest at all, names no crate", async () => {
  const parser = { url: "https://github.com/o/tree-sitter-x", revision: "abc", location: "sub" };
  assert.equal(await crateNameOf(parser, { cargo: cargo({ "": "[workspace]\nmembers = []\n" }) }), null);
  assert.equal(await crateNameOf(parser, { cargo: cargo({}) }), null);
});

test("one run resolves every candidate, however many there are, and records why each other one is left out", async () => {
  const wanted = Array.from({ length: 40 }, (_, index) => [`lang${index}`, { url: `https://github.com/o/tree-sitter-lang${index}`, revision: "abc", location: index % 10 === 0 ? "sub" : undefined }]);
  const io = {
    canonical: async (repo) => repo,
    cargo: async (repo, revision, dir) => (dir === "" || dir === "sub" ? `[package]\nname = "${repo.split("/")[1]}"\n` : null),
  };
  const lookup = async (crate) => (crate.endsWith("7") ? null : "1.0.0");
  const builds = async (crate, version, location) => !(location && crate.endsWith("20"));
  const { added, skipped } = await resolveCrates(wanted, { known: new Set(["lang1"]), log: () => {}, lookup, builds, pauseMs: 0, io });
  assert.equal(added.length + skipped.length, 39);
  assert.ok(added.length > 6);
  assert.equal(added.find((entry) => entry.id === "lang10").path, "sub");
  assert.equal(added.find((entry) => entry.id === "lang2").path, undefined);
  assert.match(skipped.find((entry) => entry.id === "lang7").reason, /no crates.io release/);
  assert.match(skipped.find((entry) => entry.id === "lang20").reason, /no grammar at sub/);
  assert.ok(!added.some((entry) => entry.id === "lang1"));
});

test("a fork resolves to its parent and a plain repository to itself", async () => {
  const io = { canonical: async (repo) => (repo.startsWith("tree-sitter-grammars/") ? repo.replace("tree-sitter-grammars", "tree-sitter") : repo) };
  const fork = { url: "https://github.com/tree-sitter-grammars/tree-sitter-haskell" };
  assert.equal((await canonicalParser(fork, io)).url, "https://github.com/tree-sitter/tree-sitter-haskell");
  assert.equal((await canonicalParser({ url: "https://github.com/briot/tree-sitter-ada" }, io)).url, "https://github.com/briot/tree-sitter-ada");
});

test("a wasm asset is tree-sitter-<id>.wasm, and only when tree-sitter.json lists that grammar", () => {
  const config = { grammars: [{ name: "c-sharp" }] };
  const assets = [{ name: "tree-sitter-c_sharp.wasm" }, { name: "other.wasm" }];
  assert.equal(assetFor("c_sharp", config, assets).asset.name, "tree-sitter-c_sharp.wasm");
  assert.match(assetFor("go", config, assets).problem, /lists no grammar named go/);
  assert.match(assetFor("c_sharp", config, [{ name: "other.wasm" }]).problem, /no asset named tree-sitter-c_sharp.wasm/);
});

test("a parser with a url and no revision is a changed upstream shape", () => {
  assert.throws(() => parseParsers("\n  ada = {\n    install_info = {\n      url = 'https://github.com/o/r',\n    },\n  },\n"), /ada has a url and no revision/);
});

test("only github.com repositories with an owner and a name are resolved", () => {
  assert.equal(repoPath("https://github.com/tree-sitter/tree-sitter-c-sharp.git"), "tree-sitter/tree-sitter-c-sharp");
  assert.throws(() => repoPath("https://gitlab.com/owner/tree-sitter-x"), /not a github.com repository/);
  assert.throws(() => repoPath("https://github.com.evil.test/owner/tree-sitter-x"), /not a github.com repository/);
});
