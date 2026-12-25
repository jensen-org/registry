import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RAW_BASE, ROOT, conforming, loadEntries, record, sha256, shape, type Validation } from "../lib.ts";
import { mcpProblems } from "./checks.ts";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const serversShape = shape({
  elements: {
    properties: { id: text },
    optionalProperties: { package: { optionalProperties: { ecosystem: text, name: text, lockfile: { optionalProperties: { path: text, url: text, sha256: text }, ...open } }, ...open } },
    ...open,
  },
});
const sourceShape = shape({ properties: { id: text }, optionalProperties: { package: { optionalProperties: { ecosystem: text, name: text }, ...open } }, ...open });

export function validateMcp({ check, index, problems, same }: Validation) {
  const fail = (message: string) => problems.push(message);
  const entries = loadEntries("mcp").map(({ path, entry }) => ({ path, entry: sourceShape(entry, path), raw: entry }));
  for (const { path, entry, raw } of entries) {
    const found = check("mcp", "mcpEntry")(raw, path);
    problems.push(...found);
    if (!found.length) problems.push(...mcpProblems(conforming("mcp/schema.json#mcpEntry", raw, path), path));
    if (path !== `mcp/${entry.id}.yaml`) fail(`${path}: the file name must be the id`);
  }
  const servers = serversShape(index.mcp ?? [], "index.yaml mcp");
  for (const server of servers) {
    problems.push(...check("mcp", "indexMcp")(server, `index.yaml mcp/${server.id}`));
    const found = entries.find(({ entry }) => entry.id === server.id);
    if (!found) {
      fail(`index.yaml: mcp server ${server.id} has no entry file`);
      continue;
    }
    const source = found.entry;
    const declared = record(found.raw, found.path);
    const listed: Record<string, unknown> = server;
    for (const key of ["transport", "advised", "description", "url", "env", "headers", "oauth", "serves"]) {
      const empty = key === "env" ? [] : undefined;
      same(`index.yaml mcp ${server.id} ${key}`, listed[key] ?? empty, declared[key] ?? empty);
    }
    if (server.package) {
      if (server.package.ecosystem !== source.package?.ecosystem || server.package.name !== source.package?.name) {
        fail(`index.yaml: mcp ${server.id} package differs from its entry file`);
      }
      const lockfile = server.package.lockfile!;
      const expectedPath = `mcp/locks/${server.id}/${server.package.ecosystem === "npm" ? "package-lock.json" : "requirements.txt"}`;
      if (lockfile.path !== expectedPath) fail(`index.yaml: mcp ${server.id} lockfile path must be ${expectedPath}`);
      if (lockfile.url !== `${RAW_BASE}/main/${expectedPath}`) fail(`index.yaml: mcp ${server.id} lockfile url must be the registry's own ${expectedPath}`);
      const lockPath = join(ROOT, expectedPath);
      if (!existsSync(lockPath)) fail(`index.yaml: mcp ${server.id} lockfile ${expectedPath} is missing`);
      else if (sha256(readFileSync(lockPath)) !== lockfile.sha256) fail(`index.yaml: mcp ${server.id} lockfile hash does not match`);
    }
  }
  for (const { entry } of entries) {
    if (!servers.some((server) => server.id === entry.id)) fail(`index.yaml: missing mcp server ${entry.id}, run npm run track`);
  }
}
