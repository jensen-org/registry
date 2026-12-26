import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RAW_BASE, ROOT, conformingAll, entryRows, listOf, record, sha256 } from "../lib.ts";
import { mcpProblems } from "./checks.ts";
import type { Validation } from "../interfaces/validation.ts";

export function validateMcp({ index, problems, same }: Validation) {
  const fail = (message: string) => problems.push(message);
  const rows = entryRows("mcp");
  const entries = conformingAll("mcp/schema.json#mcpEntry", rows, problems);
  const servers = conformingAll("mcp/schema.json#indexMcp", listOf(index.mcp ?? [], "index.yaml mcp"), problems);
  if (!entries || !servers) return;
  for (const [at, entry] of entries.entries()) {
    const path = rows[at]!.label;
    problems.push(...mcpProblems(entry, path));
    if (path !== `mcp/${entry.id}.yaml`) fail(`${path}: the file name must be the id`);
  }
  for (const server of servers) {
    const source = entries.find((entry) => entry.id === server.id);
    if (!source) {
      fail(`index.yaml: mcp server ${server.id} has no entry file`);
      continue;
    }
    const declared = record(source, server.id);
    const listed = record(server, server.id);
    for (const key of ["transport", "advised", "description", "url", "env", "headers", "oauth", "serves"]) {
      const empty = key === "env" ? [] : undefined;
      same(`index.yaml mcp ${server.id} ${key}`, listed[key] ?? empty, declared[key] ?? empty);
    }
    if (server.package) {
      if (server.package.ecosystem !== source.package?.ecosystem || server.package.name !== source.package?.name) {
        fail(`index.yaml: mcp ${server.id} package differs from its entry file`);
      }
      const { lockfile } = server.package;
      const expectedPath = `mcp/locks/${server.id}/${server.package.ecosystem === "npm" ? "package-lock.json" : "requirements.txt"}`;
      if (lockfile.path !== expectedPath) fail(`index.yaml: mcp ${server.id} lockfile path must be ${expectedPath}`);
      if (lockfile.url !== `${RAW_BASE}/main/${expectedPath}`) fail(`index.yaml: mcp ${server.id} lockfile url must be the registry's own ${expectedPath}`);
      const lockPath = join(ROOT, expectedPath);
      if (!existsSync(lockPath)) fail(`index.yaml: mcp ${server.id} lockfile ${expectedPath} is missing`);
      else if (sha256(readFileSync(lockPath)) !== lockfile.sha256) fail(`index.yaml: mcp ${server.id} lockfile hash does not match`);
    }
  }
  for (const entry of entries) {
    if (!servers.some((server) => server.id === entry.id)) fail(`index.yaml: missing mcp server ${entry.id}, run npm run track`);
  }
}
