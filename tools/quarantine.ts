//! Typed reasons an entry ships unavailable instead of failing the run or vanishing.

const FIELD_CAUSES = { package_binary: "package_binary", filetype: "unknown_language" };

export function unavailableOf(missing, detail = {}) {
  const fields = missing.filter((name) => !(name in FIELD_CAUSES));
  return [
    ...(fields.length ? [{ cause: "missing_field", detail: fields.map((name) => (detail[name] ? `${name}: ${detail[name]}` : name)).join("; ") }] : []),
    ...missing.filter((name) => name in FIELD_CAUSES).map((name) => ({ cause: FIELD_CAUSES[name], detail: detail[name] ?? name })),
  ];
}

export const quarantined = (entry, missing, detail) => ({ ...entry, runnable: false, unavailable: unavailableOf(missing, detail) });
