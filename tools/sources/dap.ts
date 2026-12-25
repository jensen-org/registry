import { isIndexable, readModule } from "../lua.ts";
import { asList, byText, compact } from "./common.ts";
import type { LuaTable, LuaValue } from "../../interfaces/sources.ts";

const read = (files: Map<string, Buffer>, path: string) => {
  const file = files.get(path);
  if (!file) throw new Error(`mason-nvim-dap has no ${path}, so its layout changed`);
  return readModule(file.toString("utf8"));
};

const field = (holder: LuaValue, key: string) => (isIndexable(holder) ? holder[key] : undefined);

export function flatAdapter(raw: LuaValue) {
  if (!isIndexable(raw)) return undefined;
  const { command, executable, ...rest } = raw;
  const program = executable ?? { command };
  const bin = field(field(program, "command"), "bin") ?? raw.bin;
  const args = field(executable, "args") ?? raw.args;
  const adapter: object = compact({
    ...rest,
    ...(bin ? { bin } : {}),
    ...(args ? { args: asList(args) } : {}),
  });
  return Object.keys(adapter).length ? adapter : undefined;
}

export function typedConfigurations(configurations: LuaValue) {
  if (!Array.isArray(configurations)) return undefined;
  return configurations.map((configuration): Record<string, unknown> => {
    if (!isIndexable(configuration)) throw new TypeError("a mason-nvim-dap configuration is not a table");
    return { ...configuration, ...("args" in configuration ? { args: asList(configuration.args) } : {}) };
  });
}

export function programKind(configurations: Record<string, unknown>[] | undefined) {
  const launches = (configurations ?? []).filter((configuration) => configuration.request === "launch");
  if (!launches.length) return undefined;
  return launches.every((configuration) => typeof configuration.program === "string") ? "source" : undefined;
}

export function readDebuggers(files: Map<string, Buffer>, packages: { id: string }[]) {
  const base = "lua/mason-nvim-dap/mappings";
  const table = (value: unknown, what: string): LuaTable => {
    if (!isIndexable(value)) throw new Error(`mason-nvim-dap ${what} is not a table, so its layout changed`);
    return value;
  };
  const toPackage = table(field(read(files, `${base}/source.lua`).scope.get("M"), "nvim_dap_to_package"), "source.lua nvim_dap_to_package");
  const filetypes = table(read(files, `${base}/filetypes.lua`).value, "filetypes.lua");
  const configurations = table(read(files, `${base}/configurations.lua`).value, "configurations.lua");
  const known = new Set(packages.map((pkg) => pkg.id));
  const unextractable: string[] = [];
  const debuggers = Object.keys(toPackage)
    .sort(byText)
    .map((id) => {
      const adapterFile = `${base}/adapters/${id}.lua`;
      if (!files.has(adapterFile)) unextractable.push(`${id}: mason-nvim-dap has no adapter file`);
      const { value, misses } = files.has(adapterFile) ? read(files, adapterFile) : { value: undefined, misses: [] };
      for (const miss of misses) unextractable.push(`${id}.${miss}`);
      const adapter = flatAdapter(value);
      const configs = typedConfigurations(configurations[id]);
      const owner = toPackage[id];
      const listed = filetypes[id];
      return compact({
        id,
        package: typeof owner === "string" && known.has(owner) ? owner : undefined,
        filetypes: Array.isArray(listed) ? listed.map(String) : undefined,
        adapter,
        configurations: configs,
        program_kind: programKind(configs),
      });
    });
  return { debuggers, summary: { debuggers: debuggers.length, unextractable } };
}
