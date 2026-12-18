//! Classifies each manager package by how it can be installed without its manager and records the digest of the one artifact class A needs.

import pMap from "p-map";
import { unzipSync } from "fflate";
import semver from "semver";
import { getBytes, getJson } from "../../lib.mjs";

export const CLASS_C = new Set(["golang", "cargo", "opam"]);
export const CLASS_B = new Set(["gem", "composer", "luarocks"]);
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
const unconditional = (requirement) => !/;.*\bextra\b/.test(requirement);
const toSri = (algorithm, hex) => `${algorithm}-${Buffer.from(hex, "hex").toString("base64")}`;

const listOf = (value) => (typeof value === "string" ? [value] : value ?? []);

export function platformPackage(name, manifest) {
  if (!manifest.os && !manifest.cpu) throw new Error(`${name} is an optional dependency with no os or cpu field, so it is not a platform package`);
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

const RIDS = [
  ["win-x64", "win32", "x64"],
  ["win-arm64", "win32", "arm64"],
  ["linux-x64", "linux", "x64", "glibc"],
  ["linux-arm64", "linux", "arm64", "glibc"],
  ["linux-musl-x64", "linux", "x64", "musl"],
  ["linux-musl-arm64", "linux", "arm64", "musl"],
  ["osx-x64", "darwin", "x64"],
  ["osx-arm64", "darwin", "arm64"],
];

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
  const platforms = [];
  for (const [rid, os, cpu, libc] of RIDS) {
    const name = `${id}.${rid}`;
    try {
      platforms.push({ name, version, os: [os], cpu: [cpu], ...(libc ? { libc: [libc] } : {}), ...(await nugetSealed(name, version)) });
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  if (!platforms.length) throw new Error(`${coordinate}@${version} is a RID specific tool and no RID package of it exists on NuGet`);
  return { class: "A", qualifiers: sealed, platform_packages: platforms };
}

async function classOf(pkg) {
  if (CLASS_C.has(pkg.source)) return { class: "C" };
  if (CLASS_B.has(pkg.source)) return { class: "B" };
  if (pkg.source === "npm") {
    const manifest = await getJson(`https://registry.npmjs.org/${pkg.coordinate.replace("/", "%2F")}/${pkg.version}`);
    const platforms = [];
    for (const [name, version] of Object.entries(manifest.optionalDependencies ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const packument = await getJson(`https://registry.npmjs.org/${name.replace("/", "%2F")}`);
      const chosen = semver.maxSatisfying(Object.keys(packument.versions), version);
      if (!chosen) throw new Error(`${pkg.coordinate}@${pkg.version} wants ${name}@${version} and npm publishes no such version`);
      const optional = packument.versions[chosen];
      if (!optional.os && !optional.cpu) return { class: "B" };
      platforms.push(platformPackage(name, optional));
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
