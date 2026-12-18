import { readModule } from "../lua.mjs";
import { asList, byText, compact } from "./common.mjs";

const read = (files, path) => {
  const file = files.get(path);
  if (!file) throw new Error(`mason-nvim-dap has no ${path}, so its layout changed`);
  return readModule(file.toString("utf8"));
};

export function flatAdapter(raw) {
  if (!raw || typeof raw !== "object") return undefined;
  const { command, executable, ...rest } = raw;
  const program = executable ?? { command };
  const bin = program.command?.bin ?? raw.bin;
  const adapter = compact({
    ...rest,
    ...(bin ? { bin } : {}),
    ...(executable?.args ?? raw.args ? { args: asList(executable?.args ?? raw.args) } : {}),
  });
  return Object.keys(adapter).length ? adapter : undefined;
}

export function typedConfigurations(configurations) {
  if (!Array.isArray(configurations)) return undefined;
  return configurations.map((configuration) => ({ ...configuration, ...("args" in configuration ? { args: asList(configuration.args) } : {}) }));
}

export function programKind(configurations) {
  const launches = (configurations ?? []).filter((configuration) => configuration.request === "launch");
  if (!launches.length) return undefined;
  return launches.every((configuration) => typeof configuration.program === "string") ? "source" : undefined;
}

export function readDebuggers(files, packages) {
  const base = "lua/mason-nvim-dap/mappings";
  const table = (value, what) => {
    if (!value || typeof value !== "object") throw new Error(`mason-nvim-dap ${what} is not a table, so its layout changed`);
    return value;
  };
  const toPackage = table(read(files, `${base}/source.lua`).scope.get("M")?.nvim_dap_to_package, "source.lua nvim_dap_to_package");
  const filetypes = table(read(files, `${base}/filetypes.lua`).value, "filetypes.lua");
  const configurations = table(read(files, `${base}/configurations.lua`).value, "configurations.lua");
  const known = new Set(packages.map((pkg) => pkg.id));
  const unextractable = [];
  const debuggers = Object.keys(toPackage)
    .sort(byText)
    .map((id) => {
      const adapterFile = `${base}/adapters/${id}.lua`;
      if (!files.has(adapterFile)) unextractable.push(`${id}: mason-nvim-dap has no adapter file`);
      const { value, misses } = files.has(adapterFile) ? read(files, adapterFile) : { value: undefined, misses: [] };
      for (const miss of misses) unextractable.push(`${id}.${miss}`);
      const adapter = flatAdapter(value);
      const configs = typedConfigurations(configurations[id]);
      return compact({
        id,
        package: known.has(toPackage[id]) ? toPackage[id] : undefined,
        filetypes: Array.isArray(filetypes[id]) ? filetypes[id] : undefined,
        adapter,
        configurations: configs,
        program_kind: programKind(configs),
      });
    });
  return { debuggers, summary: { debuggers: debuggers.length, unextractable } };
}
