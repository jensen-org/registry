import { isIndexable, readModule } from "../lua.ts";

const flat = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap(flat) : typeof value === "string" ? [value] : []);

export function readServerRoot(files: Map<string, Buffer>, name: string) {
  const bytes = files.get(`lsp/${name}.lua`);
  if (!bytes) return { missing: true };
  const { value } = readModule(bytes.toString("utf8"));
  if (!value) throw new Error(`nvim-lspconfig lsp/${name}.lua returns no table`);
  const table = isIndexable(value) ? value : undefined;
  const markers = [...new Set(flat(table?.root_markers))];
  return markers.length ? { markers, workspaceRequired: table?.workspace_required === true } : undefined;
}
