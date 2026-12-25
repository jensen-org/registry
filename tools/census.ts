//! Counts what a generated catalog ships and compares it with the published one, so a run prints its own trend and stops on a large loss.
import { unzipSync } from "fflate";
import { getBytes, parseJson, shape } from "../lib.ts";

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const unavailable = { elements: { properties: { cause: text }, ...open } } as const;
const tools = { elements: { properties: { id: text }, optionalProperties: { runnable: { type: "boolean" }, package: text, unavailable }, ...open } } as const;
const publishedShape = shape({
  properties: {
    data: {
      properties: {
        servers: { properties: { servers: tools }, ...open },
        formatters: { properties: { formatters: tools }, ...open },
        linters: { properties: { linters: tools }, ...open },
        debuggers: { properties: { debuggers: tools }, ...open },
        packages: { properties: { packages: { elements: { optionalProperties: { unavailable }, ...open } } }, ...open },
        filetypes: { properties: { filetypes: { elements: { properties: { id: text }, optionalProperties: { grammar: text, servers: { elements: text } }, ...open } } }, ...open },
      },
      ...open,
    },
  },
  ...open,
});

type Unavailable = { cause: string }[];
type Tool = { id: string; runnable?: boolean | undefined; package?: string | undefined; unavailable?: Unavailable | undefined };
type Language = { id: string; grammar?: string | undefined; servers?: string[] | undefined };
export type Catalog = { servers: Tool[]; formatters: Tool[]; linters: Tool[]; debuggers: Tool[]; packages: { unavailable?: Unavailable | undefined }[]; filetypes: Language[] };

export const KINDS = ["servers", "formatters", "linters", "debuggers"] as const;
export const PUBLISHED_TOOLS = "https://github.com/jensen-org/registry/releases/latest/download/tools.json.zip";
export const MOST_LOST_PER_KIND = 5;
export const MOST_LOST_SHARE = 0.05;

const runnableIds = (entries: Tool[]) => new Set(entries.filter((entry) => entry.runnable !== false).map((entry) => entry.id));

export function languageTiers({ filetypes, servers }: Pick<Catalog, "filetypes" | "servers">) {
  const byId = new Map(servers.map((entry) => [entry.id, entry]));
  const tiers = new Map<string, string[]>();
  for (const language of filetypes) {
    const linked = (language.servers ?? []).map((id) => byId.get(id)).filter((entry) => entry !== undefined);
    const usable = linked.filter((entry) => entry.runnable !== false);
    const grammar = language.grammar ? "grammar" : "no grammar";
    const server = usable.some((entry) => entry.package) ? "installable server" : usable.length ? "server on PATH only" : linked.length ? "server unusable" : "no server";
    const tier = `${grammar}, ${server}`;
    tiers.set(tier, [...(tiers.get(tier) ?? []), language.id]);
  }
  return tiers;
}

export function censusOf(catalog: Catalog) {
  const kinds = Object.fromEntries(
    KINDS.map((kind) => {
      const entries = catalog[kind];
      const causes: Record<string, number> = {};
      for (const entry of entries) for (const { cause } of entry.unavailable ?? []) causes[cause] = (causes[cause] ?? 0) + 1;
      return [kind, { shipped: entries.length, runnable: runnableIds(entries), causes }];
    }),
  );
  const assets: Record<string, number> = {};
  for (const pkg of catalog.packages) for (const { cause } of pkg.unavailable ?? []) assets[cause] = (assets[cause] ?? 0) + 1;
  return { kinds, assets, tiers: languageTiers(catalog), languages: catalog.filetypes.length };
}

type Census = ReturnType<typeof censusOf>;

export function compare(current: Census, previous: Census) {
  const lines: string[] = [];
  const problems: string[] = [];
  for (const kind of KINDS) {
    const now = current.kinds[kind]!;
    const before = previous.kinds[kind]!;
    const lost = [...before.runnable].filter((id) => !now.runnable.has(id)).sort();
    const gained = [...now.runnable].filter((id) => !before.runnable.has(id)).sort();
    lines.push(`${kind}: ${now.runnable.size} runnable of ${now.shipped} shipped (published ${before.runnable.size} of ${before.shipped}), lost ${lost.length}, gained ${gained.length}, reasons ${JSON.stringify(now.causes)}`);
    if (lost.length) lines.push(`  lost: ${lost.join(", ")}`);
    const allowed = Math.max(MOST_LOST_PER_KIND, Math.ceil(before.runnable.size * MOST_LOST_SHARE));
    if (lost.length > allowed) problems.push(`${kind}: ${lost.length} entries the published catalog runs are lost, more than the ${allowed} one run may lose (${lost.join(", ")})`);
  }
  lines.push(`packages: ${JSON.stringify(current.assets)} artifacts unavailable`);
  for (const [tier, ids] of [...current.tiers].sort(([a], [b]) => (a < b ? -1 : 1))) lines.push(`languages, ${tier}: ${ids.length} (published ${previous.tiers.get(tier)?.length ?? 0})`);
  return { lines, problems };
}

export async function publishedCatalog(): Promise<Catalog> {
  const entries = unzipSync(new Uint8Array(await getBytes(PUBLISHED_TOOLS)));
  const { data } = publishedShape(parseJson(Buffer.from(entries["tools.json"]!).toString("utf8")), "published tools.json");
  return { servers: data.servers.servers, formatters: data.formatters.formatters, linters: data.linters.linters, debuggers: data.debuggers.debuggers, packages: data.packages.packages, filetypes: data.filetypes.filetypes };
}
