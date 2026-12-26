import { getJson, isRecord, shape } from "../../lib.ts";
import { npmLatest } from "../../latest.ts";
import { npmPinSchema } from "../pins.ts";
import type { LooseNpmPin, NpmPin } from "../../interfaces/tools.ts";

const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
const NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;

const text = { type: "string" } as const;
const open = { additionalProperties: true } as const;
const pinShape = shape(npmPinSchema);
const packumentShape = shape({
  optionalProperties: {
    dist: { optionalProperties: { integrity: text }, ...open },
    license: text,
    engines: { optionalProperties: { node: text }, ...open },
    bin: {},
  },
  ...open,
});

const packument = async (name: string, version: string) => packumentShape(await getJson(`https://registry.npmjs.org/${name.replace("/", "%2F")}/${version}`), `${name}@${version}`);

export function npmPinProblems(pins: Record<string, LooseNpmPin> = {}) {
  const problems: string[] = [];
  for (const [id, pin] of Object.entries(pins)) {
    const at = `tools/upstreams.yaml: npm.${id}`;
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) problems.push(`${at} is not a lowercase package id`);
    if (!NAME.test(pin.name ?? "")) problems.push(`${at} needs the npm package name`);
    if (!VERSION.test(pin.version ?? "")) problems.push(`${at} needs an exact version`);
    if (!INTEGRITY.test(pin.integrity ?? "")) problems.push(`${at} needs the sha512 integrity npm publishes for the tarball`);
    if (!pin.description?.trim()) problems.push(`${at} needs a description`);
    if (!pin.homepage?.startsWith("https://")) problems.push(`${at} needs an https homepage`);
    if (!pin.license?.trim()) problems.push(`${at} needs the license npm publishes`);
    if (!pin.node?.trim()) problems.push(`${at} needs the node range the package declares in engines`);
    if (!pin.bin?.trim()) problems.push(`${at} needs the name of the binary it ships`);
  }
  return problems;
}

export function npmPackage(id: string, declared: LooseNpmPin) {
  const problems = npmPinProblems({ [id]: declared });
  if (problems.length) throw new Error(problems.join("\n"));
  const pin = pinShape(declared, `npm.${id}`);
  return {
    id,
    source: "npm",
    coordinate: pin.name,
    version: pin.version,
    qualifiers: { integrity: pin.integrity, license: pin.license, node: pin.node },
    description: pin.description.trim(),
    homepage: pin.homepage,
    bin: { [pin.bin]: { client: "npm", target: pin.bin } },
  };
}

export async function verifyNpm(id: string, pin: NpmPin) {
  const published = await packument(pin.name, pin.version);
  const at = `tools/upstreams.yaml: npm.${id}`;
  if (published.dist?.integrity !== pin.integrity) throw new Error(`${at}: ${pin.name}@${pin.version} is pinned to ${pin.integrity} and npm publishes ${published.dist?.integrity}`);
  if (published.license !== pin.license) throw new Error(`${at}: license is pinned to ${pin.license} and npm publishes ${published.license}`);
  if (published.engines?.node !== pin.node) throw new Error(`${at}: node is pinned to ${pin.node} and npm publishes ${published.engines?.node}`);
  if (!(isRecord(published.bin) && published.bin[pin.bin])) throw new Error(`${at}: ${pin.name}@${pin.version} ships no binary ${pin.bin}`);
}

export async function buildNpmPackages(pins: Record<string, NpmPin> = {}) {
  const packages: ReturnType<typeof npmPackage>[] = [];
  for (const [id, pin] of Object.entries(pins)) {
    await verifyNpm(id, pin);
    packages.push(npmPackage(id, pin));
  }
  return packages;
}

export async function newestNpm(id: string, pin: NpmPin): Promise<NpmPin> {
  const latest = await npmLatest(pin.name);
  if (!latest) throw new Error(`npm.${id}: ${pin.name} has no stable version older than the cooldown`);
  if (latest === pin.version) return pin;
  const published = await packument(pin.name, latest);
  return { ...pin, version: latest, integrity: published.dist!.integrity!, license: published.license!, node: published.engines?.node };
}
