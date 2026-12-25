import assert from "node:assert/strict";
import test from "node:test";
import { sidecarDigestOf, untar } from "./fetch.ts";
import { LONGEST_WAIT_SECONDS, fetchWithRetry, getJson, github, pMap, retryAfterSeconds } from "../../lib.ts";

const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

test("a rate limited answer waits until the limit resets, as the headers say", () => {
  assert.equal(retryAfterSeconds(headers({ "retry-after": "30" })), 30);
  const nowMs = 1_000_000;
  assert.equal(retryAfterSeconds(headers({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1090" }), nowMs), 90);
  assert.equal(retryAfterSeconds(headers({ "x-ratelimit-remaining": "12" })), null);
});

test("a rate limited answer is retried after the wait it names and a wait too long to spare is returned as the answer", async () => {
  const realFetch = globalThis.fetch;
  const answers = [new Response("{}", { status: 429, headers: { "retry-after": "0.01" } }), new Response("{}", { status: 200 })];
  let calls = 0;
  globalThis.fetch = async () => answers[calls++]!;
  try {
    assert.equal((await fetchWithRetry("https://example.test/x", {}, { minTimeout: 1 })).status, 200);
    calls = 0;
    answers[0] = new Response("{}", { status: 429, headers: { "retry-after": String(LONGEST_WAIT_SECONDS + 1) } });
    assert.equal((await fetchWithRetry("https://example.test/x", {}, { minTimeout: 1 })).status, 429);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a refusal that carries no rate limit hint is not retried", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => (calls += 1, new Response("{}", { status: 403 }));
  try {
    await assert.rejects(() => getJson("https://example.test/x", {}, { minTimeout: 1 }), { status: 403 });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls, 1);
});

test("github refuses to read anonymously", async () => {
  const token = process.env.GITHUB_TOKEN;
  delete process.env.GITHUB_TOKEN;
  try {
    await assert.rejects(() => github("/repos/a/b"), /GITHUB_TOKEN is not set/);
  } finally {
    if (token !== undefined) process.env.GITHUB_TOKEN = token;
  }
});

test("a sidecar digest is read from sha256sum and CertUtil layouts and refused when ambiguous", () => {
  const digest = "c8cca7661d6f4ca27ece6d4c26c73a99a0ae89b6bcfb1dbeabbd2dece9545d30";
  assert.equal(sidecarDigestOf("u", `${digest.toUpperCase()}  a.zip\n`), digest);
  assert.equal(sidecarDigestOf("u", `SHA256 hash of a.zip:\r\n${digest}\r\nCertUtil: -hashfile command completed successfully.\r\n`), digest);
  assert.throws(() => sidecarDigestOf("u", `${digest}\n${"0".repeat(64)}\n`), /expected exactly one/);
  assert.throws(() => sidecarDigestOf("u", "not a digest"), /expected exactly one/);
});

test("untar drops the archive's top folder and keeps only the files asked for", async () => {
  const { pack } = await import("tar-stream");
  const { buffer } = await import("node:stream/consumers");
  const archive = pack();
  archive.entry({ name: "repo-abc/queries/a.scm" }, "(a) @b");
  archive.entry({ name: "repo-abc/src/parser.c" }, "int x;");
  archive.finalize();
  const files = await untar(await buffer(archive), (name) => name.endsWith(".scm"));
  assert.deepEqual([...files.keys()], ["queries/a.scm"]);
  assert.equal(files.get("queries/a.scm")!.toString(), "(a) @b");
});

test("parallel steps all run and every failure is reported together", async () => {
  await assert.rejects(
    () => pMap([1, 2, 3], async (n) => { if (n !== 2) throw new Error(`step ${n} failed`); }),
    /2 of the parallel steps failed:\nstep 1 failed\nstep 3 failed/,
  );
});
