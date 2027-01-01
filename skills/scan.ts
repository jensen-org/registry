//! Runs Cisco skill-scanner on skill folders and returns the serious findings of each.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { parseJson, shape } from "../lib.ts";

const SCANNER = "cisco-ai-skill-scanner==2.3.4";
const SERIOUS = new Set(["CRITICAL", "HIGH"]);
const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const reportShape = shape({
  properties: { results: { elements: { properties: { skill_path: text, findings: { elements: { properties: { severity: text, rule_id: text }, optionalProperties: { file_path: { type: "string", nullable: true }, snippet: { type: "string", nullable: true } }, ...open } } }, ...open } } },
  ...open,
});

export type Files = { path: string; bytes: Uint8Array }[];
export type Scan = (skills: Map<string, Files>) => Promise<Map<string, string[]>>;

export const scanSkills: Scan = async (skills) => {
  if (!skills.size) return new Map();
  const stage = await mkdtemp(join(tmpdir(), "skill-scan-"));
  try {
    for (const [id, files] of skills) {
      for (const file of files) {
        const target = join(stage, "skills", id, file.path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, file.bytes);
      }
    }
    const report = join(stage, "report.json");
    await promisify(execFile)("uvx", ["--from", SCANNER, "skill-scanner", "scan-all", join(stage, "skills"), "--recursive", "--format", "json", "--output", report], {
      cwd: stage,
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
      maxBuffer: 16 * 1024 * 1024,
    });
    const { results } = reportShape(parseJson(await readFile(report, "utf8")), "skill-scanner report");
    return new Map(
      results.map((result) => [
        result.skill_path.split("/").pop()!,
        result.findings.filter((finding) => SERIOUS.has(finding.severity)).map((finding) => `${finding.severity} ${finding.rule_id} in ${finding.file_path ?? "?"}: ${(finding.snippet ?? "").replaceAll(/\s+/g, " ").slice(0, 120)}`),
      ]),
    );
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
};
