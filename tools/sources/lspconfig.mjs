import { readModule } from "../lua.mjs";

const flat = (value) => (Array.isArray(value) ? value.flatMap(flat) : typeof value === "string" ? [value] : []);

export function readServerRoot(files, name) {
  const bytes = files.get(`lsp/${name}.lua`);
  if (!bytes) return { missing: true };
  const { value } = readModule(bytes.toString("utf8"));
  if (!value) throw new Error(`nvim-lspconfig lsp/${name}.lua returns no table`);
  const markers = [...new Set(flat(value.root_markers))];
  return markers.length ? { markers, workspaceRequired: value.workspace_required === true } : undefined;
}
