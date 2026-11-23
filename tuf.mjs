import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { ROOT, checksummed } from "./lib.mjs";
import { SPARSE_DIR } from "./sparse.mjs";

export const SEPARATOR = "~";
export const ROOTS_DIR = "tuf/roots";

const walk = (folder) =>
  readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(`${folder}/${entry.name}`) : [`${folder}/${entry.name}`],
  );

export const targetName = (path) => path.split("/").join(SEPARATOR);

export function targetPaths() {
  const paths = new Set([...checksummed(), ...(existsSync(join(ROOT, SPARSE_DIR)) ? walk(SPARSE_DIR) : [])]);
  return [...paths].sort();
}

export function tufProblems() {
  const problems = [];
  const names = new Map();
  for (const path of targetPaths()) {
    if (path.includes(SEPARATOR)) problems.push(`${path} contains ${SEPARATOR}, which names a path separator in a signed target`);
    if (!existsSync(join(ROOT, path))) problems.push(`${path} is a signed target and does not exist`);
    const name = targetName(path);
    if (names.has(name)) problems.push(`${path} and ${names.get(name)} would share the signed target name ${name}`);
    names.set(name, path);
  }
  const roots = existsSync(join(ROOT, ROOTS_DIR)) ? readdirSync(join(ROOT, ROOTS_DIR)).sort() : [];
  if (!roots.length) problems.push(`${ROOTS_DIR} holds no root.json, the trust anchor of the signed metadata`);
  roots.forEach((file, index) => {
    if (file !== `${index + 1}.root.json`) problems.push(`${ROOTS_DIR}/${file} breaks the chain of root versions, expected ${index + 1}.root.json`);
  });
  return problems;
}

export function stageTargets(outdir) {
  const problems = tufProblems();
  if (problems.length) throw new Error(problems.join("\n"));
  if (existsSync(outdir) && readdirSync(outdir).length) throw new Error(`${outdir} is not empty`);
  mkdirSync(outdir, { recursive: true });
  const paths = targetPaths();
  for (const path of paths) {
    const destination = join(outdir, targetName(path));
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(ROOT, path), destination);
  }
  return paths.length;
}
