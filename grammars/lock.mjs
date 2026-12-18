//! The grammar lock seen by the tools generator: which grammars install from an upstream wasm or a registry build, and which are only pinned sources.

import { readYaml } from "../lib.mjs";
import { loadLedger, recordFor } from "./built.mjs";
import { SOURCES_FILE, loadCatalog } from "./discover.mjs";
import { pinSources } from "./pins.mjs";

export async function grammarLock({ gaps = [] } = {}) {
  const sources = readYaml(SOURCES_FILE);
  const { catalog } = await loadCatalog({ sources, filetypes: { upstream: readYaml("tools/upstreams.yaml").sources.helix } });
  const { sources: pinned } = await pinSources({ catalog, installedIds: new Set(sources.grammars.map((grammar) => grammar.id)), gaps });
  const ledger = loadLedger();
  const built = pinned.filter((entry) => recordFor(ledger, entry)).map((entry) => ({ id: entry.id, url: recordFor(ledger, entry).url }));
  const installable = [...sources.grammars.map((grammar) => ({ id: grammar.id, url: grammar.upstream_wasm.url })), ...built];
  return { installable, pinned: pinned.map(({ id, source }) => ({ id, source })), sources };
}
