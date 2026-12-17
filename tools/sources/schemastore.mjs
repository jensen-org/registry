const normal = (text) => String(text).toLowerCase().replace(/[^a-z0-9]/g, "");
const literal = (pattern) => pattern.replace(/^\*\*\//, "");
const plain = (name) => !/[*?[\]{}/]/.test(name);

export function schemaStoreLookup(catalogText) {
  const bySubject = new Map();
  for (const schema of JSON.parse(catalogText).schemas) {
    const basename = schema.url.split("/").at(-1).replace(/\.(schema\.)?json$/, "");
    const names = (schema.fileMatch ?? []).map(literal).filter(plain);
    for (const key of new Set([normal(schema.name), normal(basename)])) bySubject.set(key, [...(bySubject.get(key) ?? []), { url: schema.url, names }]);
  }
  return bySubject;
}

export function configNames(lookup, ...subjects) {
  const found = new Map();
  for (const subject of subjects.filter(Boolean)) for (const schema of lookup.get(normal(subject)) ?? []) found.set(schema.url, schema);
  if (found.size > 1) throw new Error(`SchemaStore names ${found.size} schemas for ${subjects.join(" or ")}: ${[...found.keys()].join(", ")}`);
  const [schema] = found.values();
  return schema?.names.length ? schema.names : undefined;
}
