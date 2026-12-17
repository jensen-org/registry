//! Addresses of a repository and of a raw file at a commit on the four forges grammar upstreams use.

const RAW = {
  "github.com": (path, revision, file) => `https://raw.githubusercontent.com/${path}/${revision}/${file}`,
  "gitlab.com": (path, revision, file) => `https://gitlab.com/${path}/-/raw/${revision}/${file}`,
  "codeberg.org": (path, revision, file) => `https://codeberg.org/${path}/raw/commit/${revision}/${file}`,
  "git.sr.ht": (path, revision, file) => `https://git.sr.ht/${path}/blob/${revision}/${file}`,
};

const ARCHIVE = {
  "github.com": (path, revision) => `https://codeload.github.com/${path}/tar.gz/${revision}`,
  "gitlab.com": (path, revision) => `https://gitlab.com/${path}/-/archive/${revision}/archive.tar.gz`,
  "codeberg.org": (path, revision) => `https://codeberg.org/${path}/archive/${revision}.tar.gz`,
  "git.sr.ht": (path, revision) => `https://git.sr.ht/${path}/archive/${revision}.tar.gz`,
};

export const HOSTS = Object.keys(RAW);
export const FULL_COMMIT = /^[0-9a-f]{40}$/;

export function repoAddress(url) {
  const { protocol, hostname, pathname } = new URL(url);
  const parts = pathname.replace(/\.git$/, "").split("/").filter(Boolean);
  const supported = protocol === "https:" && RAW[hostname] && parts.length >= 2 && (hostname === "gitlab.com" || parts.length === 2);
  if (!supported) throw new Error(`${url} is not a repository on ${HOSTS.join(", ")}, the only forges the registry reads`);
  return { host: hostname, path: parts.join("/"), url: `https://${hostname}/${parts.join("/")}` };
}

export function repoKey(url) {
  const { host, path } = repoAddress(url);
  return `${host}/${path}`.toLowerCase();
}

export const rawUrl = (url, revision, file) => {
  const { host, path } = repoAddress(url);
  return RAW[host](path, revision, file);
};

export const rawPrefix = (url, revision) => rawUrl(url, revision, "");

export const archiveUrl = (url, revision) => {
  const { host, path } = repoAddress(url);
  return ARCHIVE[host](path, revision);
};
