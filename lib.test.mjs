import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { checksummed, entryFiles, getBytes, getJson } from "./lib.mjs";
import { requiresOf } from "./tools/generate.mjs";
import { filetypeMarkerProblems, packageDigestProblems, interpreterProblems, packageRequirementProblems, peerProblems, rootProblems } from "./tools/validate.mjs";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const noWait = { sleep: async () => {} };

function script(steps) {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    const step = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step;
  };
  return calls;
}

const answer = (status, body = "{}", headers = {}) => new Response(body, { status, headers });

test("getJson retries gateway errors and network failures until the upstream answers", async () => {
  const calls = script([answer(504, "<html>"), new TypeError("fetch failed"), answer(200, '{"ok":true}')]);
  assert.deepEqual(await getJson("https://example.test/a", {}, noWait), { ok: true });
  assert.equal(calls.length, 3);
});

test("getBytes gives up with the last answer once the attempts are spent", async () => {
  const calls = script([answer(503)]);
  await assert.rejects(() => getBytes("https://example.test/b", { ...noWait, attempts: 3 }), { status: 503 });
  assert.equal(calls.length, 3);
});

test("a client error is reported at once without a retry", async () => {
  const calls = script([answer(404)]);
  await assert.rejects(() => getJson("https://example.test/c", {}, noWait), { status: 404 });
  assert.equal(calls.length, 1);
});

test("a network failure that never recovers is thrown after the last attempt", async () => {
  const calls = script([new TypeError("fetch failed")]);
  await assert.rejects(() => getBytes("https://example.test/d", { ...noWait, attempts: 2 }), TypeError);
  assert.equal(calls.length, 2);
});

test("a marker in the generated filetypes may not be empty", () => {
  assert.deepEqual(filetypeMarkerProblems([{ id: "go", markers: ["go.mod", " "] }]), ["tools/filetypes.yaml: go lists an empty marker"]);
});

const server = (id, filetypes, extra = {}) => ({ id, package: id, filetypes, ...extra });

test("a server that is not offered without a marker needs a root marker", () => {
  const servers = [server("a", ["x"], { root: { when_none: "not-offered" } }), server("b", ["x"], { root: { markers: ["go.mod"], when_none: "not-offered" } }), server("c", ["x"], { root: { when_none: "single-file" } })];
  assert.deepEqual(rootProblems(servers), ["tools/servers.yaml: a has when_none not-offered and lists no root marker"]);
});

test("package requirements are unique lowercase program tokens", () => {
  const packages = [{ id: "ok", requires: ["node", "npm", "python3"] }, { id: "dup", requires: ["node", "node"] }, { id: "space", requires: ["Node js"] }, { id: "empty", requires: [""] }, { id: "none", requires: [] }];
  assert.deepEqual(packageRequirementProblems(packages), [
    "tools/packages.yaml: dup lists requirement node twice",
    "tools/packages.yaml: space requires Node js, which is not a lowercase program name",
    "tools/packages.yaml: empty requires , which is not a lowercase program name",
    "tools/packages.yaml: none lists an empty requires",
  ]);
});

test("a package requires the programs its client and its launchers need", () => {
  const clients = new Map([["npm", "npm"], ["node", "node"], ["pypi", "python3"], ["path", undefined]]);
  assert.deepEqual(requiresOf({ source: "npm", bin: { a: { client: "node" }, b: { client: "path" } } }, clients), ["node", "npm"]);
  assert.deepEqual(requiresOf({ source: "pypi", bin: { a: { client: "path" } } }, clients), ["python3"]);
  assert.equal(requiresOf({ source: "github", bin: { a: { client: "path" } } }, clients), undefined);
});

test("entryFiles throws for a directory that does not exist", () => {
  assert.throws(() => entryFiles("tools/overrides/no-such-kind"), /does not exist/);
});

test("checksums.txt vouches for index.yaml, the contract every registry client reads", () => {
  assert.deepEqual(checksummed(), ["index.yaml"]);
});

test("an artifact file without a sha256 is a problem", () => {
  const packages = [{ id: "jdtls", artifacts: [{ files: [{ name: "a", url: "https://x.test/a", sha256: "ab".repeat(32) }, { name: "b", url: "https://x.test/b" }] }] }];
  assert.deepEqual(packageDigestProblems(packages), ["tools/packages.yaml: jdtls https://x.test/b has no sha256"]);
});

test("an interpreter must be defined, found and used, and a peer fills only the package folder", () => {
  const use = { id: "python", receives: { in: "settings", path: ["a"], value: "executable" } };
  const python = { id: "python", label: "Python", programs: ["python3"], marker: "*/pyvenv.cfg", executable: ["bin/python"] };
  assert.equal(interpreterProblems([server("a", ["x"], { interpreter: use })], []).length, 1);
  assert.equal(interpreterProblems([server("a", ["x"], { interpreter: use })], [python]).length, 0);
  assert.equal(interpreterProblems([], [python]).length, 1);
  assert.equal(interpreterProblems([server("a", ["x"], { interpreter: use })], [{ id: "python", label: "Python" }]).length, 2);
  assert.equal(interpreterProblems([server("a", ["x"], { interpreter: use })], [{ ...python, executable: undefined }]).length, 1);
  const peer = { method: "m", language: "x", command: "c", reply: "p", shape: "tsserver", init_options: { location: "{package_dir}/x", other: "{home}" } };
  assert.equal(peerProblems([server("a", ["x"], { peers: [peer] })], [{ id: "x", servers: ["a"] }]).length, 1);
});
