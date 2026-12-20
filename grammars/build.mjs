//! Builds the wasm of a buildable grammar from its pinned commit with the tree-sitter CLI, in the registry CI, and records what it built.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { gunzipSync } from "fflate";
import { Language, LANGUAGE_VERSION, MIN_COMPATIBLE_VERSION, Parser } from "web-tree-sitter";
import pLimit from "p-limit";
import { sha256 } from "../lib.mjs";
import { untar } from "../tools/sources/fetch.mjs";
import { archiveUrl } from "./hosts.mjs";
import { archiveBytes } from "./queries.mjs";

export const WASM_DIR = "dist/grammars";
export const wasmName = (entry) => `tree-sitter-${entry.id}-${entry.source.revision.slice(0, 12)}.wasm`;

export function writeTree(files, dir) {
  for (const [name, bytes] of files) {
    const target = normalize(join(dir, name));
    if (isAbsolute(name) || !target.startsWith(dir + sep)) throw new Error(`the source archive holds ${name}, which leaves its folder`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
}

export function cliVersion(cli = "tree-sitter") {
  return /\d+\.\d+\.\d+/.exec(execFileSync(cli, ["--version"], { encoding: "utf8" }))[0];
}

const oneLoadAtATime = pLimit(1);

export const abiOf = (bytes) =>
  oneLoadAtATime(async () => {
    await Parser.init();
    const language = await Language.load(bytes);
    const { abiVersion } = language;
    language.delete?.();
    return abiVersion;
  });

export async function buildGrammar({ entry, cli = "tree-sitter", work = tmpdir() }) {
  const dir = mkdtempSync(join(work, `grammar-${entry.id}-`));
  try {
    writeTree(await untar(gunzipSync(await archiveBytes(archiveUrl(entry.source.repo, entry.source.revision)))), dir);
    const folder = entry.source.location ? join(dir, entry.source.location) : dir;
    if (entry.source.generate) execFileSync(cli, ["generate"], { cwd: folder, stdio: "inherit" });
    const out = join(dir, wasmName(entry));
    execFileSync(cli, ["build", "--wasm", "-o", out, folder], { stdio: "inherit" });
    const bytes = readFileSync(out);
    const abiVersion = await abiOf(bytes);
    if (abiVersion < MIN_COMPATIBLE_VERSION || abiVersion > LANGUAGE_VERSION) throw new Error(`${entry.id} builds as tree-sitter abi ${abiVersion}, outside ${MIN_COMPATIBLE_VERSION} to ${LANGUAGE_VERSION}`);
    return { bytes, sha256: sha256(bytes), abi: abiVersion };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
