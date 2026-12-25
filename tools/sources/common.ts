import { thrown } from "../../lib.ts";
import { ForbiddenKey, dropShiftedArrays, isIndexable, readModule, type LuaTable } from "../lua.ts";

export const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Droppable<Value> = undefined extends Value ? true : null extends Value ? true : [Value] extends [readonly unknown[]] ? true : false;
export type Compacted<Source> = { [Key in keyof Source as Droppable<Source[Key]> extends true ? never : Key]: Source[Key] } & { [Key in keyof Source as Droppable<Source[Key]> extends true ? Key : never]?: NonNullable<Source[Key]> };

export function compact<Source extends object>(object: Source): Compacted<Source>;
export function compact(object: object): object {
  return Object.fromEntries(Object.entries(object).filter(([, value]: [string, unknown]) => value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0)));
}

export const asList = <Value>(value: Value) => (Array.isArray(value) ? value : value && typeof value === "object" && Object.keys(value).length === 0 ? [] : undefined);

export function tally() {
  const counts = new Map<string, number>();
  return {
    add(field: string) {
      counts.set(field, (counts.get(field) ?? 0) + 1);
    },
    toJSON: () => Object.fromEntries([...counts].sort(([a], [b]) => byText(a, b))),
  };
}

export function readEntries<Entry>(files: Map<string, Buffer>, directory: string, { onFile }: { onFile: (id: string, value: LuaTable, misses: string[]) => Entry }) {
  const prefix = `${directory}/`;
  const names = [...files.keys()].filter((path) => path.startsWith(prefix) && path.endsWith(".lua") && !path.slice(prefix.length).includes("/")).sort(byText);
  const unreadable: string[] = [];
  const unevaluated: string[] = [];
  const entries: Entry[] = [];
  for (const path of names) {
    const id = path.slice(prefix.length, -".lua".length);
    try {
      const { value, misses } = readModule(files.get(path)!.toString("utf8"));
      if (!isIndexable(value)) {
        unevaluated.push(`${path}: it does not return a table the reader can evaluate`);
        continue;
      }
      entries.push(onFile(id, dropShiftedArrays(value, misses), misses));
    } catch (error) {
      if (error instanceof ForbiddenKey) throw error;
      unreadable.push(`${path}: ${thrown(error).message}`);
    }
  }
  return { entries, unreadable, unevaluated };
}

export type Binary = { id: string; bin?: object; categories?: string[] };

export function bySource<Package extends Binary>(packages: Package[]) {
  const map = new Map<string, Package[]>();
  for (const pkg of packages) {
    for (const name of Object.keys(pkg.bin ?? {})) {
      if (!map.has(name)) map.set(name, []);
      map.get(name)!.push(pkg);
    }
  }
  return map;
}

export function packageForBin<Package extends Binary>(map: Map<string, Package[]>, bin: string, category: string, onAmbiguous: (line: string) => void): Package | undefined {
  const candidates = map.get(bin) ?? [];
  const inCategory = candidates.filter((pkg) => pkg.categories?.includes(category));
  const chosen = inCategory.length ? inCategory : candidates;
  const named = chosen.filter((pkg) => pkg.id === bin);
  if (chosen.length > 1 && named.length === 1) return named[0];
  if (chosen.length > 1) {
    onAmbiguous(`${bin} (${category}): ${chosen.map((pkg) => pkg.id).join(", ")}`);
    return undefined;
  }
  return chosen[0];
}
