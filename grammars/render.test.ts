import assert from "node:assert/strict";
import test from "node:test";
import { sha256 } from "../lib.ts";
import { bundleProblems, bundleUrl, queriesZip, renderQueries } from "./render.ts";

const SHA = "a".repeat(40);
const text = "(a) @b\n";
const files: Record<string, string> = { "q/one.scm": "; inherits: base\n(a) @b", "q/base.scm": "(c) @d" };
const io = { raw: async (_repo: string, _revision: string, path: string) => (files[path] ? Buffer.from(files[path]) : null) };
const target = (digest: string) => ({
  entry: { id: "zzz", queries: [{ name: "highlights", path: "zzz/1/highlights.scm", sha256: digest, vendor: { repo: "owner/repo", revision: SHA, paths: ["q/base.scm", "q/one.scm"] } }] },
  source: { repo: "https://github.com/owner/zzz", revision: SHA },
});

test("a vendored query is rendered from its paths at the pinned revision and kept when its digest matches", async () => {
  const { files: out, problems } = await renderQueries({ targets: [target(sha256(Buffer.from("(c) @d\n\n(a) @b\n")))], io });
  assert.deepEqual(problems, []);
  assert.equal(out.get("zzz/1/highlights.scm")!.toString(), "(c) @d\n\n(a) @b\n");
});

test("a rendered query that differs from its pointer is reported and never kept", async () => {
  const { files: out, problems } = await renderQueries({ targets: [target(sha256(Buffer.from(text)))], io });
  assert.equal(out.size, 0);
  assert.match(problems[0]!, /zzz highlights renders to .* its pointer records/);
});

test("a missing upstream file names the repository and the revision", async () => {
  const { problems } = await renderQueries({ targets: [target(sha256(Buffer.from(text)))], io: { ...io, raw: async () => null } });
  assert.match(problems[0]!, /owner\/repo holds no q\/base.scm at a{40}/);
});

test("the bundle packs to the same digest whatever the order of its members", () => {
  const one = queriesZip(new Map([["b/1/x.scm", Buffer.from("1")], ["a/1/x.scm", Buffer.from("2")]]));
  const two = queriesZip(new Map([["a/1/x.scm", Buffer.from("2")], ["b/1/x.scm", Buffer.from("1")]]));
  assert.equal(sha256(one), sha256(two));
});

test("the bundle record must name the release its digest gives", () => {
  const digest = "b".repeat(64);
  assert.deepEqual(bundleProblems({ published: { queries_bundle: { url: bundleUrl(digest), sha256: digest }, grammars: [] }, files: null }), []);
  assert.match(bundleProblems({ published: { queries_bundle: { url: "https://github.com/x/y", sha256: digest }, grammars: [] }, files: null })[0]!, /not the queries release/);
  assert.match(bundleProblems({ published: { grammars: [] }, files: null })[0]!, /no queries_bundle/);
});

test("an upstream query is the exact bytes of its file and a composed one joins its inputs after checking each digest", async () => {
  const input = { repo: "https://github.com/owner/zzz", revision: SHA, path: "q/base.scm" };
  const entry = (query: { sha256: string; upstream?: typeof input; compose?: (typeof input & { sha256: string })[] }) => ({ entry: { id: "zzz", queries: [{ name: "tags", path: "zzz/1/tags.scm", ...query }] }, source: input });
  const base = sha256(Buffer.from("(c) @d"));
  const upstream = await renderQueries({ targets: [entry({ sha256: base, upstream: input })], io });
  assert.deepEqual(upstream.problems, []);
  const joined = sha256(Buffer.from("(c) @d\n(c) @d"));
  assert.deepEqual((await renderQueries({ targets: [entry({ sha256: joined, compose: [{ ...input, sha256: base }, { ...input, sha256: base }] })], io })).problems, []);
  assert.match((await renderQueries({ targets: [entry({ sha256: joined, compose: [{ ...input, sha256: "0".repeat(64) }] })], io })).problems[0]!, /does not match its sha256/);
});
