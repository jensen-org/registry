//! The ledger of wasm the registry CI built from a pinned commit, and the build and record steps that fill it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pMap from "p-map";
import { defaultIo as integrityIo, publishedDigest } from "../integrity.mjs";
import { ROOT, SCHEMA_VERSION, dump, readYaml, schemaHeader, sha256, writeText } from "../lib.mjs";
import { WASM_DIR, buildGrammar, cliVersion, wasmName } from "./build.mjs";

export const BUILT_FILE = "grammars/built.yaml";
export const REGISTRY_REPO = "jensen-org/registry";
export const RESULT_FILE = `${WASM_DIR}/built.json`;
const CONCURRENCY = 4;

export const loadLedger = () => (existsSync(join(ROOT, BUILT_FILE)) ? (readYaml(BUILT_FILE).grammars ?? []) : []);

export const recordFor = (ledger, entry) => ledger.find((record) => record.id === entry.id && record.revision === entry.source.revision && (record.location ?? "") === (entry.source.location ?? ""));

export function builtEntry(record, buildable) {
  const { repo, revision, location, generate } = buildable.source;
  return {
    id: buildable.id,
    version: revision,
    url: record.url,
    sha256: record.sha256,
    provenance: "jensen-built",
    abi: record.abi,
    built: { repo, revision, ...(location ? { location } : {}), ...(generate ? { generate: true } : {}), cli: record.cli, wasi_sdk: record.wasi_sdk, date: record.date },
    queries: buildable.queries,
  };
}

export async function buildPending({ buildable, build = buildGrammar, log = console.log }) {
  const pending = buildable.filter((entry) => !recordFor(loadLedger(), entry));
  mkdirSync(join(ROOT, WASM_DIR), { recursive: true });
  const failures = [];
  const built = await pMap(
    pending,
    async (entry) => {
      try {
        const built = await build({ entry });
        writeFileSync(join(ROOT, WASM_DIR, wasmName(entry)), built.bytes);
        log(`built ${entry.id} ${entry.source.revision.slice(0, 12)} abi ${built.abi}`);
        return { id: entry.id, revision: entry.source.revision, location: entry.source.location ?? null, file: wasmName(entry), sha256: built.sha256, abi: built.abi };
      } catch (error) {
        log(`failed ${entry.id}: ${error.message}`);
        failures.push({ id: entry.id, revision: entry.source.revision, failed: String(error.message).split("\n")[0] });
        return null;
      }
    },
    { concurrency: CONCURRENCY },
  );
  const results = [...built.filter(Boolean), ...failures];
  writeFileSync(join(ROOT, RESULT_FILE), JSON.stringify({ cli: cliVersion(), results }, null, 2));
  return results;
}

export async function recordBuilt({ tag, env, io = integrityIo, today = () => new Date().toISOString().slice(0, 10), log = console.log }) {
  const { cli, results } = JSON.parse(readFileSync(join(ROOT, RESULT_FILE), "utf8"));
  const ledger = loadLedger();
  for (const result of results.filter((candidate) => !candidate.failed)) {
    const bytes = readFileSync(join(ROOT, WASM_DIR, result.file));
    if (sha256(bytes) !== result.sha256) throw new Error(`${result.file} changed between the build and the record step`);
    const published = await publishedDigest({ repo: REGISTRY_REPO, tag, name: result.file, bytes, io });
    if (published?.provenance !== "github-digest") throw new Error(`${result.file} of ${REGISTRY_REPO} ${tag} carries no digest GitHub published, so it is not recorded`);
    ledger.push({ id: result.id, revision: result.revision, ...(result.location ? { location: result.location } : {}), url: `https://github.com/${REGISTRY_REPO}/releases/download/${tag}/${result.file}`, sha256: result.sha256, abi: result.abi, cli, wasi_sdk: env.WASI_SDK_VERSION, date: today() });
  }
  writeText(BUILT_FILE, schemaHeader("grammars", "builtFile") + dump({ schema_version: SCHEMA_VERSION, grammars: ledger.sort((a, b) => (a.id + a.revision < b.id + b.revision ? -1 : 1)) }));
  const failed = results.filter((candidate) => candidate.failed);
  log(`${results.length - failed.length} grammars recorded, ${failed.length} failed`);
  return failed;
}
