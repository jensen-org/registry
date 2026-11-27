import { PROVENANCE as GRAMMAR_PROVENANCE } from "./grammars/upstream.mjs";

export const PROVENANCE = [...GRAMMAR_PROVENANCE, "upstream-checksum", "none"];

const CHECKSUM_SOURCES = new Set(["npm", "pypi", "cargo", "gem", "golang", "nuget"]);

export function packageProvenance(pkg) {
  if (CHECKSUM_SOURCES.has(pkg.source)) return "upstream-checksum";
  const files = (pkg.artifacts ?? []).flatMap((artifact) => artifact.files ?? []);
  return pkg.source === "github" && files.length > 0 && files.every((file) => file.sha256) ? "github-digest" : "none";
}

export function classifyDownload({ provenance, recorded, upstream, downloaded }) {
  if (!recorded) return provenance === "upstream-checksum" && upstream && downloaded !== upstream ? "altered-download" : "no-record";
  if (downloaded === recorded) return upstream && upstream !== recorded ? "source-altered" : "ok";
  if (provenance === "computed" || !upstream) return "unverifiable-change";
  return downloaded === upstream ? "wrong-version" : "altered-download";
}
