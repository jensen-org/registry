import assert from "node:assert/strict";
import test from "node:test";
import { LONGEST_WAIT_SECONDS, fetchWithRetry, getJson, github, retryAfterSeconds } from "../../lib.mjs";

const headers = (values) => ({ get: (name) => values[name] ?? null });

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
  globalThis.fetch = async () => answers[calls++];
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
