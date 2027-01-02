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

function serve(ids: string[], missing: string[], history = { pin: "ahead", branch: "ahead" }) {
  mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname === "raw.githubusercontent.com") {
      const [, , , commit, id] = url.pathname.split("/");
      return new Response(commit === OLD ? body(id!) : `${body(id!)}more\n`);
    }
    if (url.pathname === "/rate_limit") return Response.json({});
    if (url.pathname.endsWith("/commits")) return Response.json([{ sha: NEW }]);
    if (url.pathname.includes("/compare/")) return Response.json({ status: url.pathname.endsWith(NEW) ? history.pin : history.branch });
    if (url.pathname.includes("/git/trees/")) return Response.json({ truncated: false, tree: ids.filter((id) => !missing.includes(id)).map((id) => ({ type: "blob", path: `${id}/SKILL.md`, size: 100 })) });
    return Response.json({ license: { spdx_id: "MIT" } });
  });
}

const run = (ids: string[], findings: Record<string, string[] | Error> = {}) =>
  trackSkills(ids.map(pinned), {
    entries: ids.map(entry),
    scan: async (files) => {
      const text = Buffer.from(files[0]!.bytes).toString();
      const found = text.endsWith("more\n") ? findings[text.split("\n")[1]!.replace("name: ", "")] : undefined;
      if (found instanceof Error) throw found;
      return found ?? [];
    },
  });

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

test("one failed scan does not hold back the others", async () => {
  process.env.GITHUB_TOKEN = "test";
  serve(["good", "crash"], []);
  const { skills, kept } = await run(["good", "crash"], { crash: new Error("boom") });
  assert.deepEqual(skills.map((skill) => skill.commit), [NEW, OLD]);
  assert.match(kept.join(), /crash.*boom/);
});

test("a commit merged from a side branch still moves, a rewritten branch does not", async () => {
  process.env.GITHUB_TOKEN = "test";
  serve(["good"], [], { pin: "diverged", branch: "ahead" });
  assert.equal((await run(["good"])).skills[0]!.commit, NEW);
  serve(["good"], [], { pin: "diverged", branch: "diverged" });
  await assert.rejects(run(["good"]), /rewritten/);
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
