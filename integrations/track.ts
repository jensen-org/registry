import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RAW_BASE, ROOT, conforming, loadEntries, record, sha256, thrown } from "../lib.ts";
import type { IntegrationEntry } from "../types/integrations.ts";
import type { McpEntry } from "../types/mcp.ts";
import { integrationProblems, serving, servesProblems, skillProblems } from "./checks.ts";
import { canonicalSvg, fromCanonical, simpleIcons } from "./icons.ts";
import type { Tracking } from "../interfaces/validation.ts";

const ICONS = "integrations/icons";

type Icons = ReturnType<typeof simpleIcons>;
type Servers = { path: string; entry: McpEntry }[];

function iconFor(entry: IntegrationEntry, icons: Icons) {
  if (entry.icon.simple_icons) {
    const slug = entry.icon.simple_icons;
    const { d, hex } = icons.resolve(slug);
    return { source: `simple-icons@${icons.version}`, path: `${ICONS}/${slug}.svg`, svg: canonicalSvg(d), hex };
  }
  const path = `${ICONS}/${entry.id}.svg`;
  if (!existsSync(join(ROOT, path))) throw new Error(`a local icon needs ${path}`);
  const svg = canonicalSvg(fromCanonical(readFileSync(join(ROOT, path), "utf8")));
  return { source: "local", path, svg, hex: entry.icon.hex };
}

function trackIntegration(entry: IntegrationEntry, mcpEntries: Servers, icons: Icons, written: Map<string, string>) {
  const icon = iconFor(entry, icons);
  if (written.has(icon.path) && written.get(icon.path) !== icon.svg) {
    throw new Error(`${icon.path} is claimed by two different icons`);
  }
  written.set(icon.path, icon.svg);
  const bytes = Buffer.from(icon.svg);
  mkdirSync(join(ROOT, ICONS), { recursive: true });
  writeFileSync(join(ROOT, icon.path), bytes);
  const servers = serving(entry.id, mcpEntries)
    .map((server) => ({ id: server.id, default: server.id === entry.default_mcp }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    ...(entry.provider ? { provider: entry.provider } : {}),
    advised: entry.advised,
    ...(entry.default_on ? { default_on: true } : {}),
    ...(entry.tags?.length ? { tags: entry.tags } : {}),
    category: entry.category,
    ...(entry.hosts?.length ? { hosts: entry.hosts } : {}),
    ...(entry.native ? { native: entry.native } : {}),
    auth: entry.auth,
    ...(entry.default_mcp ? { default_mcp: entry.default_mcp } : {}),
    mcp: servers,
    ...(entry.skills?.length ? { skills: entry.skills } : {}),
    permissions: entry.permissions ?? [],
    ...(entry.requests?.length ? { requests: entry.requests } : {}),
    ...(entry.commands ? { commands: entry.commands } : {}),
    icon: {
      source: icon.source,
      path: icon.path,
      url: `${RAW_BASE}/main/${icon.path}`,
      sha256: sha256(bytes),
      size: bytes.length,
      hex: icon.hex,
    },
  };
}

function removeOrphanIcons(kept: Map<string, string>) {
  if (!existsSync(join(ROOT, ICONS))) return;
  for (const name of readdirSync(join(ROOT, ICONS))) {
    if (!kept.has(`${ICONS}/${name}`)) rmSync(join(ROOT, ICONS, name), { recursive: true });
  }
}

export function trackIntegrations({ check, problems, mcpEntries }: Tracking & { mcpEntries: Servers }) {
  const entries = loadEntries("integrations");
  const idOf = ({ path, entry }: { path: string; entry: unknown }) => String(record(entry, path).id);
  const skillIds = new Set(loadEntries("skills").map(idOf));
  problems.push(...servesProblems(mcpEntries, new Set(entries.map(idOf))));
  const icons = simpleIcons();
  const written = new Map<string, string>();
  const integrations: ReturnType<typeof trackIntegration>[] = [];
  for (const { path, entry: declared } of entries) {
    problems.push(...check("integrations", "integrationEntry")(declared, path));
    if (problems.length) continue;
    const entry = conforming("integrations/schema.json#integrationEntry", declared, path);
    problems.push(...integrationProblems(entry, path, mcpEntries), ...skillProblems(entry, path, skillIds));
    if (problems.length) continue;
    try {
      integrations.push(trackIntegration(entry, mcpEntries, icons, written));
    } catch (error) {
      problems.push(`${path}: ${thrown(error).message}`);
    }
  }
  if (!problems.length) removeOrphanIcons(written);
  return integrations;
}
