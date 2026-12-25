//! Tests that a built grammar is recorded only with the digest GitHub publishes and is joined to its source entry.

import assert from "node:assert/strict";
import { test } from "node:test";
import { builtEntry, isUnbuildable, pendingOf, recordFor } from "./built.ts";

const revision = "a".repeat(40);
const buildable = { id: "zzz", source: { repo: "https://github.com/o/tree-sitter-zzz", revision, location: "sub", generate: true }, queries: [] };
const record = { id: "zzz", revision, location: "sub", url: "https://github.com/jensen-org/registry/releases/download/t/x.wasm", sha256: "b".repeat(64), abi: 14, cli: "0.27.2", wasi_sdk: "34", date: "2026-12-18" };

test("a record is found by id, commit and subfolder, and a moved pin is not found", () => {
  assert.equal(recordFor([record], buildable), record);
  assert.equal(recordFor([record], { ...buildable, source: { ...buildable.source, revision: "c".repeat(40) } }), undefined);
  assert.equal(recordFor([record], { ...buildable, source: { ...buildable.source, location: undefined } }), undefined);
});

test("a built entry is installable, tagged jensen-built and names the source and tools that made it", () => {
  const entry = builtEntry(record, buildable);
  assert.equal(entry.provenance, "jensen-built");
  assert.equal(entry.sha256, record.sha256);
  assert.deepEqual(entry.built, { repo: buildable.source.repo, revision, location: "sub", generate: true, cli: "0.27.2", wasi_sdk: "34", date: "2026-12-18" });
});

test("a grammar recorded as unbuildable is not pending, and a moved pin is pending again", () => {
  const known = [{ id: "zzz", revision, location: "sub", cause: "cpp_scanner" as const, detail: "x" }];
  assert.equal(isUnbuildable(known, buildable), true);
  assert.deepEqual(pendingOf([buildable], [], undefined, known), []);
  assert.deepEqual(pendingOf([{ ...buildable, source: { ...buildable.source, revision: "c".repeat(40) } }], [], undefined, known).length, 1);
});
