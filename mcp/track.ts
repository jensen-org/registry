import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import semver from "semver";
import { RAW_BASE, ROOT, conforming, loadEntries, purl, record, sha256 } from "../lib.ts";
import type { McpEntry } from "../types/mcp.ts";
import { MIN_RELEASE_AGE_DAYS, cutoff, npmLatest, pypiLatest, pypiPythonRequirement, requireNpmCooldown } from "../latest.ts";
import { mcpProblems } from "./checks.ts";
import { moveEach, type Pin } from "../keep.ts";
import type { Tracking } from "../interfaces/validation.ts";

type Package = NonNullable<McpEntry["package"]>;

async function latestVersion(pkg: Package) {
  const version = await (pkg.ecosystem === "npm" ? npmLatest(pkg.name) : pypiLatest(pkg.name));
  if (!version) throw new Error(`${pkg.name} has no stable ${pkg.ecosystem} release older than the cooldown`);
  return version;
}

async function pythonVersion(pkg: Package, version: string) {
  const requirement = await pypiPythonRequirement(pkg.name, version);
  const minimum = requirement && semver.minVersion(semver.validRange(requirement.replaceAll(/\s+/g, "").replaceAll(",", " ")) ?? "");
  if (!minimum) throw new Error(`${pkg.name} ${version} declares no usable requires_python (${requirement})`);
  return minimum.version;
}

function run(command: string, args: string[], options?: { cwd: string }) {
  const { GITHUB_TOKEN, GH_TOKEN, ...environment } = process.env;
  const result = spawnSync(command, args, { encoding: "utf8", env: environment, ...options });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr || result.error}`);
  }
  return result.stdout;
}

export const npmManifest = (name: string, version: string) =>
  `${JSON.stringify({ name: "jensen-mcp", private: true, dependencies: { [name]: version } }, null, 2)}\n`;

function lockNpm(pkg: Package, version: string, dir: string) {
  requireNpmCooldown(run("npm", ["--version"]).trim());
  writeFileSync(join(dir, "package.json"), npmManifest(pkg.name, version));
  run("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund", `--min-release-age=${MIN_RELEASE_AGE_DAYS}`], { cwd: dir });
  return "package-lock.json";
}

function lockPypi(pkg: Package, version: string, python: string, dir: string) {
  writeFileSync(join(dir, "requirements.in"), `${pkg.name}==${version}\n`);
  run(
    "uv",
    ["pip", "compile", "--generate-hashes", "--no-header", "--no-build", "--exclude-newer", cutoff().toISOString(), "--python-version", python, "-o", "requirements.txt", "requirements.in"],
    { cwd: dir },
  );
  return "requirements.txt";
}

const httpAuth = (entry: McpEntry) => ({
  ...(entry.headers?.length ? { headers: entry.headers } : {}),
  ...(entry.oauth ? { oauth: true } : {}),
});

async function trackMcp(entry: McpEntry) {
  const base = {
    id: entry.id,
    description: entry.description,
    ...(entry.provider ? { provider: entry.provider } : {}),
    ...(entry.license ? { license: entry.license } : {}),
    advised: entry.advised,
    ...(entry.tags?.length ? { tags: entry.tags } : {}),
    ...(entry.serves?.length ? { serves: entry.serves } : {}),
    transport: entry.transport,
  };
  const env = entry.env ?? [];
  if (entry.transport === "http") {
    return { ...base, url: entry.url, env, ...httpAuth(entry) };
  }
  const pkg = entry.package!;
  const version = await latestVersion(pkg);
  const lockName = pkg.ecosystem === "npm" ? "package-lock.json" : "requirements.txt";
  const lockPath = `mcp/locks/${entry.id}/${lockName}`;
  const dir = mkdtempSync(join(tmpdir(), `registry-${entry.id}-`));
  let lockSha;
  try {
    const produced = pkg.ecosystem === "npm" ? lockNpm(pkg, version, dir) : lockPypi(pkg, version, await pythonVersion(pkg, version), dir);
    mkdirSync(join(ROOT, "mcp/locks", entry.id), { recursive: true });
    copyFileSync(join(dir, produced), join(ROOT, lockPath));
    lockSha = sha256(readFileSync(join(ROOT, lockPath)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return {
    ...base,
    package: {
      ecosystem: pkg.ecosystem,
      name: pkg.name,
      version,
      purl: purl(pkg.ecosystem, pkg.name, version),
      bin: pkg.bin,
      ...(pkg.args?.length ? { args: pkg.args } : {}),
      lockfile: { path: lockPath, url: `${RAW_BASE}/main/${lockPath}`, sha256: lockSha },
    },
    env,
  };
}

export async function trackMcpServers({ check, problems, previous, kept }: Tracking & { previous: unknown[]; kept: string[] }) {
  const entries: { path: string; entry: McpEntry }[] = [];
  const pins: Pin<unknown>[] = [];
  for (const { path, entry: declared } of loadEntries("mcp")) {
    problems.push(...check("mcp", "mcpEntry")(declared, path));
    if (problems.length) continue;
    const entry = conforming("mcp/schema.json#mcpEntry", declared, path);
    entries.push({ path, entry });
    problems.push(...mcpProblems(entry, path));
    if (problems.length) continue;
    pins.push({ name: entry.id, previous: previous.find((held) => record(held, "index.yaml mcp").id === entry.id), next: () => trackMcp(entry) });
  }
  return { mcp: problems.length ? [] : await moveEach(pins, kept), entries };
}
