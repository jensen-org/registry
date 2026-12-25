//! Reads a vendor's tree-sitter query for one language from a pinned repository tree and flattens its `; inherits:` parents into one text.

const INHERITS = /^;\s*inherits:\s*(.+)$/m;

export const queryPathOf = (id: string, name: string) => `runtime/queries/${id}/${name}.scm`;

export function queryChain(files: Map<string, Buffer>, id: string, name: string, seen = new Set<string>(), missing: string[] = []): { path: string; text: string }[] {
  const path = queryPathOf(id, name);
  const bytes = files.get(path);
  if (!bytes || seen.has(path)) return [];
  seen.add(path);
  const text = bytes.toString("utf8");
  const parents = (INHERITS.exec(text)?.[1] ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  const inherited = parents.flatMap((parent) => {
    const optional = parent.endsWith("?");
    const parentId = optional ? parent.slice(0, -1) : parent;
    const chain = queryChain(files, parentId, name, seen, missing);
    if (!files.has(queryPathOf(parentId, name)) && !optional) missing.push(`${path} inherits ${parent}, which holds no ${name}.scm, and Helix reads a missing parent as empty`);
    return chain;
  });
  return [...inherited, { path, text }];
}

export const joinChain = (texts: string[]) => texts.map((text) => text.replace(INHERITS, "").trim()).filter(Boolean).join("\n\n");

export function flattenedQuery(files: Map<string, Buffer>, id: string, name: string) {
  const missing: string[] = [];
  const chain = queryChain(files, id, name, new Set(), missing);
  const text = joinChain(chain.map((entry) => entry.text));
  return text ? { text: `${text}\n`, paths: chain.map((entry) => entry.path), missing } : undefined;
}
