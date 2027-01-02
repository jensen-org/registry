//! Says which skill file paths are usable and where their bytes are fetched from.

export const usablePath = (path: string) => !path.startsWith("/") && !path.includes("\\") && path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

export const rawUrl = (repo: string, commit: string, path: string) => `https://raw.githubusercontent.com/${repo}/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`;
