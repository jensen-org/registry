//! Reads the environment vocabulary entries into their index list.

import { loadEntries } from "../lib.mjs";

export function trackVocabulary({ check, problems }) {
  return loadEntries("vocabulary").map(({ entry }) => (problems.push(...check("vocabulary", "vocabularyEntry")(entry, `vocabulary/${entry.id}`)), entry));
}
