import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RESOURCES, buildBundles } from "./bundle.mjs";
import { ROOT } from "./lib.mjs";

export const SEPARATOR = "~";
export const ROOTS_DIR = "tuf/roots";

export const TARGET = "checksums.txt";

export const targetName = (path) => path.split("/").join(SEPARATOR);

export const targetPaths = () => [TARGET];

export function tufProblems() {
  const problems = [];
  const listed = new Set(
    buildBundles()
      .get(TARGET)
      .toString()
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split("  ")[1]),
  );
  for (const resource of RESOURCES) if (!listed.has(`${resource}.json.zip`)) problems.push(`${TARGET} does not list ${resource}.json.zip, so the signed target would not vouch for it`);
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
  writeFileSync(join(outdir, TARGET), buildBundles().get(TARGET));
  return 1;
}
