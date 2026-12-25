import assert from "node:assert/strict";
import test from "node:test";
import { declaredRidPackages, isPointerTool, npmClass, platformPackage, pypiClass, ridParts } from "./installclass.ts";

const SRI = `sha512-${"A".repeat(86)}==`;

test("an npm package with no dependencies and no install script is class A with its integrity", () => {
  const manifest = { name: "a", version: "1.0.0", dist: { integrity: SRI, tarball: "https://registry.npmjs.org/a/-/a-1.0.0.tgz" } };
  assert.deepEqual(npmClass(manifest), { class: "A", qualifiers: { integrity: SRI, url: manifest.dist.tarball } });
  assert.equal(npmClass({ ...manifest, dependencies: { b: "1" } }).class, "B");
  assert.equal(npmClass({ ...manifest, scripts: { postinstall: "node x" } }).class, "B");
  assert.equal(npmClass({ ...manifest, dependencies: { b: "1" }, bundleDependencies: ["b"] }).class, "A");
});

test("a pure wheel with only extra dependencies is class A and its sha256 becomes an integrity", () => {
  const wheel = { packagetype: "bdist_wheel", filename: "a-1-py3-none-any.whl", url: "https://files/a.whl", digests: { sha256: "ab".repeat(32) } };
  const release = { info: { requires_dist: ['pytest; extra == "dev"'] }, urls: [wheel] };
  assert.equal(pypiClass(release, "a").qualifiers!.integrity, `sha256-${Buffer.from("ab".repeat(32), "hex").toString("base64")}`);
  assert.equal(pypiClass({ ...release, info: { requires_dist: ["lsp>=1"] } }, "a").class, "B");
  assert.equal(pypiClass({ ...release, urls: [] }, "a").class, "B");
});

test("a platform package must carry a platform, the parent's maintainers and a sealed artifact", () => {
  const dist = { integrity: SRI, tarball: "https://registry.npmjs.org/a/-/a-1.0.0.tgz" };
  const parent = { name: "a", version: "1.0.0", maintainers: [{ name: "x" }, { name: "y" }], dist };
  const platform = platformPackage(parent, "a-linux-x64", { version: "1.0.0", os: ["linux"], cpu: "x64", libc: ["glibc"], maintainers: [{ name: "y" }, { name: "x" }], dist });
  assert.deepEqual(platform, { name: "a-linux-x64", version: "1.0.0", os: ["linux"], cpu: ["x64"], libc: ["glibc"], integrity: SRI, url: dist.tarball });
  assert.throws(() => platformPackage(parent, "a-evil", { version: "1.0.0", os: ["linux"], maintainers: [{ name: "z" }], dist }), /maintainers/);
  assert.throws(() => platformPackage(parent, "x", { version: "1", maintainers: parent.maintainers, dist }), /no os or cpu/);
  assert.equal(npmClass({ ...parent, optionalDependencies: { x: "1" } }, [platform]).platform_packages!.length, 1);
  assert.equal(npmClass({ ...parent, optionalDependencies: { x: "1" } }).class, "B");
});

test("the runtime identifiers a pointer declares are read as listed and mapped by the RID catalog naming", () => {
  const xml = '<RuntimeIdentifierPackages><RuntimeIdentifierPackage RuntimeIdentifier="linux-musl-arm64" Id="Tool.linux-musl-arm64" /><RuntimeIdentifierPackage RuntimeIdentifier="osx-arm64" Id="tool.osx-arm64" /></RuntimeIdentifierPackages>';
  assert.deepEqual(declaredRidPackages(xml), [{ rid: "linux-musl-arm64", id: "tool.linux-musl-arm64" }, { rid: "osx-arm64", id: "tool.osx-arm64" }]);
  assert.deepEqual(ridParts("linux-musl-arm64"), { os: "linux", cpu: "arm64", libc: "musl" });
  assert.deepEqual(ridParts("win-x64"), { os: "win32", cpu: "x64", libc: undefined });
  assert.throws(() => ridParts("haiku-x64"), /known os/);
});

test("a dotnet tool command without an entry point is a pointer to RID specific packages", () => {
  assert.equal(isPointerTool('<Commands><Command Name="roslyn-language-server" /></Commands>'), true);
  assert.equal(isPointerTool('<Commands><Command Name="csharp-ls" EntryPoint="x.dll" Runner="dotnet" /></Commands>'), false);
});
