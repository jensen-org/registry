import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { RAW_BASE, ROOT, conforming, loadEntries, record, sha256, shape, thrown, type Validation } from "../lib.ts";
import { integrationProblems, serverShape, serving, servesProblems } from "./checks.ts";
import { canonicalSvg, checkCanonicalBytes, simpleIcons } from "./icons.ts";

const ICONS = "integrations/icons";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const itemsShape = shape({ elements: { properties: {}, ...open } });
const iconShape = shape({ properties: { path: text }, optionalProperties: { hex: text, source: text, sha256: text, url: text, size: {} }, ...open });
const sourceShape = shape({ properties: { id: text }, optionalProperties: { icon: { optionalProperties: { simple_icons: text, hex: text }, ...open }, default_mcp: text }, ...open });

export function validateIntegrations({ check, index, problems, same, mcpEntries }: Validation & { mcpEntries: { path: string; entry: unknown }[] }) {
  const fail = (message: string) => problems.push(message);
  const entries = loadEntries("integrations").map(({ path, entry }) => ({ path, entry: sourceShape(entry, path), raw: entry }));
  const servers = mcpEntries.map(({ path, entry }) => ({ path, entry: serverShape(entry, path) }));
  problems.push(...servesProblems(servers, new Set(entries.map(({ entry }) => entry.id))));
  for (const { path, entry, raw } of entries) {
    const found = check("integrations", "integrationEntry")(raw, path);
    problems.push(...found);
    if (!found.length) problems.push(...integrationProblems(conforming("integrations/schema.json#integrationEntry", raw, path), path, servers));
    if (path !== `integrations/${entry.id}.yaml`) fail(`${path}: the file name must be the id`);
  }
  for (const name of readdirSync(join(ROOT, "integrations"))) {
    if (name !== "icons" && !name.endsWith(".yaml") && !name.endsWith(".ts") && name !== "schema.json") {
      fail(`integrations/${name}: not an entry, an asset or code of this folder`);
    }
  }

  const icons = simpleIcons();
  const used = new Set<string>();
  const items = itemsShape(index.integrations ?? [], "index.yaml integrations");
  for (const item of items) {
    problems.push(...check("integrations", "indexIntegration")(item, `index.yaml integrations/${String(item.id)}`));
    const found = entries.find(({ entry }) => entry.id === item.id);
    const id = String(item.id);
    if (!found) {
      fail(`index.yaml: integration ${id} has no entry file`);
      continue;
    }
    const source = found.entry;
    const declared = record(found.raw, found.path);
    for (const key of ["name", "description", "category", "advised", "default_on", "default_mcp", "provider", "hosts", "native", "auth", "requests", "commands"]) {
      same(`index.yaml integration ${id} ${key}`, item[key], declared[key]);
    }
    same(
      `index.yaml integration ${id} mcp`,
      item.mcp,
      serving(source.id, servers)
        .map((server) => ({ id: server.id, default: server.id === source.default_mcp }))
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
    );
    same(`index.yaml integration ${id} permissions`, item.permissions, declared.permissions ?? []);

    const icon = iconShape(item.icon, `index.yaml integrations/${id} icon`);
    const expectedPath = `${ICONS}/${source.icon!.simple_icons ?? source.id}.svg`;
    if (icon.path !== expectedPath) fail(`index.yaml: integration ${id} icon path must be ${expectedPath}`);
    used.add(icon.path);
    if (!existsSync(join(ROOT, icon.path))) {
      fail(`index.yaml: integration ${id} icon ${icon.path} is missing`);
      continue;
    }
    const bytes = readFileSync(join(ROOT, icon.path));
    try {
      checkCanonicalBytes(bytes);
      if (source.icon!.simple_icons) {
        const upstream = icons.resolve(source.icon!.simple_icons);
        if (bytes.toString("utf8") !== canonicalSvg(upstream.d)) fail(`${icon.path} does not match simple-icons ${icons.version}`);
        if (icon.hex !== upstream.hex) fail(`index.yaml: integration ${id} icon color does not match simple-icons`);
        if (icon.source !== `simple-icons@${icons.version}`) fail(`index.yaml: integration ${id} icon source is stale, run npm run track`);
      } else if (icon.hex !== source.icon!.hex) {
        fail(`index.yaml: integration ${id} icon color differs from its entry`);
      }
    } catch (error) {
      fail(`${icon.path}: ${thrown(error).message}`);
    }
    if (sha256(bytes) !== icon.sha256 || bytes.length !== icon.size) fail(`index.yaml: integration ${id} icon hash or size does not match`);
    if (icon.url !== `${RAW_BASE}/main/${icon.path}`) fail(`index.yaml: integration ${id} icon url is not the registry's own`);
  }
  for (const { entry } of entries) {
    if (!items.some((item) => item.id === entry.id)) fail(`index.yaml: missing integration ${entry.id}, run npm run track`);
  }
  if (existsSync(join(ROOT, ICONS))) {
    for (const name of readdirSync(join(ROOT, ICONS))) {
      if (!used.has(`${ICONS}/${name}`)) fail(`${ICONS}/${name}: no integration uses this icon`);
    }
  }
}
