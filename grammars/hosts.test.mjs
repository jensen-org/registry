//! Tests that a repository on each supported forge gets the right raw and archive addresses.

import assert from "node:assert/strict";
import { test } from "node:test";
import { archiveUrl, rawUrl, repoAddress, repoKey } from "./hosts.mjs";

const sha = "a".repeat(40);

test("each forge has its own raw file and archive address", () => {
  assert.equal(rawUrl("https://github.com/o/r", sha, "queries/tags.scm"), `https://raw.githubusercontent.com/o/r/${sha}/queries/tags.scm`);
  assert.equal(rawUrl("https://gitlab.com/g/sub/r", sha, "x"), `https://gitlab.com/g/sub/r/-/raw/${sha}/x`);
  assert.equal(rawUrl("https://codeberg.org/o/r", sha, "x"), `https://codeberg.org/o/r/raw/commit/${sha}/x`);
  assert.equal(rawUrl("https://git.sr.ht/~o/r", sha, "x"), `https://git.sr.ht/~o/r/blob/${sha}/x`);
  assert.equal(archiveUrl("https://github.com/o/r.git", sha), `https://codeload.github.com/o/r/tar.gz/${sha}`);
});

test("a repository is keyed without case or a .git suffix, and a host the registry does not read is refused", () => {
  assert.equal(repoKey("https://github.com/Owner/Repo.git"), repoKey("https://github.com/owner/repo"));
  assert.throws(() => repoAddress("http://github.com/o/r"), /only forges the registry reads/);
  assert.throws(() => repoAddress("https://bitbucket.org/o/r"), /only forges the registry reads/);
});
