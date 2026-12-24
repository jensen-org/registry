//! Reads the playbook presets and vocabulary entries into their index lists.
import { loadEntries } from "../lib.mjs";

const DEFINITIONS = { playbooks: "playbookEntry", vocabulary: "vocabularyEntry" };

export function playbookLists({ check, problems }) {
  const read = (folder) => loadEntries(folder).map(({ entry }) => (problems.push(...check(folder, DEFINITIONS[folder])(entry, `${folder}/${entry.id}`)), entry));
  return Object.fromEntries(Object.keys(DEFINITIONS).map((folder) => [folder, read(folder)]));
}
