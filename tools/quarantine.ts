//! Typed reasons an entry ships unavailable instead of failing the run or vanishing.

import type { Cause } from "../types/common.ts";

type Detail = Partial<Record<string, string>>;

const FIELD_CAUSES: Record<string, Cause> = { package_binary: "package_binary", filetype: "unknown_language" };

export function unavailableOf(missing: string[], detail: Detail = {}): { cause: Cause; detail: string }[] {
  const fields = missing.filter((name) => !Object.hasOwn(FIELD_CAUSES, name));
  return [
    ...(fields.length ? [{ cause: "missing_field" as const, detail: fields.map((name) => (detail[name] ? `${name}: ${detail[name]}` : name)).join("; ") }] : []),
    ...missing.filter((name) => Object.hasOwn(FIELD_CAUSES, name)).map((name) => ({ cause: FIELD_CAUSES[name]!, detail: detail[name] ?? name })),
  ];
}

export const quarantined = <Entry extends object>(entry: Entry, missing: string[], detail: Detail) => ({ ...entry, runnable: false, unavailable: unavailableOf(missing, detail) });
