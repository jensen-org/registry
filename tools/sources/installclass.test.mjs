import assert from "node:assert/strict";
import test from "node:test";
import { isPointerTool, npmClass, platformPackage, pypiClass } from "./installclass.mjs";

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
  assert.equal(pypiClass(release, "a").qualifiers.integrity, `sha256-${Buffer.from("ab".repeat(32), "hex").toString("base64")}`);
  assert.equal(pypiClass({ ...release, info: { requires_dist: ["lsp>=1"] } }, "a").class, "B");
  assert.equal(pypiClass({ ...release, urls: [] }, "a").class, "B");
});

test("an optional dependency that carries a platform is recorded with its integrity and one that does not makes the package class B", () => {
  const manifest = { name: "a", version: "1.0.0", dist: { integrity: SRI, tarball: "https://registry.npmjs.org/a/-/a-1.0.0.tgz" } };
  const platform = platformPackage("a-linux-x64", { version: "1.0.0", os: ["linux"], cpu: "x64", libc: ["glibc"], dist: manifest.dist });
  assert.deepEqual(platform, { name: "a-linux-x64", version: "1.0.0", os: ["linux"], cpu: ["x64"], libc: ["glibc"], integrity: SRI, url: manifest.dist.tarball });
  assert.equal(npmClass({ ...manifest, optionalDependencies: { x: "1" } }, [platform]).platform_packages.length, 1);
  assert.equal(npmClass({ ...manifest, optionalDependencies: { x: "1" } }).class, "B");
  assert.throws(() => platformPackage("x", { version: "1", dist: manifest.dist }), /no os or cpu/);
});

test("a dotnet tool command without an entry point is a pointer to RID specific packages", () => {
  assert.equal(isPointerTool('<Commands><Command Name="roslyn-language-server" /></Commands>'), true);
  assert.equal(isPointerTool('<Commands><Command Name="csharp-ls" EntryPoint="x.dll" Runner="dotnet" /></Commands>'), false);
});
