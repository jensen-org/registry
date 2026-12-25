//! Reads the SchemaStore catalog: the schemas that name a tool's config file, and every schema as a pointer with its globs and the filetypes they reach.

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

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const basenameOf = (glob) => glob.split("/").at(-1);
const ESCAPED = /[.+^$()|{}[\]\\]/g;

export function globRegex(glob) {
  if (/[!{}[\]()]/.test(glob)) throw new Error(`the glob ${glob} uses a form the regular expression conversion does not cover`);
  const body = glob
    .replace(ESCAPED, "\\$&")
    .replace(/\*\*\//g, "\u0000")
    .replace(/\*\*/g, "\u0001")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/\u0000/g, "(.*/)?")
    .replace(/\u0001/g, ".*");
  return `(^|/)${body}$`;
}

const reaches = (glob, filetypes) => {
  const name = basenameOf(glob);
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1];
  return filetypes.filter((entry) => (entry.file_types ?? []).some((type) => type === name || (extension && type === extension))).map((entry) => entry.id);
};

export function schemaEntries(catalogText, filetypes) {
  const seen = new Set();
  const entries = [];
  const unmatched = [];
  const withoutGlobs = [];
  for (const schema of JSON.parse(catalogText).schemas) {
    if (!schema.fileMatch?.length) {
      withoutGlobs.push(schema.name);
      continue;
    }
    const id = slug(schema.name);
    if (!id || seen.has(id)) throw new Error(`the SchemaStore name ${schema.name} gives the id ${id}, which another schema already holds`);
    seen.add(id);
    const types = [...new Set(schema.fileMatch.flatMap((glob) => reaches(glob, filetypes)))].sort();
    const toml = schema.fileMatch.filter((glob) => /\.toml$/.test(basenameOf(glob)));
    if (!types.length) unmatched.push(schema.name);
    entries.push({
      id,
      url: schema.url,
      file_match: schema.fileMatch,
      ...(toml.length ? { file_match_regex: toml.map(globRegex) } : {}),
      ...(types.length ? { filetypes: types } : {}),
    });
  }
  return { entries: entries.sort((a, b) => (a.id < b.id ? -1 : 1)), unmatched, withoutGlobs };
}
