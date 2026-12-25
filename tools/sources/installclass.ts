//! Classifies each manager package by how it can be installed without its manager and records the digest of the one artifact class A needs.

import { unzipSync } from "fflate";
import { getBytes, getJson, pMap, shape } from "../../lib.ts";

export const CLASS_C = new Set(["golang", "cargo", "opam"]);
export const CLASS_B = new Set(["composer", "luarocks"]);
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
const unconditional = (requirement: string) => !/;.*\bextra\b/.test(requirement);
const toSri = (algorithm: string, hex: string) => `${algorithm}-${Buffer.from(hex, "hex").toString("base64")}`;

const text = { type: "string" } as const;
const strings = { elements: text } as const;
const open = { additionalProperties: true } as const;
const stringsShape = shape(strings);
const manifestShape = shape({
  properties: { name: text, version: text },
  optionalProperties: {
    os: {},
    cpu: {},
    libc: {},
    maintainers: { elements: { optionalProperties: { name: text }, ...open } },
    dist: { optionalProperties: { integrity: text, tarball: text }, ...open },
    dependencies: { values: {} },
    bundleDependencies: {},
    bundledDependencies: {},
    scripts: { values: {} },
    optionalDependencies: { values: text },
  },
  ...open,
});
const releaseShape = shape({
  properties: {
    info: { optionalProperties: { requires_dist: { elements: text, nullable: true } }, ...open },
    urls: {
      elements: {
        properties: { packagetype: text, filename: text, url: text },
        optionalProperties: { yanked: { type: "boolean" }, digests: { optionalProperties: { sha256: text }, ...open } },
        ...open,
      },
    },
  },
  ...open,
});
const leafShape = shape({ properties: { catalogEntry: text }, ...open });
const catalogShape = shape({ optionalProperties: { packageHashAlgorithm: text, packageHash: text }, ...open });
const gemShape = shape({ optionalProperties: { ruby_version: { type: "string", nullable: true } }, ...open });
type Manifest = ReturnType<typeof manifestShape>;
type Release = ReturnType<typeof releaseShape>;
type PlatformPackage = { name: string; version: string; os: string[]; cpu: string[]; libc?: string[]; integrity: string; url: string };
export type Classified = { class: "A" | "B" | "C"; qualifiers?: Partial<Record<string, string>>; platform_packages?: PlatformPackage[] };
type Installable = { id: string; source: string; coordinate: string; version: string; qualifiers?: Partial<Record<string, string>> | undefined };

const listOf = (value: unknown) => stringsShape(typeof value === "string" ? [value] : value ?? [], "a platform list");
const sameSet = (left: (string | undefined)[], right: (string | undefined)[]) => JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
const names = (maintainers: Manifest["maintainers"]) => (maintainers ?? []).map((maintainer) => maintainer.name);

type Platform = Pick<Manifest, "version" | "os" | "cpu" | "libc" | "maintainers" | "dist">;

export function platformPackage(parent: Manifest, name: string, manifest: Platform): PlatformPackage {
  if (!manifest.os && !manifest.cpu) throw new Error(`${parent.name}@${parent.version} lists ${name} as optional, which declares no os or cpu`);
  if (!sameSet(names(manifest.maintainers), names(parent.maintainers)) || !names(parent.maintainers).length) throw new Error(`${name}@${manifest.version} has maintainers ${names(manifest.maintainers)} and ${parent.name} has ${names(parent.maintainers)}`);
  if (!manifest.dist?.integrity?.startsWith("sha512-") || !manifest.dist.tarball) throw new Error(`${name}@${manifest.version} publishes no sha512 integrity or tarball`);
  return { name, version: manifest.version, os: listOf(manifest.os), cpu: listOf(manifest.cpu), ...(manifest.libc ? { libc: listOf(manifest.libc) } : {}), integrity: manifest.dist.integrity, url: manifest.dist.tarball };
}

export function npmClass(manifest: Manifest, platforms: PlatformPackage[] = []): Classified {
  const bundled = manifest.bundleDependencies ?? manifest.bundledDependencies ?? [];
  const dependencies = Object.keys(manifest.dependencies ?? {}).filter((name) => !(Array.isArray(bundled) && bundled.includes(name)));
  const scripted = INSTALL_SCRIPTS.some((name) => manifest.scripts?.[name]);
  if (dependencies.length || scripted) return { class: "B" };
  if (Object.keys(manifest.optionalDependencies ?? {}).length && !platforms.length) return { class: "B" };
  if (!manifest.dist?.integrity?.startsWith("sha512-") || !manifest.dist.tarball) throw new Error(`${manifest.name}@${manifest.version} publishes no sha512 integrity or tarball`);
  return { class: "A", qualifiers: { integrity: manifest.dist.integrity, url: manifest.dist.tarball }, ...(platforms.length ? { platform_packages: platforms } : {}) };
}

export function pypiClass(release: Release, label: string): Classified {
  const dependencies = (release.info.requires_dist ?? []).filter(unconditional);
  const wheel = release.urls.find((file) => file.packagetype === "bdist_wheel" && file.filename.endsWith("-py3-none-any.whl") && !file.yanked);
  if (dependencies.length || !wheel) return { class: "B" };
  if (!wheel.digests?.sha256) throw new Error(`${label} publishes no sha256 for ${wheel.filename}`);
  return { class: "A", qualifiers: { integrity: toSri("sha256", wheel.digests.sha256), url: wheel.url } };
}

const OS_OF: Record<string, string> = { win: "win32", linux: "linux", osx: "darwin", freebsd: "freebsd" };

export function ridParts(rid: string) {
  const [os = "", ...rest] = rid.split("-");
  const arch = rest.at(-1);
  const libc = rest.length > 1 && rest[0] === "musl" ? "musl" : undefined;
  if (!Object.hasOwn(OS_OF, os) || !arch || rest.length > 2 || (rest.length === 2 && !libc)) throw new Error(`the runtime identifier ${rid} is not <os>[-musl]-<arch> of a known os`);
  return { os: OS_OF[os]!, cpu: arch, libc: libc ?? (os === "linux" ? "glibc" : undefined) };
}

export const declaredRidPackages = (settingsXml: string) => [...settingsXml.matchAll(/<RuntimeIdentifierPackage\s+RuntimeIdentifier="([^"]+)"\s+Id="([^"]+)"\s*\/>/g)].map(([, rid = "", id = ""]) => ({ rid, id: id.toLowerCase() }));

const nuspecOf = (files: Record<string, Uint8Array>) => {
  const entry = Object.entries(files).find(([name]) => name.endsWith(".nuspec"));
  if (!entry) throw new Error("a nupkg holds no nuspec");
  const text = Buffer.from(entry[1]).toString("utf8");
  return { authors: /<authors>([^<]*)<\/authors>/.exec(text)?.[1] ?? "", repository: /<repository[^>]*\burl="([^"]+)"/.exec(text)?.[1] ?? "" };
};

const nupkgUrl = (id: string, version: string) => `https://api.nuget.org/v3-flatcontainer/${id}/${version}/${id}.${version}.nupkg`;

async function nugetSealed(id: string, version: string) {
  const leaf = leafShape(await getJson(`https://api.nuget.org/v3/registration5-gz-semver2/${id}/${version}.json`), `${id}@${version} registration`);
  const entry = catalogShape(await getJson(leaf.catalogEntry), `${id}@${version} catalog entry`);
  if (entry.packageHashAlgorithm !== "SHA512" || !entry.packageHash) throw new Error(`${id}@${version} publishes no SHA512 package hash`);
  return { integrity: toSri("sha512", Buffer.from(entry.packageHash, "base64").toString("hex")), url: nupkgUrl(id, version) };
}

export const isPointerTool = (settingsXml: string) => !/<Command\b[^>]*\bEntryPoint=/.test(settingsXml);

export async function nugetClass(coordinate: string, version: string): Promise<Classified> {
  const id = coordinate.toLowerCase();
  const sealed = await nugetSealed(id, version);
  const files = unzipSync(await getBytes(sealed.url));
  const settings = Object.entries(files).find(([name]) => name.endsWith("DotnetToolSettings.xml"));
  if (!settings) throw new Error(`${coordinate}@${version} holds no DotnetToolSettings.xml, so it is not a dotnet tool`);
  if (!isPointerTool(Buffer.from(settings[1]).toString("utf8"))) return { class: "A", qualifiers: sealed };
  const declared = declaredRidPackages(Buffer.from(settings[1]).toString("utf8"));
  if (!declared.length) throw new Error(`${coordinate}@${version} is a pointer tool and declares no RuntimeIdentifierPackage`);
  const parent = nuspecOf(files);
  const platforms: PlatformPackage[] = [];
  for (const { rid, id: name } of declared) {
    const parts = ridParts(rid);
    const found = await nugetSealed(name, version);
    const child = nuspecOf(unzipSync(await getBytes(found.url)));
    if (child.authors !== parent.authors || child.repository !== parent.repository) throw new Error(`${name}@${version} has authors "${child.authors}" and repository ${child.repository}, ${coordinate} has "${parent.authors}" and ${parent.repository}`);
    platforms.push({ name, version, os: [parts.os], cpu: [parts.cpu], ...(parts.libc ? { libc: [parts.libc] } : {}), ...found });
  }
  return { class: "A", qualifiers: sealed, platform_packages: platforms };
}

async function classOf(pkg: Installable): Promise<Classified | undefined> {
  if (CLASS_C.has(pkg.source)) return { class: "C" };
  if (pkg.source === "gem") {
    const ruby = gemShape(await getJson(`https://rubygems.org/api/v2/rubygems/${pkg.coordinate}/versions/${pkg.version}.json`), `${pkg.id} on RubyGems`).ruby_version;
    return { class: "B", qualifiers: ruby && ruby !== ">= 0" ? { ruby } : {} };
  }
  if (CLASS_B.has(pkg.source)) return { class: "B" };
  if (pkg.source === "npm") {
    const manifest = manifestShape(await getJson(`https://registry.npmjs.org/${pkg.coordinate.replace("/", "%2F")}/${pkg.version}`), `${pkg.id} on npm`);
    const platforms: PlatformPackage[] = [];
    for (const [name, spec] of Object.entries(manifest.optionalDependencies ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (spec !== manifest.version) return { class: "B" };
      const optional = manifestShape(await getJson(`https://registry.npmjs.org/${name.replace("/", "%2F")}/${spec}`), `${name}@${spec} on npm`);
      platforms.push(platformPackage(manifest, name, optional));
    }
    return npmClass(manifest, platforms);
  }
  if (pkg.source === "pypi") return pypiClass(releaseShape(await getJson(`https://pypi.org/pypi/${pkg.coordinate.replace(/\[.*$/, "")}/${pkg.version}/json`), `${pkg.id} on PyPI`), `${pkg.id} on PyPI`);
  if (pkg.source === "nuget") return nugetClass(pkg.coordinate, pkg.version);
  return undefined;
}

export async function withInstallClass<Package extends Installable>(packages: Package[]): Promise<(Package & Partial<Classified>)[]> {
  const found = await pMap(packages, async (pkg) => ({ pkg, found: await classOf(pkg) }), { concurrency: 8 });
  return found.map(({ pkg, found: result }) => {
    if (!result) return pkg;
    const qualifiers = result.qualifiers ? { ...pkg.qualifiers, ...result.qualifiers } : pkg.qualifiers;
    return { ...pkg, class: result.class, ...(qualifiers ? { qualifiers } : {}), ...(result.platform_packages ? { platform_packages: result.platform_packages } : {}) };
  });
}
