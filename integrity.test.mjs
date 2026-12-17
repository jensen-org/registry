import assert from "node:assert/strict";
import test from "node:test";
import { attestationOf, checksumLines, publishedDigest } from "./integrity.mjs";
import { sha256 } from "./lib.mjs";

const bytes = Buffer.from("wasm");
const digest = sha256(bytes);
const statement = (overrides = {}) => ({
  subject: [{ name: "a.wasm", digest: { sha256: digest } }],
  predicate: { buildDefinition: { externalParameters: { workflow: { repository: "https://github.com/o/r", ref: "refs/tags/v1" } }, resolvedDependencies: [{ digest: { gitCommit: "c".repeat(40) } }] } },
  ...overrides,
});
const bundle = (value) => ({ bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(value)).toString("base64") } } });
const io = (assets, attestations = [], files = {}) => ({
  release: async () => ({ assets }),
  attestations: async () => attestations,
  bytes: async (url) => Buffer.from(files[url]),
  verify: async () => ({ identity: { subjectAlternativeName: "https://github.com/o/w/.github/workflows/release.yml@refs/heads/main" } }),
});

test("a checksum file is read in the two layouts upstreams use", () => {
  assert.deepEqual([...checksumLines(`${digest}  a.wasm\n${digest} *b.wasm\nb.wasm ${digest}\n`)], [["a.wasm", digest], ["b.wasm", digest]]);
});

test("the digest GitHub publishes wins and a different one stops the run", async () => {
  const found = await publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io([{ name: "a.wasm", digest: `sha256:${digest}` }]) });
  assert.deepEqual(found, { sha256: digest, provenance: "github-digest" });
  await assert.rejects(() => publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io([{ name: "a.wasm", digest: `sha256:${"0".repeat(64)}` }]) }), /does not match/);
});

test("an attestation of the tag for the same repository is a published digest", async () => {
  const found = await publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io([{ name: "a.wasm", digest: null }], [bundle(statement())]) });
  assert.equal(found.provenance, "github-attestation");
  assert.deepEqual(found.attested, { commit: "c".repeat(40), signer: "https://github.com/o/w/.github/workflows/release.yml@refs/heads/main" });
});

test("an attestation of another tag or repository does not count", async () => {
  const other = statement({ predicate: { buildDefinition: { externalParameters: { workflow: { repository: "https://github.com/o/r", ref: "refs/tags/v0" } } } } });
  assert.equal(await attestationOf({ repo: "o/r", tag: "v1", digest, io: io([], [bundle(other)]) }), null);
});

test("a checksum file next to the asset is a published digest and none is no digest", async () => {
  const assets = [{ name: "a.wasm", digest: null }, { name: "SHA256SUMS", browser_download_url: "u" }];
  assert.equal((await publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io(assets, [], { u: `${digest}  a.wasm\n` }) })).provenance, "upstream-checksum");
  assert.equal(await publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io([{ name: "a.wasm", digest: null }]) }), null);
});
