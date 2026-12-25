import assert from "node:assert/strict";
import test from "node:test";
import { releasePackage, releasePinProblems } from "./releases.ts";
import type { LooseReleasePin } from "../../interfaces/tools.ts";

const pin = () => ({
  repo: "BurntSushi/ripgrep",
  tag: "v5.7.0",
  commit: "a".repeat(40),
  description: "Search tool.",
  bin: "rg",
  assets: {
    win_x64: { name: "rg-v5.7.0-windows.zip", sha256: "b".repeat(64) },
    linux_x64_gnu: { name: "rg-v5.7.0-linux.tar.gz", sha256: "c".repeat(64) },
  },
});

test("a release pin becomes a github package with one artifact per target and the published sha256", () => {
  const pkg = releasePackage("rg", pin());
  assert.equal(pkg.source, "github");
  assert.equal(pkg.coordinate, "BurntSushi/ripgrep");
  assert.equal(pkg.version, "v5.7.0");
  assert.deepEqual(pkg.bin, { rg: { client: "path" } });
  assert.deepEqual(pkg.artifacts.map((artifact) => artifact.targets[0]), ["linux_x64_gnu", "win_x64"]);
  assert.equal(pkg.artifacts[0]!.files[0]!.url, "https://github.com/BurntSushi/ripgrep/releases/download/v5.7.0/rg-v5.7.0-linux.tar.gz");
  assert.equal(pkg.artifacts[0]!.files[0]!.sha256, "c".repeat(64));
  assert.deepEqual(pkg.artifacts[0]!.bin, { rg: "rg" });
  assert.deepEqual(pkg.artifacts[1]!.bin, { rg: "rg.exe" });
});

test("a pin with a missing sha256, an unknown target or no commit is refused with its name", () => {
  const broken: LooseReleasePin & { assets: NonNullable<LooseReleasePin["assets"]> } = pin();
  delete broken.assets.win_x64!.sha256;
  broken.assets.amiga = { name: "x", sha256: "d".repeat(64) };
  delete broken.commit;
  const problems = releasePinProblems({ rg: broken });
  assert.equal(problems.length, 3);
  assert.ok(problems.every((problem) => problem.includes("releases.rg")));
  assert.throws(() => releasePackage("rg", broken), /releases\.rg/);
});
