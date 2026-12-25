import { pMap, record as asRecord, shape, thrown } from "../../lib.ts";
import semver from "semver";
import type { Reason } from "../../types/packages.ts";
import { resolveDeep, type Context } from "./mason-template.ts";

const text = { type: "string" } as const;
const strings = { elements: text } as const;
const texts = { values: text } as const;
const open = { additionalProperties: true } as const;

export const masonShape = shape({
  elements: {
    properties: {
      name: text,
      source: {
        properties: { id: text },
        optionalProperties: {
          bin: {},
          asset: {},
          download: {},
          build: {},
          version_overrides: { elements: { optionalProperties: { constraint: text, id: text }, ...open } },
          extra_packages: strings,
          supported_platforms: strings,
        },
        ...open,
      },
    },
    optionalProperties: {
      bin: texts,
      share: texts,
      opt: texts,
      description: text,
      homepage: text,
      languages: strings,
      categories: strings,
      neovim: { optionalProperties: { lspconfig: text }, ...open },
      deprecation: {},
    },
    ...open,
  },
});
export type MasonPackage = ReturnType<typeof masonShape>[number];
type Source = MasonPackage["source"];
type Purl = ReturnType<typeof parsePurl> & { sourceBin?: unknown };
type Miss = (message: string) => void;
type FileSpec = { name: string; url?: string; dest?: string; sha256?: string };
export type BuiltArtifact = {
  targets: string[];
  files?: FileSpec[];
  file?: string;
  run?: unknown;
  env?: unknown;
  staged?: unknown;
  bin?: Record<string, string>;
  extra?: Record<string, unknown>;
  gone?: boolean;
};
type Bin = { client: string; target?: unknown };
export type BuiltPackage = {
  id: string;
  source: string;
  coordinate: string;
  version: string;
  qualifiers?: Record<string, string> | undefined;
  description?: string | undefined;
  homepage?: string | undefined;
  languages?: string[] | undefined;
  categories?: string[] | undefined;
  lspconfig?: string | undefined;
  extra_packages?: string[] | undefined;
  supported_platforms?: string[] | undefined;
  runs_script?: true | undefined;
  bin?: Record<string, Bin> | undefined;
  share?: unknown;
  opt?: unknown;
  artifacts?: BuiltArtifact[];
  unavailable?: Reason[];
};
export type Digests = {
  github: (coordinate: string, version: string) => Promise<Map<string, string>>;
  hashicorp: (product: string, version: string) => Promise<Map<string, string>>;
  sidecar: (url: string) => Promise<string | undefined>;
  download: (url: string) => Promise<string>;
};

const resolvedShape = shape({
  optionalProperties: { file: {}, files: texts, run: {}, env: {}, bin: {}, staged: {}, target: {} },
  additionalProperties: true,
});
const stringsShape = shape(strings);

const list = (value: unknown): unknown[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
function compact<Held extends object>(object: Held): Held;
function compact(object: object): object {
  return Object.fromEntries(Object.entries(object).filter(([, value]: [string, unknown]) => value !== undefined && !(Array.isArray(value) && value.length === 0)));
}
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function parsePurl(text: string) {
  const match = /^pkg:([^/]+)\/(.+?)(?:@([^?#]+))?(?:\?([^#]*))?(?:#(.*))?$/s.exec(text);
  if (!match) throw new Error(`unreadable purl ${text}`);
  const [, type = "", path = "", version, query, subpath] = match;
  const qualifiers: Record<string, string> = Object.fromEntries((query ?? "").split("&").filter(Boolean).map((pair): [string, string] => {
    const [key = "", ...rest] = pair.split("=");
    return [key, decodeURIComponent(rest.join("="))];
  }));
  let coordinate = decodeURIComponent(path);
  if (type === "golang" && subpath) coordinate = `${coordinate}/${subpath}`;
  if (type === "pypi" && qualifiers.extra) coordinate = `${coordinate}[${qualifiers.extra}]`;
  return { type, coordinate, version: version === undefined ? "" : decodeURIComponent(version), qualifiers };
}

function atMost(version: string, limit: string) {
  const [found, bound] = [version, limit].map((text) => semver.coerce(text));
  if (!found || !bound) throw new Error(`${version} or ${limit} is not a version`);
  return semver.lte(found, bound);
}

function withVersionOverride(source: Source, version: string): Source {
  for (const override of source.version_overrides ?? []) {
    const bound = /^semver:<=(.+)$/.exec(override.constraint ?? "");
    if (bound && atMost(version, bound[1]!)) {
      const { constraint, id, ...rest } = override;
      return { ...source, ...rest };
    }
  }
  return source;
}

const parseBin = (value: string): { client: string; target: string } => {
  const match = /^([a-z][a-z0-9-]*):(.*)$/s.exec(value);
  return match ? { client: match[1]!, target: match[2]! } : { client: "path", target: value };
};

function artifactsOf(source: Source) {
  return [
    ...list(source.asset).map((entry) => ({ kind: "asset" as const, entry })),
    ...list(source.download).map((entry) => ({ kind: "download" as const, entry })),
    ...list(source.build).map((entry) => ({ kind: "build" as const, entry })),
  ];
}

type Normalizing = { purl: Purl; binTemplates: Record<string, string>; miss: Miss; label: string };

function normalizeArtifact({ kind, entry }: ReturnType<typeof artifactsOf>[number], { purl, binTemplates, miss, label }: Normalizing) {
  const targets = stringsShape(list(asRecord(entry, `${label} ${kind}`).target), `${label} ${kind} target`);
  const base = { version: purl.version, __targets: targets };
  const record = (message: string) => miss(`${label}: ${message}`);
  const resolved = resolvedShape(resolveDeep(entry, { ...base, source: { [kind]: entry } }, record), `${label} ${kind}`);
  const context: Context = { ...base, source: { [kind]: resolved, ...(purl.sourceBin ? { bin: purl.sourceBin } : {}) } };
  const { target, file, files, run, env, bin, staged, ...rest } = resolved;
  const artifact: BuiltArtifact = { targets };
  if (kind === "asset") {
    artifact.files = stringsShape(list(file), `${label} asset file`).map((spec) => {
      const [name = "", dest] = spec.split(/:(.*)/s);
      const url = purl.type === "github" ? `https://github.com/${purl.coordinate}/releases/download/${purl.version}/${name}` : undefined;
      if (!url) record(`asset ${name} has no known host`);
      return compact({ name, url, dest: dest || undefined } as FileSpec);
    });
  } else if (kind === "download") {
    artifact.files = Object.entries(files ?? {}).map(([name, url]) => ({ name, url }));
    if (typeof file === "string") artifact.file = file;
  } else {
    artifact.run = run;
    if (env) artifact.env = env;
    if (staged !== undefined) artifact.staged = staged;
  }
  const binMap: Record<string, string> = {};
  for (const [name, template] of Object.entries(binTemplates)) {
    const value = resolveDeep(template, context, record);
    if (typeof value === "string" && value !== "") binMap[name] = value;
  }
  if (Object.keys(binMap).length) artifact.bin = binMap;
  if (Object.keys(rest).length) artifact.extra = rest;
  return artifact;
}

export function normalizePackage(pkg: MasonPackage, { miss }: { miss: Miss }): BuiltPackage {
  const purl: Purl = parsePurl(pkg.source.id);
  const source = withVersionOverride(pkg.source, purl.version);
  purl.sourceBin = source.bin;
  const label = pkg.name;
  const bin: Record<string, Bin> = {};
  const perArtifact: Record<string, string> = {};
  for (const [name, value] of Object.entries(pkg.bin ?? {})) {
    const parsed = parseBin(value);
    if (parsed.target.includes("{{")) {
      perArtifact[name] = parsed.target;
      bin[name] = { client: parsed.client };
    } else bin[name] = parsed;
  }
  const entries = artifactsOf(source);
  const artifacts = entries.map((entry) => normalizeArtifact(entry, { purl, binTemplates: perArtifact, miss, label }));
  if (!entries.length) {
    for (const [name, template] of Object.entries(perArtifact)) {
      const value = resolveDeep(template, { version: purl.version, source: { bin: source.bin ?? {} } }, (message) => miss(`${label}: ${message}`));
      if (typeof value === "string") bin[name] = { ...bin[name]!, target: value };
    }
  }
  const platformFree = (value: unknown) => resolveDeep(value, { version: purl.version, __targets: ["unix"] }, (message) => miss(`${label}: ${message}`));
  const binResolved = Object.fromEntries(Object.entries(bin).map(([name, value]) => [name, value.target === undefined ? value : { client: value.client, target: platformFree(value.target) }]));
  return compact<BuiltPackage>({
    id: pkg.name,
    source: purl.type,
    coordinate: purl.coordinate,
    version: purl.version,
    qualifiers: Object.keys(purl.qualifiers).length ? purl.qualifiers : undefined,
    description: pkg.description?.trim() || undefined,
    homepage: pkg.homepage,
    languages: pkg.languages,
    categories: pkg.categories,
    lspconfig: pkg.neovim?.lspconfig,
    extra_packages: source.extra_packages,
    supported_platforms: source.supported_platforms,
    runs_script: artifacts.some((artifact) => artifact.run !== undefined) ? true : undefined,
    bin: Object.keys(binResolved).length ? binResolved : undefined,
    share: pkg.share ? platformFree(pkg.share) : undefined,
    opt: pkg.opt ? platformFree(pkg.opt) : undefined,
    artifacts,
  });
}

const HASHICORP_RELEASE_URL = /^https:\/\/releases\.hashicorp\.com\/([^/]+)\/([^/]+)\/([^/]+)$/;

function hashicorpRelease(url: string) {
  const match = HASHICORP_RELEASE_URL.exec(url);
  return match ? { product: match[1]!, version: match[2]!, name: match[3]! } : null;
}

async function digestFor(pkg: BuiltPackage, file: FileSpec & { url: string }, digests: Digests) {
  const release = hashicorpRelease(file.url);
  if (release) {
    const digest = (await digests.hashicorp(release.product, release.version)).get(release.name);
    if (!digest) throw new Error(`${file.url} is not listed in the SHA256SUMS HashiCorp publishes for it`);
    return digest;
  }
  if (pkg.source === "github") {
    const published = (await digests.github(pkg.coordinate, pkg.version)).get(file.name);
    if (published) return published;
  }
  return (await digests.sidecar(file.url)) ?? (await digests.download(file.url));
}

const isMutable = (url: string) => {
  const { pathname } = new URL(url);
  return !/\d/.test(/\/releases\/download\/([^/]+)\//.exec(pathname)?.[1] ?? pathname);
};

const GONE = [404, 410];

export async function buildPackages(registry: MasonPackage[], { digests, known = new Map<string, string>(), pinned = false, concurrency = 4 }: { digests: Digests; known?: Map<string, string>; pinned?: boolean; concurrency?: number }) {
  const misses: string[] = [];
  const failures: string[] = [];
  const miss = (message: string) => misses.push(message);
  const live = registry.filter((pkg) => !pkg.deprecation).sort((a, b) => byText(a.name, b.name));
  const packages = live.map((pkg) => normalizePackage(pkg, { miss }));
  await pMap(
    packages,
    async (pkg) => {
      for (const artifact of pkg.artifacts ?? []) {
        for (const file of artifact.files ?? []) {
          if (!file.url) continue;
          const recorded = known.get(file.url);
          if (recorded && (pinned || !isMutable(file.url))) {
            file.sha256 = recorded;
            continue;
          }
          try {
            file.sha256 = await digestFor(pkg, { ...file, url: file.url }, digests);
          } catch (error) {
            const { status, message } = thrown(error);
            if (!GONE.some((gone) => gone === status)) {
              failures.push(`${pkg.id} ${file.url}: ${message}`);
              continue;
            }
            artifact.gone = true;
            (pkg.unavailable ??= []).push({ cause: "asset_missing", detail: `${artifact.targets.join(", ")}: ${file.url} answers ${status}` });
          }
        }
      }
      if (pkg.artifacts) pkg.artifacts = pkg.artifacts.filter((artifact) => !artifact.gone);
    },
    { concurrency },
  );
  if (failures.length) throw new Error(`${failures.length} upstream fetches failed:\n${failures.join("\n")}`);
  return {
    packages,
    summary: {
      packages: packages.length,
      deprecated: registry.length - live.length,
      build: packages.filter((pkg) => pkg.runs_script).length,
      template_misses: misses,
    },
  };
}
