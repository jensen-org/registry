import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { checksummed, entryFiles, getBytes, getJson } from "./lib.ts";
import { requiresOf } from "./tools/generate.ts";
import { filetypeMarkerProblems, packageDigestProblems, interpreterProblems, packageRequirementProblems, peerProblems, rootProblems } from "./tools/validate.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const noWait = { minTimeout: 1 };

function script(steps: (Response | Error)[]) {
  const calls: unknown[] = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    const step = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (step instanceof Error) throw step;
    return step!;
  };
  return calls;
}

const answer = (status: number, body = "{}", headers: Record<string, string> = {}) => new Response(body, { status, headers });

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

test("a network failure that never recovers is thrown after the last attempt naming its url", async () => {
  const calls = script([new TypeError("fetch failed")]);
  await assert.rejects(() => getBytes("https://example.test/d", { ...noWait, attempts: 2 }), /https:\/\/example\.test\/d failed/);
  assert.equal(calls.length, 2);
});

test("a marker in the generated filetypes may not be empty", () => {
  assert.deepEqual(filetypeMarkerProblems([{ id: "go", markers: ["go.mod", " "] }]), ["tools/filetypes.yaml: go lists an empty marker"]);
});

const server = <Extra extends object>(id: string, filetypes: string[], extra?: Extra) => ({ id, package: id, filetypes, ...extra });

test("a server that is not offered without a marker needs a root marker", () => {
  const servers = [server("a", ["x"], { root: { when_none: "not-offered" } }), server("b", ["x"], { root: { markers: ["go.mod"], when_none: "not-offered" } }), server("c", ["x"], { root: { when_none: "single-file" } })];
  assert.deepEqual(rootProblems(servers), ["tools/servers.yaml: a has when_none not-offered and lists no root marker"]);
});

test("a requirement names a runtime and programs of a toolchain, once per phase, and class A carries a sealed artifact", () => {
  const toolchains = [{ id: "node", programs: ["node", "npm"] }];
  const packages = [
    { id: "ok", requires: [{ runtime: "node", programs: ["npm"], phase: "install" }, { runtime: "node", programs: ["node"], phase: "run" }] },
    { id: "unknown", requires: [{ runtime: "zig", programs: ["zig"], phase: "install" }] },
    { id: "program", requires: [{ runtime: "node", programs: ["yarn"], phase: "install" }] },
    { id: "twice", requires: [{ runtime: "node", programs: ["npm"], phase: "install" }, { runtime: "node", programs: ["node"], phase: "install" }] },
    { id: "bare", class: "A" },
  ];
  assert.deepEqual(packageRequirementProblems(packages, toolchains), [
    "tools/packages.yaml: unknown requires the runtime zig, which tools/toolchains.yaml does not define",
    "tools/packages.yaml: program requires yarn of node, which the toolchain does not list",
    "tools/packages.yaml: twice lists the install requirement of node twice",
    "tools/packages.yaml: bare is class A and carries no integrity and url",
  ]);
});

test("a package requires the runtimes its client and its launchers need, with the node range it publishes", () => {
  const clients = new Map([["npm", { program: "npm", runtime: "node", runs: "node" }], ["node", { program: "node", runtime: "node" }], ["pypi", { program: "python3", runtime: "python", runs: "python3" }], ["cargo", { program: "cargo", runtime: "rust" }]]);
  assert.deepEqual(requiresOf({ source: "npm", qualifiers: { node: ">=18" }, bin: { a: { client: "node" }, b: { client: "path" } } }, clients), [
    { runtime: "node", programs: ["npm"], phase: "install" },
    { runtime: "node", programs: ["node"], phase: "run", constraint: ">=18" },
  ]);
  assert.deepEqual(requiresOf({ source: "pypi", bin: { a: { client: "path" } } }, clients), [
    { runtime: "python", programs: ["python3"], phase: "install" },
    { runtime: "python", programs: ["python3"], phase: "run" },
  ]);
  assert.deepEqual(requiresOf({ source: "cargo", bin: {} }, clients), [{ runtime: "rust", programs: ["cargo"], phase: "install" }]);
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

test("a repeated value is stored once in shared and expands back to the same entries", async () => {
  const { expandShared, factorShared } = await import("./lib.ts");
  const doc = { servers: [{ id: "a", root: { m: [1] } }, { id: "b", root: { m: [1] } }, { id: "c", root: { m: [2] } }] };
  const factored = factorShared(doc, "servers", ["root"]);
  assert.deepEqual(factored.servers, [{ id: "a", root_ref: "root-1" }, { id: "b", root_ref: "root-1" }, { id: "c", root: { m: [2] } }]);
  assert.deepEqual(expandShared(factored, "servers"), doc);
});

test("describeError never answers with an empty reason", async () => {
  const { describeError } = await import("./lib.ts");
  assert.match(describeError(new AggregateError([Object.assign(new Error(""), { code: "ETIMEDOUT" }), Object.assign(new Error(""), { code: "ENETUNREACH" })])), /ETIMEDOUT.*ENETUNREACH/);
  assert.equal(describeError(new Error("boom")), "boom");
  assert.match(describeError(new Error("")), /Error with no message/);
});
