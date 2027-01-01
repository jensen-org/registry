import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { contentHash, sha256 } from "../lib.ts";
import { rawUrl, usablePath } from "./paths.ts";
import { trackSkills } from "./track.ts";

const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const body = (name: string) => `---\nname: ${name}\ndescription: does ${name}\n---\n${name}\n`;

function pinned(id: string) {
  const bytes = Buffer.from(body(id));
  const files = [{ path: "SKILL.md", url: rawUrl("acme/skills", OLD, `${id}/SKILL.md`), sha256: sha256(bytes), size: bytes.length }];
  return { id, name: id, description: `does ${id}`, license: "MIT", advised: false, categories: ["review"], repo: "acme/skills", path: id, ref: "main", commit: OLD, content_hash: contentHash(files), files };
}

const entry = (id: string) => ({ path: `skills/${id}.yaml`, entry: { id, repo: "acme/skills", path: id, ref: "main", advised: false, categories: ["review"] } });

function serve(ids: string[], missing: string[]) {
  mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname === "raw.githubusercontent.com") {
      const [, , , commit, id] = url.pathname.split("/");
      return new Response(commit === OLD ? body(id!) : `${body(id!)}more\n`);
    }
    if (url.pathname === "/rate_limit") return Response.json({});
    if (url.pathname.endsWith("/commits")) return Response.json([{ sha: NEW }]);
    if (url.pathname.includes("/compare/")) return Response.json({ status: "ahead" });
    if (url.pathname.includes("/git/trees/")) return Response.json({ truncated: false, tree: ids.filter((id) => !missing.includes(id)).map((id) => ({ type: "blob", path: `${id}/SKILL.md`, size: 100 })) });
    return Response.json({ license: { spdx_id: "MIT" } });
  });
}

const run = (ids: string[], findings: Record<string, string[]> = {}) =>
  trackSkills(ids.map(pinned), { entries: ids.map(entry), scan: async (skills) => new Map([...skills.keys()].map((id) => [id, (skills.get(id)![0]!.bytes.length > Buffer.byteLength(body(id)) ? findings[id] : undefined) ?? []])) });

test("a broken skill keeps its pin and is named while the others move", async () => {
  process.env.GITHUB_TOKEN = "test";
  serve(["good", "gone"], ["gone"]);
  const { skills, report } = await run(["good", "gone"]);
  assert.deepEqual(skills.map((skill) => [skill.id, skill.commit]), [["good", NEW], ["gone", OLD]]);
  assert.match(report, /Kept at the pinned version\n- \*\*gone\*\* .*no SKILL.md/);
});

test("a new serious scanner finding keeps the old version", async () => {
  process.env.GITHUB_TOKEN = "test";
  serve(["good", "risky"], []);
  const { skills, kept } = await run(["good", "risky"], { risky: ["HIGH bad"] });
  assert.equal(skills.find((skill) => skill.id === "risky")!.commit, OLD);
  assert.match(kept.join(), /risky.*HIGH bad/);
});

test("the run fails when every skill fails", async () => {
  process.env.GITHUB_TOKEN = "test";
  serve(["gone"], ["gone"]);
  await assert.rejects(run(["gone"]), /every skill failed/);
});

test("paths that leave the skill folder are unusable", () => {
  assert.equal(usablePath("../x"), false);
  assert.equal(usablePath("a/b.md"), true);
  assert.equal(rawUrl("a/b", OLD, "x/y #1.md"), `https://raw.githubusercontent.com/a/b/${OLD}/x/y%20%231.md`);
});
