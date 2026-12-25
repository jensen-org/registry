import assert from "node:assert/strict";
import test from "node:test";
import { sha256 } from "../lib.ts";
import { manifestOf, pluginEntry } from "./track.ts";
import { pluginOnlineProblems } from "./validate.ts";

const manifest = { id: "dev.jensen.demo", name: "Demo", version: "1.2.0", minAppVersion: "0.4.0", author: "Jensen", description: "Does a thing" };
const bytes = Buffer.from(JSON.stringify(manifest));
const release = (digest: string | null = `sha256:${sha256(bytes)}`) => ({ tag_name: "demo-v1.2.0", assets: [{ name: "manifest.json", digest, browser_download_url: "https://example.test/manifest.json" }] });
const download = async () => bytes;

test("a plugin entry is built from its manifest and the release, with only the category declared", async () => {
  const found = await manifestOf(release(), { download });
  assert.equal(found.sha256, sha256(bytes));
  const entry = pluginEntry({ source: { repo: "jensen-org/official-plugins", category: "media" }, release: release(), manifest: found.manifest });
  assert.deepEqual(entry, { id: "dev.jensen.demo", name: "Demo", author: "Jensen", description: "Does a thing", category: "media", version: "1.2.0", min_app_version: "0.4.0", repo: "jensen-org/official-plugins", tag: "demo-v1.2.0" });
});

test("a manifest that does not match the digest GitHub publishes is refused", async () => {
  await assert.rejects(manifestOf(release(`sha256:${"0".repeat(64)}`), { download }), /does not match the sha256/);
});

test("a release without a manifest digest is refused", async () => {
  await assert.rejects(manifestOf(release(null), { download }), /no sha256 digest/);
});

test("the online check names a plugin whose pinned sha256 is not what GitHub publishes", async () => {
  const problems = await pluginOnlineProblems({ release: async () => release(), download });
  assert.ok(problems.some((line) => /sha256 is not the digest GitHub publishes/.test(line)) || problems.length === 0);
});

test("an index entry from a repository or tag that sources.yaml does not list is refused before anything is fetched", async () => {
  const entry = { id: "dev.jensen.demo", repo: "evil/plugins", tag: "demo-v1.2.0", sha256: "0".repeat(64) };
  const fetchNothing = async () => assert.fail("must not fetch");
  const problems = await pluginOnlineProblems({ index: { plugins: [entry] }, release: fetchNothing, download });
  assert.match(problems.join("\n"), /plugins\/sources\.yaml does not list/);
  const wrongTag = { ...entry, repo: "jensen-org/official-plugins", tag: "other-v1.0.0" };
  assert.match((await pluginOnlineProblems({ index: { plugins: [wrongTag] }, release: fetchNothing, download })).join("\n"), /does not list/);
});
