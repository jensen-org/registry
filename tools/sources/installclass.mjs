//! Classifies each manager package by how it can be installed without its manager and records the digest of the one artifact class A needs.

import { unzipSync } from "fflate";
import { getBytes, getJson, pMap } from "../../lib.mjs";

export const CLASS_C = new Set(["golang", "cargo", "opam"]);
export const CLASS_B = new Set(["composer", "luarocks"]);
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
const unconditional = (requirement) => !/;.*\bextra\b/.test(requirement);
const toSri = (algorithm, hex) => `${algorithm}-${Buffer.from(hex, "hex").toString("base64")}`;

const listOf = (value) => (typeof value === "string" ? [value] : value ?? []);
const sameSet = (left, right) => JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
const names = (maintainers) => (maintainers ?? []).map((maintainer) => maintainer.name);

export function platformPackage(parent, name, manifest) {
  if (!manifest.os && !manifest.cpu) throw new Error(`${parent.name}@${parent.version} lists ${name} as optional, which declares no os or cpu`);
  if (!sameSet(names(manifest.maintainers), names(parent.maintainers)) || !names(parent.maintainers).length) throw new Error(`${name}@${manifest.version} has maintainers ${names(manifest.maintainers)} and ${parent.name} has ${names(parent.maintainers)}`);
  if (!manifest.dist?.integrity?.startsWith("sha512-") || !manifest.dist.tarball) throw new Error(`${name}@${manifest.version} publishes no sha512 integrity or tarball`);
  return { name, version: manifest.version, os: listOf(manifest.os), cpu: listOf(manifest.cpu), ...(manifest.libc ? { libc: listOf(manifest.libc) } : {}), integrity: manifest.dist.integrity, url: manifest.dist.tarball };
}

export function npmClass(manifest, platforms = []) {
  const dependencies = Object.keys(manifest.dependencies ?? {}).filter((name) => !(manifest.bundleDependencies ?? manifest.bundledDependencies ?? []).includes?.(name));
  const scripted = INSTALL_SCRIPTS.some((name) => manifest.scripts?.[name]);
  if (dependencies.length || scripted) return { class: "B" };
  if (Object.keys(manifest.optionalDependencies ?? {}).length && !platforms.length) return { class: "B" };
  if (!manifest.dist?.integrity?.startsWith("sha512-") || !manifest.dist.tarball) throw new Error(`${manifest.name}@${manifest.version} publishes no sha512 integrity or tarball`);
  return { class: "A", qualifiers: { integrity: manifest.dist.integrity, url: manifest.dist.tarball }, ...(platforms.length ? { platform_packages: platforms } : {}) };
}

export function pypiClass(release, label) {
  const dependencies = (release.info.requires_dist ?? []).filter(unconditional);
  const wheel = release.urls.find((file) => file.packagetype === "bdist_wheel" && file.filename.endsWith("-py3-none-any.whl") && !file.yanked);
  if (dependencies.length || !wheel) return { class: "B" };
  if (!wheel.digests?.sha256) throw new Error(`${label} publishes no sha256 for ${wheel.filename}`);
  return { class: "A", qualifiers: { integrity: toSri("sha256", wheel.digests.sha256), url: wheel.url } };
}

const OS_OF = { win: "win32", linux: "linux", osx: "darwin", freebsd: "freebsd" };

export function ridParts(rid) {
  const [os, ...rest] = rid.split("-");
  const arch = rest.at(-1);
  const libc = rest.length > 1 && rest[0] === "musl" ? "musl" : undefined;
  if (!OS_OF[os] || !arch || rest.length > 2 || (rest.length === 2 && !libc)) throw new Error(`the runtime identifier ${rid} is not <os>[-musl]-<arch> of a known os`);
  return { os: OS_OF[os], cpu: arch, libc: libc ?? (os === "linux" ? "glibc" : undefined) };
}

export const declaredRidPackages = (settingsXml) => [...settingsXml.matchAll(/<RuntimeIdentifierPackage\s+RuntimeIdentifier="([^"]+)"\s+Id="([^"]+)"\s*\/>/g)].map(([, rid, id]) => ({ rid, id: id.toLowerCase() }));

const nuspecOf = (files) => {
  const entry = Object.entries(files).find(([name]) => name.endsWith(".nuspec"));
  if (!entry) throw new Error("a nupkg holds no nuspec");
  const text = Buffer.from(entry[1]).toString("utf8");
  return { authors: /<authors>([^<]*)<\/authors>/.exec(text)?.[1] ?? "", repository: /<repository[^>]*\burl="([^"]+)"/.exec(text)?.[1] ?? "" };
};

const nupkgUrl = (id, version) => `https://api.nuget.org/v3-flatcontainer/${id}/${version}/${id}.${version}.nupkg`;

async function nugetSealed(id, version) {
  const leaf = await getJson(`https://api.nuget.org/v3/registration5-gz-semver2/${id}/${version}.json`);
  const entry = await getJson(leaf.catalogEntry);
  if (entry.packageHashAlgorithm !== "SHA512" || !entry.packageHash) throw new Error(`${id}@${version} publishes no SHA512 package hash`);
  return { integrity: toSri("sha512", Buffer.from(entry.packageHash, "base64").toString("hex")), url: nupkgUrl(id, version) };
}

export const isPointerTool = (settingsXml) => !/<Command\b[^>]*\bEntryPoint=/.test(settingsXml);

export async function nugetClass(coordinate, version) {
  const id = coordinate.toLowerCase();
  const sealed = await nugetSealed(id, version);
  const files = unzipSync(await getBytes(sealed.url));
  const settings = Object.entries(files).find(([name]) => name.endsWith("DotnetToolSettings.xml"));
  if (!settings) throw new Error(`${coordinate}@${version} holds no DotnetToolSettings.xml, so it is not a dotnet tool`);
  if (!isPointerTool(Buffer.from(settings[1]).toString("utf8"))) return { class: "A", qualifiers: sealed };
  const declared = declaredRidPackages(Buffer.from(settings[1]).toString("utf8"));
  if (!declared.length) throw new Error(`${coordinate}@${version} is a pointer tool and declares no RuntimeIdentifierPackage`);
  const parent = nuspecOf(files);
  const platforms = [];
  for (const { rid, id: name } of declared) {
    const parts = ridParts(rid);
    const found = await nugetSealed(name, version);
    const child = nuspecOf(unzipSync(await getBytes(found.url)));
    if (child.authors !== parent.authors || child.repository !== parent.repository) throw new Error(`${name}@${version} has authors "${child.authors}" and repository ${child.repository}, ${coordinate} has "${parent.authors}" and ${parent.repository}`);
    platforms.push({ name, version, os: [parts.os], cpu: [parts.cpu], ...(parts.libc ? { libc: [parts.libc] } : {}), ...found });
  }
  return { class: "A", qualifiers: sealed, platform_packages: platforms };
}

async function classOf(pkg) {
  if (CLASS_C.has(pkg.source)) return { class: "C" };
  if (pkg.source === "gem") return { class: "B", qualifiers: Object.fromEntries([["ruby", (await getJson(`https://rubygems.org/api/v2/rubygems/${pkg.coordinate}/versions/${pkg.version}.json`)).ruby_version]].filter(([, version]) => version && version !== ">= 0")) };
  if (CLASS_B.has(pkg.source)) return { class: "B" };
  if (pkg.source === "npm") {
    const manifest = await getJson(`https://registry.npmjs.org/${pkg.coordinate.replace("/", "%2F")}/${pkg.version}`);
    const platforms = [];
    for (const [name, spec] of Object.entries(manifest.optionalDependencies ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (spec !== manifest.version) return { class: "B" };
      const optional = await getJson(`https://registry.npmjs.org/${name.replace("/", "%2F")}/${spec}`);
      platforms.push(platformPackage(manifest, name, optional));
    }
    return npmClass(manifest, platforms);
  }
  if (pkg.source === "pypi") return pypiClass(await getJson(`https://pypi.org/pypi/${pkg.coordinate.replace(/\[.*$/, "")}/${pkg.version}/json`), `${pkg.id} on PyPI`);
  if (pkg.source === "nuget") return nugetClass(pkg.coordinate, pkg.version);
  return undefined;
}

export async function withInstallClass(packages) {
  const found = await pMap(packages, async (pkg) => ({ pkg, found: await classOf(pkg) }), { concurrency: 8 });
  return found.map(({ pkg, found: result }) => {
    if (!result) return pkg;
    const qualifiers = result.qualifiers ? { ...pkg.qualifiers, ...result.qualifiers } : pkg.qualifiers;
    return { ...pkg, class: result.class, ...(qualifiers ? { qualifiers } : {}), ...(result.platform_packages ? { platform_packages: result.platform_packages } : {}) };
  });
}
