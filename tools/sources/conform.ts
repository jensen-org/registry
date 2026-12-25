import { isIndexable } from "../lua.ts";
import { bySource, compact, packageForBin, readEntries, tally } from "./common.ts";
import type { Binary, LuaValue } from "../../interfaces/sources.ts";

const PLACEHOLDERS: Record<string, string> = { $FILENAME: "{file}", $DIRNAME: "{dir}", $RELATIVE_FILEPATH: "{relative_file}", $FILEEXT: "{ext}" };

const rewrite = (args: LuaValue[], unknown: Set<string>) =>
  args.map((arg) =>
    typeof arg === "string"
      ? arg.replace(/\$[A-Z_]+/g, (token) => {
          if (Object.hasOwn(PLACEHOLDERS, token)) return PLACEHOLDERS[token]!;
          unknown.add(token);
          return token;
        })
      : arg,
  );

export function readFormatters(files: Map<string, Buffer>, packages: Binary[]) {
  const unextractable = tally();
  const unknownPlaceholders = new Set<string>();
  const ambiguous: string[] = [];
  const bins = bySource(packages);
  const { entries, unreadable, unevaluated } = readEntries(files, "lua/conform/formatters", {
    onFile(id, value, misses) {
      for (const path of new Set(misses.map((miss) => miss.split(".")[0]!))) unextractable.add(path);
      const pkg = typeof value.command === "string" ? packageForBin(bins, value.command, "Formatter", (text) => ambiguous.push(text)) : undefined;
      return compact({
        id,
        package: pkg?.id,
        command: typeof value.command === "string" ? value.command : undefined,
        args: Array.isArray(value.args) ? rewrite(value.args, unknownPlaceholders) : undefined,
        range_args: Array.isArray(value.range_args) ? rewrite(value.range_args, unknownPlaceholders) : undefined,
        stdin: typeof value.stdin === "boolean" ? value.stdin : undefined,
        cwd_markers: isIndexable(value.cwd) ? value.cwd.root_markers : undefined,
        require_cwd: typeof value.require_cwd === "boolean" ? value.require_cwd : undefined,
        exit_codes: Array.isArray(value.exit_codes) ? value.exit_codes : undefined,
        env: value.env && Object.keys(value.env).length ? value.env : undefined,
      });
    },
  });
  const formatters = entries;
  return { formatters, summary: { formatters: formatters.length, unextractable, unknown_placeholders: [...unknownPlaceholders].sort(), unreadable, unevaluated, ambiguous_packages: ambiguous } };
}
