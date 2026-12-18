//! Classifies each manager package by how it can be installed without its manager and records the digest of the one artifact class A needs.

import pMap from "p-map";
import { getJson } from "../../lib.mjs";

export const CLASS_C = new Set(["golang", "cargo", "opam"]);
export const CLASS_B = new Set(["gem", "composer", "luarocks"]);
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
const unconditional = (requirement) => !/;.*\bextra\b/.test(requirement);
const toSri = (algorithm, hex) => `${algorithm}-${Buffer.from(hex, "hex").toString("base64")}`;

export function npmClass(manifest) {
  const dependencies = Object.keys(manifest.dependencies ?? {}).filter((name) => !(manifest.bundleDependencies ?? manifest.bundledDependencies ?? []).includes?.(name));
  const scripted = INSTALL_SCRIPTS.some((name) => manifest.scripts?.[name]);
  if (dependencies.length || scripted) return { class: "B" };
  if (!manifest.dist?.integrity?.startsWith("sha512-") || !manifest.dist.tarball) throw new Error(`${manifest.name}@${manifest.version} publishes no sha512 integrity or tarball`);
  return { class: "A", qualifiers: { integrity: manifest.dist.integrity, url: manifest.dist.tarball } };
}

export function pypiClass(release, label) {
  const dependencies = (release.info.requires_dist ?? []).filter(unconditional);
  const wheel = release.urls.find((file) => file.packagetype === "bdist_wheel" && file.filename.endsWith("-py3-none-any.whl") && !file.yanked);
  if (dependencies.length || !wheel) return { class: "B" };
  if (!wheel.digests?.sha256) throw new Error(`${label} publishes no sha256 for ${wheel.filename}`);
  return { class: "A", qualifiers: { integrity: toSri("sha256", wheel.digests.sha256), url: wheel.url } };
}

export async function nugetClass(coordinate, version) {
  const id = coordinate.toLowerCase();
  const leaf = await getJson(`https://api.nuget.org/v3/registration5-gz-semver2/${id}/${version}.json`);
  const entry = await getJson(leaf.catalogEntry);
  if (entry.packageHashAlgorithm !== "SHA512" || !entry.packageHash) throw new Error(`${coordinate}@${version} publishes no SHA512 package hash`);
  const hex = Buffer.from(entry.packageHash, "base64").toString("hex");
  return { class: "A", qualifiers: { integrity: toSri("sha512", hex), url: `https://api.nuget.org/v3-flatcontainer/${id}/${version}/${id}.${version}.nupkg` } };
}

async function classOf(pkg) {
  if (CLASS_C.has(pkg.source)) return { class: "C" };
  if (CLASS_B.has(pkg.source)) return { class: "B" };
  if (pkg.source === "npm") return npmClass(await getJson(`https://registry.npmjs.org/${pkg.coordinate.replace("/", "%2F")}/${pkg.version}`));
  if (pkg.source === "pypi") return pypiClass(await getJson(`https://pypi.org/pypi/${pkg.coordinate.replace(/\[.*$/, "")}/${pkg.version}/json`), `${pkg.id} on PyPI`);
  if (pkg.source === "nuget") return nugetClass(pkg.coordinate, pkg.version);
  return undefined;
}

export async function withInstallClass(packages) {
  const found = await pMap(packages, async (pkg) => ({ pkg, found: await classOf(pkg) }), { concurrency: 8 });
  return found.map(({ pkg, found: result }) => {
    if (!result) return pkg;
    const qualifiers = result.qualifiers ? { ...pkg.qualifiers, ...result.qualifiers } : pkg.qualifiers;
    return { ...pkg, class: result.class, ...(qualifiers ? { qualifiers } : {}) };
  });
}
