import assert from "node:assert/strict";
import test from "node:test";
import { classifyDownload, packageProvenance, type Provenance } from "./verify.ts";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);

type Case = [string, { provenance: Provenance; recorded?: string; upstream?: string; downloaded: string }, string];

const cases: Case[] = [
  ["the download, the record and the source agree", { provenance: "github-digest", recorded: A, upstream: A, downloaded: A }, "ok"],
  ["a computed hash has no source to disagree with", { provenance: "jensen-computed", recorded: A, downloaded: A }, "ok"],
  ["the download is the source's current value and the record is old", { provenance: "github-digest", recorded: A, upstream: B, downloaded: B }, "wrong-version"],
  ["the download is the record and the source changed since", { provenance: "github-digest", recorded: A, upstream: B, downloaded: A }, "source-altered"],
  ["the download is neither the record nor the source", { provenance: "github-digest", recorded: A, upstream: B, downloaded: C }, "altered-download"],
  ["a computed hash changed and nothing can say why", { provenance: "jensen-computed", recorded: A, downloaded: B }, "unverifiable-change"],
  ["nothing was recorded and the package manager disagrees", { provenance: "upstream-checksum", upstream: B, downloaded: C }, "altered-download"],
  ["nothing was recorded and nothing to compare", { provenance: "jensen-computed", downloaded: C }, "no-record"],
];

for (const [name, input, expected] of cases) {
  test(`${name} is ${expected}`, () => assert.equal(classifyDownload(input), expected));
}

test("a package is verified by the authority its source has", () => {
  assert.equal(packageProvenance({ source: "npm" }), "upstream-checksum");
  assert.equal(packageProvenance({ source: "github", artifacts: [{ files: [{ sha256: "a" }] }] }), "github-digest");
  assert.equal(packageProvenance({ source: "github", artifacts: [{ files: [{ sha256: "a" }, {}] }] }), "jensen-computed");
  assert.equal(packageProvenance({ source: "generic" }), "jensen-computed");
});
