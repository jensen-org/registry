import { readModule } from "../lua.mjs";

const filetypeOf = (value) => (typeof value === "string" ? value : Array.isArray(value) && typeof value[0] === "string" ? value[0] : undefined);

export function readFiletypes(source) {
  const { scope } = readModule(source);
  const table = new Map();
  const entry = (id) => {
    if (!table.has(id)) table.set(id, { extensions: new Set(), filenames: new Set() });
    return table.get(id);
  };
  for (const [ext, value] of Object.entries(scope.get("extension") ?? {})) {
    const id = filetypeOf(value);
    if (id) entry(id).extensions.add(ext);
  }
  for (const [name, value] of Object.entries(scope.get("filename") ?? {})) {
    const id = filetypeOf(value);
    if (id) entry(id).filenames.add(name);
  }
  return { table };
}
