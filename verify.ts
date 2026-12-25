import { JENSEN_PROVENANCE, PROVENANCE } from "./integrity.ts";

export { PROVENANCE };

const CHECKSUM_SOURCES = new Set(["npm", "pypi", "cargo", "gem", "golang", "nuget"]);

export type Provenance = (typeof PROVENANCE)[number];
type Download = { provenance: Provenance; recorded?: string; upstream?: string; downloaded: string };

export function packageProvenance(pkg: { source: string; artifacts?: { files?: { sha256?: string }[] }[] }) {
  if (CHECKSUM_SOURCES.has(pkg.source)) return "upstream-checksum";
  const files = (pkg.artifacts ?? []).flatMap((artifact) => artifact.files ?? []);
  return pkg.source === "github" && files.length > 0 && files.every((file) => file.sha256) ? "github-digest" : "jensen-computed";
}

export function classifyDownload({ provenance, recorded, upstream, downloaded }: Download) {
  if (!recorded) return provenance === "upstream-checksum" && upstream && downloaded !== upstream ? "altered-download" : "no-record";
  if (downloaded === recorded) return upstream && upstream !== recorded ? "source-altered" : "ok";
  if (JENSEN_PROVENANCE.some((own) => own === provenance) || !upstream) return "unverifiable-change";
  return downloaded === upstream ? "wrong-version" : "altered-download";
}
