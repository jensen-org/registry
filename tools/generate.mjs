import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, SCHEMA_VERSION, dump, dumpLines, entryFiles, factorShared, pMap, readYaml, sha256 } from "../lib.mjs";
import { grammarLock } from "../grammars/lock.mjs";
import { applyExceptions, listServers, loadExceptions } from "./exceptions.mjs";
import { loadCodeLoading, markTables } from "./codeloading.mjs";
import { unverifiedInterpreterKeys } from "./interpreters.mjs";
import { grammarResolver, harmonizer, reachable, resolveAll } from "./harmonize.mjs";
import { readFormatters } from "./sources/conform.mjs";
import { bySource, byText, compact, packageForBin } from "./sources/common.mjs";
import { readDebuggers } from "./sources/dap.mjs";
import { downloadDigest, hashicorpDigests, masonRegistry, rawText, releaseDigests, repoFiles, sidecarDigest } from "./sources/fetch.mjs";
import { lspconfigServers } from "./sources/lspservers.mjs";
import { quarantined } from "./quarantine.mjs";
import { readHelixSource } from "./sources/helix.mjs";
import { fenceTable, linguistFenceNames, PROBES } from "./sources/fences.mjs";
import { flattenedQuery } from "./sources/editorqueries.mjs";
import { defaultIo as queryIo, grammarJsonOf, nodeTypesOf } from "../grammars/queries.mjs";
import { FIELDS, REQUIRED, bracketsOfNodeTypes, commentsOfGrammar, conflictLines, configurationClaims, configurationOf, coverage, hasCommentNode, isStated, missingFields } from "./sources/langconfig.mjs";
import { joinGrammars, linguistCatalog, treeSitterCatalog, vscodeCatalog } from "./sources/grammarjoin.mjs";
import { readVscodeLanguages } from "./sources/vscode.mjs";
import { readLinters } from "./sources/lint.mjs";
import { helixFormatterLanguages, readNonels } from "./sources/nonels.mjs";
import { readServerRoot } from "./sources/lspconfig.mjs";
import { linguistLockFiles, linguistLookup, linguistNames, linguistRuleLists, programmingExtensions } from "./sources/linguist.mjs";
import { configNames, schemaEntries, schemaStoreLookup } from "./sources/schemastore.mjs";
import { readEmmetLanguages } from "./sources/emmet.mjs";
import { INDEX_PATH, readSettingsSchemas } from "./sources/settings.mjs";
import { buildPackages } from "./sources/mason.mjs";
import { withInstallClass } from "./sources/installclass.mjs";
import { buildNpmPackages } from "./sources/npmpins.mjs";
import { buildReleasePackages } from "./sources/releases.mjs";

export const DERIVED = ["packages", "servers", "formatters", "linters", "debuggers", "filetypes", "toolchains", "schemas", "provenance"].map((name) => `tools/${name}.yaml`).concat("rules/lock-files.yaml", "rules/linguist-lists.yaml");

const NO_PAIR = { not_applicable: "its tree-sitter grammar declares no paired bracket tokens" };
const NO_COMMENT = { not_applicable: "its tree-sitter grammar declares no comment node" };

export const HELIX_LICENSE = "MPL-2.0";
export const HELIX_OUTPUTS = ["tools/servers.yaml", "tools/filetypes.yaml"];

export function requiresOf(pkg, clients) {
  const wanted = new Map();
  const want = (runtime, phase, program) => {
    const key = `${runtime}:${phase}`;
    const held = wanted.get(key) ?? { runtime, programs: [], phase };
    if (!held.programs.includes(program)) held.programs.push(program);
    wanted.set(key, held);
  };
  const source = clients.get(pkg.source);
  if (source) {
    want(source.runtime, "install", source.program);
    if (source.runs) want(source.runtime, "run", source.runs);
  }
  for (const bin of Object.values(pkg.bin ?? {})) {
    const client = clients.get(bin.client);
    if (client && client !== source) want(client.runtime, "run", client.program);
  }
  const found = [...wanted.values()].map((entry) => ({ ...entry, programs: entry.programs.sort(byText) }));
  for (const entry of found) { const need = entry.runtime === "node" ? entry.phase === "run" && pkg.qualifiers?.node : entry.runtime === "ruby" && pkg.qualifiers?.ruby; if (need) entry.constraint = need; }
  return found.length ? found.sort((a, b) => byText(`${a.runtime}:${a.phase}`, `${b.runtime}:${b.phase}`)) : undefined;
}

const clientRequires = () => new Map(entryFiles("clients").map((path) => readYaml(path)).filter((client) => client.requires).map((client) => [client.id, client.requires]));

export function toolchainBases(clientFiles) {
  const byRuntime = new Map();
  for (const client of clientFiles.filter((entry) => entry.requires)) {
    const { runtime, program, runs, probe } = client.requires;
    const held = byRuntime.get(runtime) ?? { id: runtime, programs: new Set(), probes: [] };
    held.programs.add(program);
    if (runs) held.programs.add(runs);
    held.probes.push({ launcher: client.kind === "launcher", probe: probe ?? [program, "--version"], id: client.id });
    byRuntime.set(runtime, held);
  }
  return [...byRuntime.values()]
    .map(({ id, programs, probes }) => ({ id, programs: [...programs].sort(byText), probe: probes.sort((a, b) => Number(b.launcher) - Number(a.launcher) || byText(a.id, b.id))[0].probe }))
    .sort((a, b) => byText(a.id, b.id));
}

const LINGUIST_GENERATED = "lib/linguist/generated.rb";

export function lockFilesOf(ruby, clientFiles, pin) {
  const linguist = linguistLockFiles(ruby);
  if (!linguist.names.length) throw new Error(`${LINGUIST_GENERATED} yields no lock file name, its shape changed`);
  const declared = clientFiles.flatMap((client) => client.lock_files ?? []);
  const upstream = { repo: pin.repo, sha: pin.sha, path: LINGUIST_GENERATED, also: "clients/*.yaml lock_files" };
  return { value: { schema_version: SCHEMA_VERSION, upstream, lock_files: [...new Set([...linguist.names, ...declared])].sort(byText) }, open: linguist.open };
}

const DIGESTS_LOCK = "tools/digests.yaml";

const previousDigests = () => new Map(Object.entries(existsSync(join(ROOT, DIGESTS_LOCK)) ? readYaml(DIGESTS_LOCK).digests : {}));

const SETTINGS_LOCK = "tools/settings_sources.yaml";

export const settingsPinned = () => existsSync(join(ROOT, SETTINGS_LOCK));

const previousSettingsPins = () => new Map(settingsPinned() ? readYaml(SETTINGS_LOCK).sources.map((pin) => [pin.url, { commit: pin.commit, sha256: pin.sha256 }]) : []);

const union = (lists) => [...new Set(lists.flat())].sort(byText);

const rootOf = (markers) => (markers.length ? { markers } : undefined);

export function serverEntries(helix, packages, ambiguous = []) {
  const bins = bySource(packages);
  return helix.servers
    .map((server) => {
      const languages = helix.languages.filter((language) => (language.servers ?? []).some((link) => link.id === server.id));
      return compact({
        id: server.id,
        package: packageForBin(bins, server.command, "LSP", (text) => ambiguous.push(text))?.id,
        cmd: [server.command, ...(server.args ?? [])],
        filetypes: languages.map((language) => language.id).sort(byText),
        root: rootOf(union(languages.map((language) => language.roots ?? []))),
        settings: server.settings && Object.keys(server.settings).length ? server.settings : undefined,
      });
    })
    .filter((entry) => entry.filetypes?.length);
}

export function harmonized(entries, packages, resolve, evidence, byCommand, commandOf) {
  const languages = new Map(packages.map((pkg) => [pkg.id, pkg.languages ?? []]));
  const dropped = [];
  const joined = [];
  const kept = entries.flatMap((entry) => {
    const own = resolveAll(entry.filetypes ?? [], resolve, ...evidence).resolved;
    const fromPackage = resolveAll(entry.package ? (languages.get(entry.package) ?? []) : [], resolve, ...evidence).resolved;
    const fromCommand = resolveAll(entry.package ? [] : (byCommand.get(commandOf(entry)) ?? []), resolve, ...evidence).resolved;
    const ids = union([...own.values(), ...(own.size ? [] : [...fromPackage.values()]), ...fromCommand.values()]);
    if (!ids.length) {
      dropped.push(entry.id);
      return [];
    }
    if (fromCommand.size) joined.push(entry.id);
    const { id, package: pkg, filetypes, ...rest } = entry;
    return [{ id, package: pkg, filetypes: ids, ...rest }];
  });
  return { kept, dropped, joined };
}

export async function generate(upstreams, { repin = false, pinned = false } = {}) {
  const { mason, sources } = upstreams;
  const registry = await masonRegistry(mason);
  const built = await buildPackages(registry, {
    digests: { github: releaseDigests, hashicorp: hashicorpDigests, sidecar: sidecarDigest, download: downloadDigest },
    known: previousDigests(),
    pinned,
  });
  const programs = clientRequires();
  const released = [...(await buildReleasePackages(upstreams.releases)), ...(await buildNpmPackages(upstreams.npm))];
  for (const pkg of released) if (built.packages.some((entry) => entry.id === pkg.id)) throw new Error(`tools/upstreams.yaml: ${pkg.id} repeats a package of the Mason registry`);
  const ordered = [...built.packages, ...released].sort((a, b) => byText(a.id, b.id));
  const exceptions = loadExceptions();
  const needs = applyExceptions({ requirement: (await withInstallClass(ordered)).map((pkg) => {
    const requires = requiresOf(pkg, programs);
    return requires ? { ...pkg, requires } : pkg;
  }) }, exceptions, ["requirement"]);
  if (needs.problems.length) throw new Error(needs.problems.join("\n"));
  const packages = needs.tables.requirement;
  const archives = Object.fromEntries(await pMap(["lspconfig", "conform", "lint", "dap", "nonels"], async (name) => [name, await repoFiles(sources[name].repo, sources[name].sha)]));

  const everything = await readHelixSource(sources.helix);
  const lock = await grammarLock();
  const registryGrammars = [...lock.installable, ...lock.pinned];
  const grammarOf = grammarResolver(everything.grammars, registryGrammars);
  const vscode = await readVscodeLanguages(sources.vscode);
  const linguistText = await rawText(sources.linguist.repo, sources.linguist.sha, "lib/linguist/languages.yml");
  const lockFiles = lockFilesOf(await rawText(sources.linguist.repo, sources.linguist.sha, LINGUIST_GENERATED), entryFiles("clients").map((path) => readYaml(path)), sources.linguist);
  const fromHelix = everything.languages.filter(reachable);
  const used = new Set(fromHelix.map((language) => grammarOf(language.grammar)?.id));
  const pinSources = new Map([
    ...lock.pinned.map((entry) => [entry.id, entry.source]),
    ...lock.sources.grammars.map((entry) => [entry.id, { repo: `https://github.com/${entry.repo}`, revision: entry.revision, location: entry.location }]),
  ]);
  const orphans = registryGrammars.filter((entry) => !used.has(entry.id));
  const grammarJoin = joinGrammars({
    grammarIds: orphans.map((entry) => entry.id),
    languages: fromHelix,
    catalogs: [
      { source: "Linguist", entries: linguistCatalog(linguistText) },
      { source: "VS Code", entries: vscodeCatalog(vscode) },
      { source: "tree-sitter.json", entries: await treeSitterCatalog({ grammars: orphans.map((entry) => ({ id: entry.id, source: pinSources.get(entry.id) })), raw: queryIo.raw }) },
    ],
  });
  const movedKeys = new Set(grammarJoin.moves.map(({ key, from }) => `${from}\0${key}`));
  const withoutTaken = (language) => ({ ...language, file_types: (language.file_types ?? []).filter((key) => !movedKeys.has(`${language.id}\0${key}`)), globs: (language.globs ?? []).filter((key) => !movedKeys.has(`${language.id}\0${key}`)) });
  const helix = { ...everything, languages: [...fromHelix, ...grammarJoin.joined.map(({ joined, ...language }) => language)].map(withoutTaken) };
  listServers(helix.languages, exceptions);
  const resolve = harmonizer(helix.languages);
  const resolveLanguage = harmonizer(helix.languages);
  const linguist = linguistLookup(linguistText);
  const evidence = [(term) => linguist.get(String(term).toLowerCase())];

  for (const pkg of packages) {
    const ids = union([...resolveAll(pkg.languages ?? [], resolve, ...evidence).resolved.values()]);
    if (ids.length) pkg.filetypes = ids;
  }
  const formatters = readFormatters(archives.conform, packages);
  const linters = readLinters(archives.lint, packages);
  const debuggers = readDebuggers(archives.dap, packages);
  const ambiguousServers = [];
  const servers = serverEntries(helix, packages, ambiguousServers);
  const withPackage = new Set(servers.filter((entry) => entry.package).map((entry) => entry.id));
  const installable = new Set(helix.languages.filter((language) => (language.servers ?? []).some((link) => withPackage.has(link.id))).map((language) => language.id));
  const lsp = lspconfigServers({ files: archives.lspconfig, packages, linked: new Set(servers.map((entry) => entry.package).filter(Boolean)), taken: new Set(servers.map((entry) => entry.id)), installable, resolve, evidence });
  servers.push(...lsp.servers);
  const nonels = readNonels(archives.nonels);
  const helixCommands = helixFormatterLanguages(helix.languages);
  const formatterTerms = new Map();
  for (const terms of [nonels.formatter, helixCommands]) for (const [command, list] of terms) formatterTerms.set(command, union([formatterTerms.get(command) ?? [], list]));
  const formatterSet = harmonized(formatters.formatters, packages, resolve, evidence, formatterTerms, (entry) => entry.command);
  const linterSet = harmonized(linters.linters, packages, resolve, evidence, nonels.linter, (entry) => entry.cmd);
  const debuggerSet = harmonized(debuggers.debuggers, packages, resolve, evidence, new Map(), () => undefined);
  const catalogText = await rawText(sources.schemastore.repo, sources.schemastore.sha, "src/api/json/catalog.json");
  const schemaStore = schemaStoreLookup(catalogText);
  const withConfig = (entries) => entries.map((entry) => {
    const names = configNames(schemaStore, entry.id, entry.package);
    return names ? { ...entry, config: names } : entry;
  });
  const generated = { server: servers, formatter: withConfig(formatterSet.kept), linter: withConfig(linterSet.kept), debugger: debuggerSet.kept };

  const first = applyExceptions({ ...generated, interpreter: [], toolchain: toolchainBases(entryFiles("clients").map((path) => readYaml(path))) }, exceptions, ["server", "formatter", "linter", "debugger", "package", "interpreter", "toolchain"]);
  const provenance = { server: {}, formatter: {}, linter: {}, debugger: {}, interpreter: {}, toolchain: {}, filetype: {}, package: {} };
  const note = (kind, id, field, source) => {
    provenance[kind][id] = { ...provenance[kind][id], [field]: source };
  };
  for (const kind of ["formatter", "linter"]) for (const entry of generated[kind]) if (entry.config) note(kind, entry.id, "config", "schemastore");
  for (const { table, id, field, source } of [...needs.notes, ...first.notes]) note(table, id, field, source);
  const { interpreter: interpreters, toolchain: toolchains, ...applied } = first.tables;
  const programming = programmingExtensions(linguistText);
  const marked = markTables({ formatter: applied.formatter, linter: applied.linter, debugger: applied.debugger, server: applied.server }, { rules: loadCodeLoading(), programming });
  const merged = { ...applied, ...marked };
  const indexLua = archives.lspconfig.get(INDEX_PATH)?.toString("utf8");
  if (!indexLua) throw new Error(`nvim-lspconfig ${sources.lspconfig.sha} has no ${INDEX_PATH}`);
  const lspconfigOf = new Map(packages.filter((pkg) => pkg.lspconfig).map((pkg) => [pkg.id, pkg.lspconfig]));
  const wanted = new Set(merged.server.map((entry) => lspconfigOf.get(entry.package)).filter(Boolean));
  const settings = await readSettingsSchemas(indexLua, wanted, { known: previousSettingsPins(), repin });
  merged.server = merged.server.map((entry) => {
    const schema = settings.schemas.get(lspconfigOf.get(entry.package));
    return schema ? { ...entry, settings_schema: schema } : entry;
  });

  const rootGaps = [];
  merged.server = merged.server.map((entry) => {
    const lsp = lspconfigOf.get(entry.package);
    let root = entry.root;
    if (!root && lsp) {
      const found = readServerRoot(archives.lspconfig, lsp);
      if (found?.missing) rootGaps.push(`${entry.id}: lsp/${lsp}.lua`);
      else if (found) {
        root = { markers: found.markers, pick: "nearest", ...(found.workspaceRequired ? { when_none: "not-offered" } : {}) };
        note("server", entry.id, "root", "lspconfig");
      }
    } else if (root) note("server", entry.id, "root", "helix");
    return { ...entry, ...(root ? { root } : {}) };
  });

  const helixFiles = await repoFiles(sources.helix.repo, sources.helix.sha);
  const queryOf = (id) => {
    const path = `runtime/queries/${id}/highlights.scm`;
    const bytes = helixFiles.get(path);
    if (!bytes || !bytes.toString("utf8").trim()) return undefined;
    const inherits = /^;\s*inherits:\s*(.+)$/m.exec(bytes.toString("utf8"))?.[1].split(",").map((name) => name.trim()).filter(Boolean) ?? [];
    return { inherits, ref: { url: `https://raw.githubusercontent.com/${sources.helix.repo}/${sources.helix.sha}/${path}`, sha256: sha256(bytes) } };
  };
  const highlightsOf = (id, seen = new Set()) => {
    const query = queryOf(id);
    if (!query || seen.has(id)) return [];
    seen.add(id);
    const chain = [...query.inherits.flatMap((parent) => highlightsOf(parent, seen)), query.ref];
    return chain.filter((ref, index) => chain.findIndex((other) => other.sha256 === ref.sha256) === index);
  };
  const serverIds = new Set(merged.server.map((entry) => entry.id));
  const grammarGaps = [];
  const markerGaps = [];
  const aliasesOf = new Map();
  const languageIds = new Set(helix.languages.map((language) => language.id));
  for (const { name, names } of linguistNames(linguistText)) {
    const { ids, how } = resolveLanguage(name, ...evidence);
    if (ids.length !== 1 || !["name", "language_id", "injection"].includes(how)) continue;
    aliasesOf.set(ids[0], union([...(aliasesOf.get(ids[0]) ?? []), ...names.filter((term) => term !== ids[0] && !languageIds.has(term))]));
  }
  const fence = linguistFenceNames(linguistNames(linguistText), resolveLanguage, evidence);
  const nvimFiles = await repoFiles(sources.nvimts.repo, sources.nvimts.sha);
  const { claims, unmatched, ignored } = configurationClaims({ languages: helix.languages, vscode, resolve: resolveLanguage, highlights: (id) => flattenedQuery(helixFiles, id, "highlights")?.text, nvimHighlights: (id) => flattenedQuery(nvimFiles, id, "highlights")?.text });
  const stated = configurationOf(claims);
  const lacking = helix.languages.filter((language) => !isStated(stated.get(language.id)?.configuration.brackets) || !isStated(stated.get(language.id)?.configuration.comments));
  await pMap(lacking, async (language) => {
    const source = pinSources.get(grammarOf(language.grammar)?.id);
    const nodeTypes = source ? await nodeTypesOf(source) : null;
    if (!nodeTypes) return;
    const found = bracketsOfNodeTypes(nodeTypes);
    const grammarJson = hasCommentNode(nodeTypes) ? await grammarJsonOf(source) : null;
    const derived = grammarJson ? commentsOfGrammar(grammarJson) : {};
    claims.get(language.id).grammar = {
      ...(isStated(stated.get(language.id).configuration.brackets) ? {} : Object.keys(found).length ? found : { brackets: NO_PAIR, autoClosingPairs: NO_PAIR, surroundingPairs: NO_PAIR }),
      ...(!hasCommentNode(nodeTypes) ? { comments: NO_COMMENT } : Object.keys(derived).length ? { comments: derived } : {}),
    };
  }, { concurrency: 8 });
  const configurations = configurationOf(claims);
  for (const [id, entry] of configurations) for (const [field, source] of Object.entries(entry.provenance)) note("filetype", id, `configuration.${field}`, source);
  const emmetIds = new Set();
  const emmetUnmatched = [];
  for (const vscodeId of await readEmmetLanguages(sources.vscode)) {
    const { ids } = resolveLanguage(vscodeId, ...evidence);
    if (ids.length === 1 && languageIds.has(ids[0])) emmetIds.add(ids[0]);
    else emmetUnmatched.push(vscodeId);
  }
  const generatedFiletypes = helix.languages
    .map((language) => {
      const grammar = grammarOf(language.grammar);
      if (!grammar) grammarGaps.push(`${language.id}: ${language.grammar}`);
      else if (grammar.how !== "name") note("filetype", language.id, "grammar", `registry grammar sharing the repository of Helix grammar ${language.grammar}`);
      const plain = (language.roots ?? []).filter((marker) => !/[*?[]/.test(marker));
      for (const marker of (language.roots ?? []).filter((entry) => !plain.includes(entry))) markerGaps.push(`${language.id}: ${marker}`);
      return compact({
        id: language.id,
        language_id: language.language_id,
        file_types: language.file_types,
        globs: language.globs,
        shebangs: language.shebangs,
        aliases: aliasesOf.get(language.id),
        servers: [...new Set([...(language.servers ?? []).map((link) => link.id), ...(lsp.links.get(language.id) ?? [])])].filter((id) => serverIds.has(id)),
        highlights: highlightsOf(language.id),
        grammar: grammar?.id,
        markers: plain,
        configuration: Object.keys(configurations.get(language.id).configuration).length ? configurations.get(language.id).configuration : undefined,
        features: emmetIds.has(language.id) ? { emmet: true } : undefined,
      });
    })
    .sort((a, b) => byText(a.id, b.id));
  const second = applyExceptions({ language: generatedFiletypes }, exceptions, ["language"]);
  const filetypes = second.tables.language;
  for (const { table, id, field, source } of second.notes) note(table, id, field, source);
  const exceptionProblems = [...first.problems, ...second.problems];
  if (exceptionProblems.length) throw new Error(exceptionProblems.join("\n"));
  const unavailableFields = [];
  for (const entry of filetypes) {
    for (const field of missingFields(new Map([[entry.id, entry.configuration ?? {}]]), [entry.id], REQUIRED).flatMap((row) => row.fields)) {
      entry.configuration = { ...entry.configuration, [field]: { unavailable: "no upstream source states it and no quoted evidence supports a hand written value" } };
      note("filetype", entry.id, `configuration.${field}`, "unavailable");
      unavailableFields.push(`${entry.id}: ${field}`);
    }
  }
  const schemaCatalog = schemaEntries(catalogText, filetypes);
  const fences = fenceTable(filetypes, fence.joined);
  if (fences.collisions.length) throw new Error(`a fence name is claimed by two languages:\n${fences.collisions.join("\n")}`);
  for (const entry of filetypes) entry.fence_names = fences.names.get(entry.id);
  const ids = new Set(filetypes.map((entry) => entry.id));
  const installableGrammars = new Set(lock.installable.map((grammar) => grammar.id));
  const gated = filetypes.filter((entry) => installableGrammars.has(entry.grammar)).map((entry) => entry.id);
  const finals = new Map(filetypes.map((entry) => [entry.id, entry.configuration ?? {}]));
  const rows = (list) => coverage(list.map((id) => finals.get(id)), FIELDS);
  const configurationSummary = {
    sources: { vscode: sources.vscode.sha, helix: sources.helix.sha },
    coverage_all: { languages: filetypes.length, ...rows([...finals.keys()]) },
    coverage_installable: { languages: gated.length, ...rows(gated) },
    required: REQUIRED,
    unavailable: unavailableFields,
    missing_required: missingFields(finals, gated).map((row) => `${row.id}: ${row.fields.join(", ")}`),
    conflicts: conflictLines(configurations),
    vscode_unmatched: unmatched,
    emmet: { languages: [...emmetIds].sort(), unmatched: emmetUnmatched },
    schemas: { published: schemaCatalog.entries.length, without_filetype: schemaCatalog.unmatched.length, without_globs: schemaCatalog.withoutGlobs.length },
    vscode_ignored: ignored,
  };

  const bins = new Map(packages.map((pkg) => [pkg.id, Object.keys(pkg.bin ?? {})]));
  const programOf = { server: (entry) => entry.cmd?.[0], formatter: (entry) => entry.command, linter: (entry) => entry.cmd };
  const mismatched = new Map();
  for (const [kind, read] of Object.entries(programOf)) {
    merged[kind] = merged[kind].map((entry) => {
      const program = read(entry);
      const installed = entry.package && bins.get(entry.package);
      if (!program || !installed?.length || installed.includes(program)) return entry;
      const spelling = installed.find((bin) => bin.toLowerCase() === program.toLowerCase());
      if (!spelling) {
        mismatched.set(`${kind}:${entry.id}`, `${program} is not a binary of ${entry.package} (${installed.join(", ")})`);
        return entry;
      }
      if (kind === "server") return { ...entry, cmd: [spelling, ...entry.cmd.slice(1)] };
      return kind === "formatter" ? { ...entry, command: spelling } : { ...entry, cmd: spelling };
    });
  }
  const required = { server: ["cmd", "filetypes"], formatter: ["command", "filetypes"], linter: ["cmd", "parser", "filetypes"], debugger: ["adapter", "filetypes", "package"] };
  const binsOf = new Map(packages.map((pkg) => [pkg.id, Object.keys(pkg.bin ?? {})]));
  const adapterReason = (entry) => {
    const bins = binsOf.get(entry.package) ?? [];
    return bins.length ? `mason-nvim-dap has no adapter file and no source states how to start ${bins.join(", ")}` : `the package ${entry.package} installs a plugin for another server and no program to start`;
  };
  const unresolved = [];
  for (const [kind, fields] of Object.entries(required)) {
    merged[kind] = merged[kind].map((entry) => {
      if (entry.runnable === false) return entry;
      const missing = fields.filter((name) => entry[name] === undefined);
      const unknown = (entry.filetypes ?? []).filter((id) => !ids.has(id));
      if (unknown.length) missing.push("filetype");
      if (mismatched.has(`${kind}:${entry.id}`)) missing.push("package_binary");
      if (!missing.length) return entry;
      unresolved.push({ kind, id: entry.id, missing });
      return quarantined(entry, missing, { filetype: unknown.join(", "), package_binary: mismatched.get(`${kind}:${entry.id}`), adapter: adapterReason(entry), package: "the pinned mason-registry lists no package of the name mason-nvim-dap gives" });
    });
  }
  unresolved.sort((a, b) => byText(a.kind, b.kind) || byText(a.id, b.id));

  const terms = [...new Set([...formatters.formatters, ...linters.linters, ...debuggers.debuggers].flatMap((entry) => entry.filetypes ?? []))];
  const harmonization = resolveAll(terms, resolve, ...evidence).unresolved;
  const fatal = [
    ...[...formatters.summary.unreadable, ...linters.summary.unreadable, ...nonels.unreadable].map((line) => `unreadable upstream file ${line}`),
    ...formatters.summary.unknown_placeholders.map((token) => `conform placeholder ${token} has no equivalent`),
    ...harmonization.map((entry) => `${entry.term} resolves to no language (${entry.how})`),
  ];
  if (fatal.length) throw new Error(`the upstreams changed shape:\n${fatal.join("\n")}`);
  const sorted = (list) => [...list].sort(byText);
  const gaps = {
    template_misses: sorted(built.summary.template_misses),
    ambiguous_packages: sorted([...ambiguousServers, ...formatters.summary.ambiguous_packages, ...linters.summary.ambiguous_packages]),
    unevaluated_modules: sorted([...formatters.summary.unevaluated, ...linters.summary.unevaluated]),
    untranslatable_parsers: sorted(linters.summary.untranslatable),
    servers_without_package: servers.filter((entry) => !entry.package).map((entry) => entry.id).sort(byText),
    not_runnable: unresolved.map((entry) => `${entry.kind}:${entry.id} lacks ${entry.missing.join(", ")}`),
    dropped_without_language: { formatters: sorted(formatterSet.dropped), linters: sorted(linterSet.dropped), debuggers: sorted(debuggerSet.dropped) },
    interpreter_keys_unchecked: unverifiedInterpreterKeys(merged.server),
    unextractable: { formatters: formatters.summary.unextractable, linters: linters.summary.unextractable, debuggers: sorted(debuggers.summary.unextractable) },
  };
  const lockedDigests = [...new Map(packages.flatMap((pkg) => (pkg.artifacts ?? []).flatMap((artifact) => (artifact.files ?? []).filter((file) => file.url && file.sha256).map((file) => [file.url, file.sha256])))).entries()];
  const upstream = (pin) => ({ schema_version: SCHEMA_VERSION, upstream: pin });
  const files = new Map([
    ["tools/packages.yaml", dump({ ...upstream({ repo: mason.repo, tag: mason.tag, sha256: mason.sha256 }), packages })],
    ["tools/servers.yaml", dump(factorShared({ ...upstream({ ...sources.helix, license: HELIX_LICENSE }), interpreters: interpreters.map((entry) => (entry.marker ? { ...entry, requires_trust: true } : entry)).sort((a, b) => byText(a.id, b.id)), servers: merged.server.map((entry) => Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "filetypes"))) }, "servers", ["root", "interpreter"]))],
    ["tools/formatters.yaml", dump(factorShared({ ...upstream(sources.conform), formatters: merged.formatter }, "formatters", ["args"]))],
    ["tools/linters.yaml", dump({ ...upstream(sources.lint), linters: merged.linter })],
    ["tools/debuggers.yaml", dump({ ...upstream(sources.dap), debuggers: merged.debugger })],
    [DIGESTS_LOCK, dump({ schema_version: SCHEMA_VERSION, digests: Object.fromEntries(lockedDigests.sort(([x], [y]) => byText(x, y))) })],
    ["tools/settings_sources.yaml", dumpLines({ ...upstream(sources.lspconfig), sources: [...settings.pins].sort(([a], [b]) => byText(a, b)).map(([url, pin]) => ({ url, commit: pin.commit, sha256: pin.sha256 })) }, "sources")],
    ["tools/filetypes.yaml", dump({ ...upstream({ ...sources.helix, license: HELIX_LICENSE }), filetypes })],
    ["tools/schemas.yaml", dump({ schema_version: SCHEMA_VERSION, repo: sources.schemastore.repo, commit: sources.schemastore.sha, schemas: schemaCatalog.entries })],
    ["tools/toolchains.yaml", dump({ schema_version: SCHEMA_VERSION, toolchains })],
    ["rules/lock-files.yaml", dump(lockFiles.value)],
    ["rules/linguist-lists.yaml", dump({ schema_version: SCHEMA_VERSION, upstream: { repo: sources.linguist.repo, sha: sources.linguist.sha, path: "lib/linguist/languages.yml" }, ...linguistRuleLists(linguistText) })],
    ["tools/provenance.yaml", dump({ schema_version: SCHEMA_VERSION, sources: { mason: { repo: mason.repo, tag: mason.tag }, ...sources }, entries: provenance })],
  ]);
  const summary = {
    packages: { ...built.summary, released: released.length },
    languages: filetypes.length,
    lock_patterns_without_a_literal_name: lockFiles.open,
    servers: { generated: servers.length, without_package: servers.filter((entry) => !entry.package).length, from_lspconfig: lsp.servers.length, lspconfig_unreadable: lsp.unreadable, lspconfig_generic: lsp.generic, lspconfig_without_language: lsp.untied, lspconfig_same_id: lsp.named },
    settings_schemas: { built: settings.schemas.size, skipped: settings.skipped },
    formatters: formatters.summary,
    linters: linters.summary,
    debuggers: debuggers.summary,
    unresolved: Object.fromEntries(Object.keys(required).map((kind) => [kind, unresolved.filter((entry) => entry.kind === kind).length])),
    dropped: { formatters: formatterSet.dropped, linters: linterSet.dropped, debuggers: debuggerSet.dropped },
    harmonization: { terms: terms.length, unresolved: harmonization },
    configuration: configurationSummary,
    fence_names: { languages: filetypes.length, names: fences.owners.size, shadowed: fences.shadowed, linguist_unresolved: fence.unresolved.length, probes_missing: PROBES.filter((name) => !fences.owners.has(name)), linguist_unresolved_sample: fence.unresolved.slice(0, 40) },
    grammar_join: { joined: grammarJoin.joined.map((record) => `${record.id}: ${record.joined}`), moved_keys: grammarJoin.moves.length, unjoined: grammarJoin.unjoined.map((entry) => `${entry.id}: ${entry.kind ?? "unnamed"}${entry.of?.length ? ` of ${entry.of.join(", ")}` : ""}, ${entry.reason}`) },
    gaps: { ...gaps, lspconfig_file_missing: rootGaps, grammar: grammarGaps, unmatchable_markers: markerGaps },
  };
  const catalog = { servers: merged.server, formatters: merged.formatter, linters: merged.linter, debuggers: merged.debugger, packages, filetypes };
  return { files, generated, merged, summary, catalog };
}
