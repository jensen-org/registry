import assert from "node:assert/strict";
import test from "node:test";
import { attestationOf, checksumLines, publishedDigest } from "./integrity.ts";
import { sha256 } from "./lib.ts";
import type { IntegrityIo, ReleaseAsset } from "./interfaces/integrity.ts";

const bytes = Buffer.from("wasm");
const digest = sha256(bytes);
const commit = "c".repeat(40);
const statement = (overrides = {}) => ({ subject: [{ name: "a.wasm", digest: { sha256: digest } }], ...overrides });
const bundle = (value: object) => ({ bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(value)).toString("base64") } } });
const signedBy = (san: string) => async () => ({ identity: { subjectAlternativeName: san } });
const io = (assets: ReleaseAsset[], attestations: ReturnType<typeof bundle>[] = [], files: Record<string, string> = {}, verify: IntegrityIo["verify"] = signedBy("https://github.com/o/r/.github/workflows/release.yml@refs/tags/v1")): IntegrityIo => ({
  release: async () => ({ assets }),
  attestations: async () => attestations,
  bytes: async (url) => Buffer.from(files[url]!),
  tagCommit: async () => commit,
  verify,
});

test("a checksum file is read in the two layouts upstreams use", () => {
  assert.deepEqual([...checksumLines(`${digest}  a.wasm\n${digest} *b.wasm\nb.wasm ${digest}\n`)], [["a.wasm", digest], ["b.wasm", digest]]);
});

test("the digest GitHub publishes wins and a different one stops the run", async () => {
  const found = await publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io([{ name: "a.wasm", digest: `sha256:${digest}` }]) });
  assert.deepEqual(found, { sha256: digest, provenance: "github-digest" });
  await assert.rejects(() => publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io([{ name: "a.wasm", digest: `sha256:${"0".repeat(64)}` }]) }), /does not match/);
});

test("an attestation is a published digest when the certificate names the repository, the tag and its commit", async () => {
  let asked;
  const verify: IntegrityIo["verify"] = async (_bundle, expected) => {
    asked = expected;
    return signedBy("https://github.com/o/r/.github/workflows/release.yml@refs/tags/v1")();
  };
  const found = await publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io([{ name: "a.wasm", digest: null }], [bundle(statement())], {}, verify) });
  assert.equal(found!.provenance, "github-attestation");
  assert.deepEqual(found!.attested, { commit, signer: "https://github.com/o/r/.github/workflows/release.yml@refs/tags/v1" });
  assert.deepEqual(asked, { repo: "o/r", tag: "v1", commit });
});

test("the shared tree-sitter release workflow is a trusted signer", async () => {
  const san = "https://github.com/tree-sitter/workflows/.github/workflows/release.yml@refs/heads/main";
  const found = await attestationOf({ repo: "o/r", tag: "v1", digest, io: io([], [bundle(statement())], {}, signedBy(san)) });
  assert.equal(found!.signer, san);
});

test("a signer that is neither a workflow of the repository nor the shared release workflow stops the run", async () => {
  const san = "https://github.com/evil/w/.github/workflows/release.yml@refs/heads/main";
  await assert.rejects(attestationOf({ repo: "o/r", tag: "v1", digest, io: io([], [bundle(statement())], {}, signedBy(san)) }), /is signed by https:\/\/github.com\/evil\/w/);
});

test("a certificate that does not carry the expected repository, tag or commit stops the run", async () => {
  const verify = async () => {
    throw new Error("invalid certificate extension - missing OID 1.3.6.1.4.1.57264.1.14");
  };
  await assert.rejects(attestationOf({ repo: "o/r", tag: "v1", digest, io: io([], [bundle(statement())], {}, verify) }), /missing OID/);
});

test("an attestation about another digest is not looked at", async () => {
  const other = statement({ subject: [{ name: "a.wasm", digest: { sha256: "0".repeat(64) } }] });
  assert.equal(await attestationOf({ repo: "o/r", tag: "v1", digest, io: io([], [bundle(other)]) }), null);
});

test("a checksum file next to the asset is a published digest and none is no digest", async () => {
  const assets = [{ name: "a.wasm", digest: null }, { name: "SHA256SUMS", browser_download_url: "u" }];
  assert.equal((await publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io(assets, [], { u: `${digest}  a.wasm\n` }) }))!.provenance, "upstream-checksum");
  assert.equal(await publishedDigest({ repo: "o/r", tag: "v1", name: "a.wasm", bytes, io: io([{ name: "a.wasm", digest: null }]) }), null);
});
