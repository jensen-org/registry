import assert from "node:assert/strict";
import test from "node:test";
import { LONGEST_WAIT_SECONDS, getJson, github, retryAfterSeconds, retryWaitSeconds } from "../../lib.mjs";

const headers = (values) => ({ get: (name) => values[name] ?? null });

test("a rate limited answer waits until the limit resets, as the headers say", () => {
  assert.equal(retryAfterSeconds(headers({ "retry-after": "30" })), 30);
  const nowMs = 1_000_000;
  assert.equal(retryAfterSeconds(headers({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1090" }), nowMs), 90);
  assert.equal(retryAfterSeconds(headers({ "x-ratelimit-remaining": "12" })), null);
});

test("a short wait is honoured and a wait longer than the job can spare gives up loudly", () => {
  assert.equal(retryWaitSeconds({ status: 403, headers: headers({ "retry-after": "45" }) }, 1), 45);
  assert.equal(retryWaitSeconds({ status: 403, headers: headers({ "retry-after": String(LONGEST_WAIT_SECONDS + 1) }) }, 1), null);
});

test("an answer without a hint backs off", () => {
  assert.equal(retryWaitSeconds({ status: 503, headers: headers({}) }, 1), 1);
  assert.equal(retryWaitSeconds({ status: 503, headers: headers({}) }, 3), 4);
});

test("a refusal that carries no rate limit hint is not retried", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => (calls += 1, new Response("{}", { status: 403 }));
  try {
    await assert.rejects(() => getJson("https://example.test/x", {}, { sleep: async () => {} }), { status: 403 });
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
