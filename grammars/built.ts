//! The ledger of wasm the registry CI built from a pinned commit, and the build and record steps that fill it.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defaultIo as integrityIo, publishedDigest } from "../integrity.ts";
import { ROOT, SCHEMA_VERSION, conforming, describeError, dumpLines, parseJson, pMap, readYaml, schemaHeader, sha256, shape, writeText } from "../lib.ts";
import type { Installable, Query, Record as BuiltRecord, UnbuildableFile } from "../types/grammars.ts";
import { releaseDigests } from "../tools/sources/fetch.ts";
import { WASM_DIR, buildGrammar, cliVersion, wasmName } from "./build.ts";
import type { IntegrityIo } from "../interfaces/integrity.ts";
import type { Buildable } from "../interfaces/grammars.ts";

export const BUILT_FILE = "grammars/built.yaml";
export const REGISTRY_REPO = "jensen-org/registry";
export const RESULT_PREFIX = "built-";
export const RELEASE_PATH = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\/([^/]+)$/;
const CONCURRENCY = 4;

type Toolchain = { cli: string; wasi_sdk: string };
type Unbuildable = UnbuildableFile["grammars"][number];
type Pinned = { id: string; source: { revision: string; location?: string | undefined } };

const text = { type: "string" } as const;
const shardShape = shape({
  properties: {
    cli: text,
    results: {
      elements: {
        properties: { id: text, revision: text },
        optionalProperties: { location: { type: "string", nullable: true }, file: text, sha256: text, abi: { type: "uint32" }, failed: text },
        additionalProperties: true,
      },
    },
  },
  additionalProperties: true,
});

export const loadLedger = (): BuiltRecord[] => (existsSync(join(ROOT, BUILT_FILE)) ? conforming("grammars/schema.json#builtFile", readYaml(BUILT_FILE), BUILT_FILE).grammars : []);

export const recordFor = <Entry extends Pick<BuiltRecord, "id" | "revision" | "location" | "cli" | "wasi_sdk">>(ledger: Entry[], entry: Pinned, toolchain?: Toolchain) =>
  ledger.find(
    (record) =>
      record.id === entry.id &&
      record.revision === entry.source.revision &&
      (record.location ?? "") === (entry.source.location ?? "") &&
      (!toolchain || (record.cli === toolchain.cli && record.wasi_sdk === toolchain.wasi_sdk)),
  );

export const UNBUILDABLE_FILE = "grammars/unbuildable.yaml";
export const loadUnbuildable = (): Unbuildable[] => (existsSync(join(ROOT, UNBUILDABLE_FILE)) ? conforming("grammars/schema.json#unbuildableFile", readYaml(UNBUILDABLE_FILE), UNBUILDABLE_FILE).grammars : []);

export const isUnbuildable = (unbuildable: Pick<Unbuildable, "id" | "revision" | "location">[], entry: Pinned) =>
  unbuildable.some((known) => known.id === entry.id && known.revision === entry.source.revision && (known.location ?? "") === (entry.source.location ?? ""));

export const pendingOf = <Entry extends Pinned>(pins: Entry[], ledger: BuiltRecord[], toolchain?: Toolchain, unbuildable: Parameters<typeof isUnbuildable>[0] = []) => pins.filter((entry) => !recordFor(ledger, entry, toolchain) && !isUnbuildable(unbuildable, entry));

export function shardsOf(pending: { id: string }[], count: number) {
  const shards = Array.from({ length: Math.min(count, pending.length) }, (): string[] => []);
  [...pending].sort((a, b) => (a.id < b.id ? -1 : 1)).forEach((entry, index) => shards[index % shards.length]!.push(entry.id));
  return shards;
}

export function builtEntry(record: BuiltRecord, buildable: Buildable & { queries: Query[] }): Installable {
  const { repo, revision, location, generate } = buildable.source;
  return {
    id: buildable.id,
    version: revision,
    url: record.url,
    sha256: record.sha256,
    provenance: "jensen-built",
    abi: record.abi,
    built: { repo, revision, ...(location ? { location } : {}), ...(generate ? { generate: true as const } : {}), cli: record.cli, wasi_sdk: record.wasi_sdk, date: record.date },
    queries: buildable.queries,
  };
}

export async function buildPending({ entries, shard, build = buildGrammar, log = console.log }: { entries: Buildable[]; shard: string; build?: typeof buildGrammar; log?: (line: string) => void }) {
  mkdirSync(join(ROOT, WASM_DIR), { recursive: true });
  const failures: { id: string; revision: string; failed: string }[] = [];
  const built = await pMap(
    entries,
    async (entry) => {
      try {
        const built = await build({ entry });
        writeFileSync(join(ROOT, WASM_DIR, wasmName(entry)), built.bytes);
        log(`built ${entry.id} ${entry.source.revision.slice(0, 12)} abi ${built.abi}`);
        return { id: entry.id, revision: entry.source.revision, location: entry.source.location ?? null, file: wasmName(entry), sha256: built.sha256, abi: built.abi };
      } catch (error) {
        const reason = describeError(error);
        log(`failed ${entry.id}: ${reason}`);
        failures.push({ id: entry.id, revision: entry.source.revision, failed: reason.split("\n")[0]! });
        return null;
      }
    },
    { concurrency: CONCURRENCY },
  );
  const results = [...built.filter((result) => result !== null), ...failures];
  writeFileSync(join(ROOT, WASM_DIR, `${RESULT_PREFIX}${shard}.json`), JSON.stringify({ cli: cliVersion(), results }, null, 2));
  if (failures.length) throw new Error(`${failures.length} grammars failed to build:\n${failures.map((failure) => `${failure.id}: ${failure.failed}`).join("\n")}`);
  return results;
}

export function shardResults() {
  const files = readdirSync(join(ROOT, WASM_DIR)).filter((name) => name.startsWith(RESULT_PREFIX) && name.endsWith(".json")).sort();
  if (!files.length) throw new Error(`${WASM_DIR} holds no ${RESULT_PREFIX}*.json, so nothing was built`);
  const shards = files.map((name) => shardShape(parseJson(readFileSync(join(ROOT, WASM_DIR, name), "utf8")), name));
  const versions = new Set(shards.map((shard) => shard.cli));
  if (versions.size > 1) throw new Error(`the shards built with different tree-sitter versions: ${[...versions].join(", ")}`);
  return { cli: shards[0]!.cli, results: shards.flatMap((shard) => shard.results) };
}

export async function verifyBuilt({ ledger, digests = releaseDigests }: { ledger: Pick<BuiltRecord, "id" | "url" | "sha256">[]; digests?: typeof releaseDigests }) {
  const problems: string[] = [];
  const tags = new Set<string>();
  for (const record of ledger) {
    const [, repo, tag, name] = RELEASE_PATH.exec(record.url) ?? [];
    if (!repo || repo !== REGISTRY_REPO) {
      problems.push(`${BUILT_FILE}: ${record.id} points at ${record.url}, which is not an asset of a ${REGISTRY_REPO} release`);
      continue;
    }
    const published = (await digests(repo, tag!)).get(name!);
    if (!published) problems.push(`${BUILT_FILE}: ${record.id} points at ${name} of release ${tag}, which GitHub does not list with a digest`);
    else if (published !== record.sha256) problems.push(`${BUILT_FILE}: ${record.id} records ${record.sha256} and GitHub publishes ${published} for ${name} of ${tag}`);
    else tags.add(tag!);
  }
  return { problems, tags: [...tags].sort() };
}

export async function recordBuilt({ tag, env, io = integrityIo, today = () => new Date().toISOString().slice(0, 10), log = console.log }: { tag: string; env: NodeJS.ProcessEnv; io?: IntegrityIo; today?: () => string; log?: (line: string) => void }) {
  const { cli, results } = shardResults();
  const ledger = loadLedger();
  for (const result of results.filter((candidate) => !candidate.failed)) {
    const bytes = readFileSync(join(ROOT, WASM_DIR, result.file!));
    if (sha256(bytes) !== result.sha256) throw new Error(`${result.file} changed between the build and the record step`);
    const published = await publishedDigest({ repo: REGISTRY_REPO, tag, name: result.file!, bytes, io });
    if (published?.provenance !== "github-digest") throw new Error(`${result.file} of ${REGISTRY_REPO} ${tag} carries no digest GitHub published, so it is not recorded`);
    ledger.push({ id: result.id, revision: result.revision, ...(result.location ? { location: result.location } : {}), url: `https://github.com/${REGISTRY_REPO}/releases/download/${tag}/${result.file}`, sha256: result.sha256!, abi: result.abi!, cli, wasi_sdk: env.WASI_SDK_VERSION!, date: today() });
  }
  writeText(BUILT_FILE, schemaHeader("grammars", "builtFile") + dumpLines({ schema_version: SCHEMA_VERSION, grammars: ledger.sort((a, b) => (a.id + a.revision < b.id + b.revision ? -1 : 1)) }, "grammars"));
  const failed = results.filter((candidate) => candidate.failed);
  log(`${results.length - failed.length} grammars recorded, ${failed.length} failed`);
  return failed;
}
