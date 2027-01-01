//! Runs Cisco skill-scanner on one skill and returns its serious findings.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { parseJson, shape } from "../lib.ts";

const SCANNER = ["--exclude-newer", "2026-12-24T00:00:00Z", "--no-build", "--from", "cisco-ai-skill-scanner==2.3.4", "skill-scanner"];
const SERIOUS = new Set(["CRITICAL", "HIGH"]);
const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const reportShape = shape({
  properties: { results: { elements: { properties: { skill_path: text, findings: { elements: { properties: { severity: text, rule_id: text }, optionalProperties: { file_path: { type: "string", nullable: true }, snippet: { type: "string", nullable: true } }, ...open } } }, ...open } } },
  ...open,
});

export type Files = { path: string; bytes: Uint8Array }[];
export type Scan = (files: Files) => Promise<string[]>;

export const scanSkill: Scan = async (files) => {
  const stage = await mkdtemp(join(tmpdir(), "skill-scan-"));
  try {
    for (const file of files) {
      const target = join(stage, "skills", "skill", file.path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.bytes);
    }
    const report = join(stage, "report.json");
    await promisify(execFile)("uvx", [...SCANNER, "scan-all", join(stage, "skills"), "--recursive", "--format", "json", "--output", report], {
      cwd: stage,
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
      maxBuffer: 16 * 1024 * 1024,
    });
    const { results } = reportShape(parseJson(await readFile(report, "utf8")), "skill-scanner report");
    if (!results.length) throw new Error("the security scanner returned no result");
    return results.flatMap((result) => result.findings.filter((finding) => SERIOUS.has(finding.severity)).map((finding) => `${finding.severity} ${finding.rule_id} in ${finding.file_path ?? "?"}: ${(finding.snippet ?? "").slice(0, 120)}`));
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
};
