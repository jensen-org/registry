//! The grammar lock seen by the tools generator: which grammars install from an upstream wasm or a registry build, and which are only pinned sources.

import { readYaml, shape } from "../lib.ts";
import { loadLedger, recordFor } from "./built.ts";
import { SOURCES_FILE, loadCatalog, sourcesShape } from "./discover.ts";
import { pinSources } from "./pins.ts";
import type { Sources } from "../interfaces/grammars.ts";
import type { GrammarLock } from "../interfaces/grammars.ts";

const upstreamsShape = shape({
  properties: { sources: { properties: { helix: { properties: { repo: { type: "string" }, sha: { type: "string" } }, additionalProperties: true } }, additionalProperties: true } },
  additionalProperties: true,
});

export const readSources = (): Sources => sourcesShape(readYaml(SOURCES_FILE), SOURCES_FILE);

export async function grammarLock({ gaps = [] }: { gaps?: string[] } = {}): Promise<GrammarLock> {
  const sources = readSources();
  const { catalog } = await loadCatalog({ sources, filetypes: { upstream: upstreamsShape(readYaml("tools/upstreams.yaml"), "tools/upstreams.yaml").sources.helix } });
  const { sources: pinned } = await pinSources({ catalog, installedIds: new Set(sources.grammars.map((grammar) => grammar.id)), gaps });
  const ledger = loadLedger();
  const built = pinned.filter((entry) => recordFor(ledger, entry)).map((entry) => ({ id: entry.id, url: recordFor(ledger, entry)!.url }));
  const installable = [...sources.grammars.map((grammar) => ({ id: grammar.id, url: grammar.upstream_wasm.url })), ...built];
  return { installable, pinned: pinned.map(({ id, source }) => ({ id, source })), sources };
}
