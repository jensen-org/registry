import assert from "node:assert/strict";
import test from "node:test";
import { crateLatest, cutoff, newestSettled, settled } from "./latest.mjs";

const NOW = Date.parse("2026-11-28T12:00:00Z");
const daysAgo = (days) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();

test("a release younger than the cooldown is not adopted and the older one stays", () => {
  const picked = newestSettled(
    [
      { version: "1.0.0", at: daysAgo(40) },
      { version: "1.1.0", at: daysAgo(30) },
      { version: "1.2.0", at: daysAgo(1) },
    ],
    { now: NOW, days: 7 },
  );
  assert.equal(picked, "1.1.0");
});

test("prereleases and yanked versions are never picked, whatever their age", () => {
  const picked = newestSettled(
    [
      { version: "2.0.0-beta.1", at: daysAgo(90) },
      { version: "1.5.0", at: daysAgo(90), yanked: true },
      { version: "1.4.0", at: daysAgo(90) },
    ],
    { now: NOW, days: 7 },
  );
  assert.equal(picked, "1.4.0");
});

test("nothing old enough gives null so the caller keeps its pin", () => {
  assert.equal(newestSettled([{ version: "1.0.0", at: daysAgo(2) }], { now: NOW, days: 7 }), null);
});

test("the cooldown boundary is inclusive and measured in days", () => {
  assert.equal(settled(daysAgo(7), NOW, 7), true);
  assert.equal(settled(daysAgo(6.9), NOW, 7), false);
  assert.equal(cutoff(NOW, 7).toISOString(), daysAgo(7));
});

test("a crate release is chosen from its versions list with the same cooldown", async () => {
  const found = {
    versions: [
      { num: "0.3.0", created_at: daysAgo(100), yanked: false },
      { num: "0.4.0", created_at: daysAgo(3), yanked: false },
    ],
  };
  assert.equal(await crateLatest(found, { now: NOW, days: 7 }), "0.3.0");
});

test("an npm that ignores min-release-age is refused instead of silently skipping the cooldown", async () => {
  const { requireNpmCooldown } = await import("./latest.mjs");
  assert.throws(() => requireNpmCooldown("11.6.2"), /ignores min-release-age/);
  assert.doesNotThrow(() => requireNpmCooldown("11.10.0"));
});

test("a pypi release is only as old as its newest file", async () => {
  const { pypiCandidates } = await import("./latest.mjs");
  const project = { releases: { "1.0.0": [{ upload_time_iso_8601: daysAgo(60) }, { upload_time_iso_8601: daysAgo(1) }], "0.9.0": [{ upload_time_iso_8601: daysAgo(60) }] } };
  assert.equal(newestSettled(pypiCandidates(project), { now: NOW, days: 7 }), "0.9.0");
});
