# registry

The one catalog Jensen reads for developer tools, grammars, skills, preset agents, agent runtimes, MCP servers, integrations and plugins.
It works the way the Mason registry does: entries are yaml files in git, each checked against a JSON Schema, and
every change to `develop` publishes an immutable release with one compiled bundle per resource and a `checksums.txt`. A client
downloads the bundle it needs, checks it against `checksums.txt`, caches it on disk and queries it locally.
There is no hosted service and no copy of the catalog anywhere else. Jensen's code holds no catalog: what you
publish here is what Jensen offers.

Nothing in this repository is a hand typed version, tag, commit or sha256. An entry names what to follow, and `track` resolves and hashes the rest. See [Staying current](#staying-current).

## Layout

Git holds code, exceptions and a lock. Every table a generator writes is gitignored and built by `node registry.ts materialize`, which fetches only at the shas in the lock.

There are twelve folders. Each holds its entries, the assets generated from them, and the code that checks them.

| Folder | Entries | Assets | Code |
|---|---|---|---|
| `tools/` | `upstreams.yaml` (what to follow, resolved by `track`), `settings_sources.yaml` and `digests.yaml` (the lock), `exceptions.yaml` (the one hand data file, every entry justified and checked) | derived by `materialize`, never committed: `packages.yaml`, `servers.yaml`, `formatters.yaml`, `linters.yaml`, `debuggers.yaml`, `filetypes.yaml`, `toolchains.yaml`, `schemas.yaml`, `provenance.yaml`, with schemas in `schema/` | `track.ts`, `generate.ts`, `validate.ts`, `lua.ts`, `patterns.ts`, `sources/` |
| `clients/` | `<id>.yaml`: how to install a package of one type, or launch a binary through one runtime | | `schema.json`, `validate.ts` |
| `grammars/` | `sources.yaml`: one line per grammar `track` resolved from upstream releases, with the parser list shas it read | `grammars.yaml` and `pins.yaml` (derived by `materialize`, never committed, each query a pointer to its upstream revision and digest, the files are fetched and packed into `queries.zip` by CI) | `schema.json`, `track.ts`, `refresh.ts`, `discover.ts`, `hosts.ts`, `upstream.ts`, `pins.ts`, `build.ts`, `built.ts`, `generate.ts`, `validate.ts` |
| `skills/` | `<id>.yaml`: the repo, path and ref a skill tracks | | `schema.json`, `track.ts`, `validate.ts` |
| `agents/` | `<id>.yaml`: a preset agent, its prompt, its wake rule (`ask` or `diff`) and the skills it relies on | | `schema.json`, `track.ts`, `validate.ts` |
| `runtimes/` | `<id>.yaml`: an agent runtime Jensen can drive, its program, its ACP adapter and how it takes an MCP server | | `schema.json`, `track.ts`, `validate.ts` |
| `mcp/` | `<id>.yaml`: a server's package or url, its env, its auth, and the integrations it `serves` | `locks/<id>/`: the lockfile a stdio server installs from | `schema.json`, `track.ts`, `checks.ts`, `validate.ts` |
| `integrations/` | `<id>.yaml`: a service Jensen connects to | `icons/<name>.svg` | `schema.json`, `track.ts`, `checks.ts`, `validate.ts`, `icons.ts` |
| `plugins/` | `sources.yaml`: the repositories whose releases are plugins | `index.json` (generated) | `schema.json`, `track.ts`, `validate.ts` |
| `sandbox/` | `policies.yaml`: what each agent harness and each toolchain may write and reach inside Jensen's sandbox | | `schema/`, `validate.ts` |
| `guards/` | `guards.yaml`: what Jensen redirects and hides in its sandbox, the hook events of each assistant, the `jq` programs that translate their hooks and the suggestions of its Ask box. Released inside the `tools` bundle under `guards` | | `schema/`, `validate.ts` |
| `architecture/` | `<provider>.yaml`: per Terraform resource type, its service name, purpose, role, key attributes and what it nests in | | `schema.json`, `validate.ts` |

At the root: `index.yaml` (generated, never hand edited), `checksums.txt`, `registry.ts` (runs the folders), `bundle.ts` (builds the release bundles), `latest.ts` (the one place that picks the newest release), `verify.ts`, `report.ts`, `lib.ts` (shared helpers) and `package.json`.

- `index.yaml`: every entry resolved and pinned. Skills carry the commit, each file's url and sha256 and a content hash. Stdio servers carry an exact version and a hashed lockfile. Every server lists the env it needs. Tools are not captured: a server lists them itself once it is connected. Every integration lists the servers that serve it and its pinned icon.
- `checksums.txt`: `<sha256>  index.yaml`. The readers of this registry that fetch files directly (skills, MCP servers, integrations, agents and any registry a user adds) check `index.yaml` against it. The release carries a different `checksums.txt`, described below.

## Release bundles

One schema per top level resource, at `<resource>/schema.json`: `agents`, `clients`, `grammars`, `integrations`, `mcp`,
`plugins`, `runtimes`, `skills` and `tools`. `tools` is one resource: packages, servers, formatters, linters, debuggers,
filetypes, entrypoints and test runners are kinds inside it, each described under `tools/schema/`. `validate` checks every
entry against its schema.

The types in `types/` are generated from the schema files by `npm run types`, and `npm test` fails when they drift. The shapes modules hand each other are written by hand in `interfaces/`, one file per domain.

`node registry.ts bundle` compiles each resource into `dist/<resource>.json.zip`, one member `<resource>.json` shaped
`{ schema_version, resource, data }`, and writes `dist/checksums.txt` with the sha256 of every bundle. The output is
deterministic (sorted, fixed zip timestamps), so building twice gives the same bytes and `validate` rebuilds it to
check ids. The `release` workflow does this on every push to `main`, the promotion of a `develop` that already built and validated everything, and publishes the ten files and the signature as a dated, immutable release,
`releases/latest/download/<file>` being the stable address and a tag the way to pin one. Nothing is paged: a client
downloads `checksums.txt`, and only the bundles whose hash changed.

## Staying current

Entries name what to follow, a repository, a package or a crate, and the tooling resolves and hashes the rest.

| What | Resolved by | From |
|---|---|---|
| Tools, servers, formatters, linters, debuggers | `track`, nightly | The newest Mason release and the head of each upstream project |
| Grammars | `track`, nightly | The newest settled release that attaches a loadable wasm, and the Helix and nvim-treesitter parser lists |
| Skills | `skills`, nightly | The newest commit of each `ref` that is at least 7 days old and changed that skill |
| MCP servers and their lockfiles | `track`, nightly | npm or PyPI for each package, with the locks rebuilt every run |
| Plugins | `track`, nightly | The newest release of each repository in `plugins/sources.yaml`, read from its `manifest.json` |
| npm dependencies | the `deps` workflow, nightly | `ncu`, in a job that can only read |
| GitHub Actions versions | Dependabot, daily | releases older than 7 days, pinned by commit |

Every resolver takes only a release at least 7 days old, set in `latest.ts` (`REGISTRY_COOLDOWN_DAYS` overrides it for one run, and `.npmrc` sets `min-release-age` for installs). A release that is younger, yanked or a prerelease is skipped and the previous pin stays. Commit pins use the commit date, which an upstream controls, so they are data that is read and never code that is run, and every move is a pull request. The npm lock step refuses an npm older than 11.10, which ignores `min-release-age`, and PyPI locks are compiled with `--no-build` and `--exclude-newer`.

`track` and `deps` each open one bump pull request against `develop`. A pin whose upstream fails stays at its old version and is named in that request. No stored key exists: a job that can only read resolves the change and runs the third party code, and a second job that runs none of it applies the patch, refuses any file outside the expected data files, and opens the request with the run's own token. GitHub holds the checks of such a request until a maintainer selects "Approve workflows to run". Nothing merges on its own.

The `skills` job of the same workflow refreshes each skill on its own. A skill that cannot be read, no longer fits the schema, takes another skill's name, or gains a critical or high finding from Cisco `skill-scanner` keeps its pinned version and is named in the pull request and the run summary. The run fails only when GitHub is unreachable, every skill fails, or a skill with no pinned version fails.

## Security

- **Review:** `develop` and `main` are protected: changes arrive by pull request, with linear history, no force push and no deletion. `.github/CODEOWNERS` names the maintainer for every trusted path. `validate`, which runs the tests and the online checks, is a required status check.
- **Releases:** a published release and its tag cannot change. The release workflow runs `gh release verify` on the tag it publishes.
- **Verification by the client:** the client checks each bundle and `index.yaml` against `checksums.txt`, and every download against the sha256 its entry pins. Each release also carries `checksums.txt.sigstore.json`, the build provenance the `release` workflow signs through Sigstore, so a client can check offline that `checksums.txt` came from that workflow on `main` or `develop`.
- **Workflows:** only listed GitHub Actions run, each pinned to a commit and kept current by `pinact`. Token permissions default to read only and a job that writes asks for it. The job that moves dependencies and actions runs no project code, and the job that runs project code does not move them.
- **Outside contributions:** pull requests from outside the organisation are closed automatically. Suggestions go through the issue form.
- **Scanning:** CodeQL and secret scanning are on. Dependabot only moves the GitHub Actions versions, which the run token may not write.

## Tools

Only `exceptions.yaml`, `entrypoints.yaml`, `testrunners.yaml`, `upstreams.yaml` and `conflicts.baseline.json` are written by hand. `upstreams.yaml` says what to follow and `track` moves its pins. `track` reads each upstream
at the commit or release pinned in `tools/upstreams.yaml`, with no Lua runtime and no download of any
tool, and writes generic YAML. Every file has `schema_version: 5`, an `upstream` block naming the pin it
was generated from (`source: hand maintained in registry` for the two hand written catalogs), and a JSON schema under `tools/schema/`. Ids are sorted and keys are in a fixed
order, so `node registry.ts validate --online` regenerates everything from the pins and requires the
same bytes. A value that repeats in `servers.yaml` (`root`) or `formatters.yaml` (`args`) is stored once under `shared` and named by `root_ref` or `args_ref`; the `tools` bundle expands every reference, so consumers read full entries.

| File | Source | Entry |
|---|---|---|
| `packages.yaml` | the Mason registry release (`registry.json.zip`, checked against its pinned sha256 and the checksum Mason publishes) | one package: `source` (the purl type), `coordinate`, `version`, `description`, `homepage`, `languages` (Mason's names), `filetypes` (the Neovim filetypes those map to), `categories`, `lspconfig`, `bin` (each name with its `client` and `target`), `share`, `opt`, and `artifacts` |
| `servers.yaml` | Helix `languages.toml` (MPL-2.0, pinned commit) | `cmd`, `filetypes`, `root`, `settings`, joined to its `package` by its command matching a Mason `bin` name (a spelling that differs only in case is accepted and corrected), and a `settings_schema` taken from nvim-lspconfig through the Mason `lspconfig` name |
| `settings_sources.yaml` | nvim-lspconfig (pinned commit) | the settings schemas servers refer to: each `url`, its `commit` and its `sha256` |
| `formatters.yaml` | conform.nvim | `command`, `args`, `range_args`, `stdin`, `cwd_markers`, `require_cwd`, `exit_codes`, `env`, joined to the package that ships `command` |
| `linters.yaml` | nvim-lint | `cmd`, `args`, `stdin`, `append_file`, `stream`, `ignore_exitcode`, `env`, and `parser` |
| `debuggers.yaml` | mason-nvim-dap | the adapter (`bin` names a package binary), its `filetypes` and its `configurations` |
| `filetypes.yaml` | Helix `languages.toml` (MPL-2.0, pinned commit) | a language: `id`, `language_id` (the id a language server expects in `didOpen`), `file_types`, `globs`, `shebangs`, the `servers` in Helix's order of preference, its `grammar`, its `highlights` (Helix's `runtime/queries/<id>/highlights.scm`, with inherited queries followed), and its `markers` (Helix `roots` that are plain file names). `embeds` is a gap override |
| `entrypoints.yaml` | hand maintained in registry | a project manifest (`manifest`, `format`, `declarations` of entry points by `selector`, and the `implicit` paths a toolchain assumes) |
| `testrunners.yaml` | hand maintained in registry | a test runner: its `filetypes`, `root`, the `cmd` that lists tests and the `pattern` that reads a test name from each line |

Language ids are Helix's (`hcl`, `tfvars`, `jsx`). `grammar` is the Helix grammar name when the registry ships a grammar with that id, otherwise the registry grammar built from the same repository as the Helix grammar (`c-sharp` is `c_sharp`). A language with no such grammar has none and the generation report lists it. `embeds` come from `tools/exceptions.yaml`.

`tools/provenance.yaml` is generated and says, for each entry, where a field did not come from the file's primary upstream: `root` from Helix `roots` or nvim-lspconfig `root_markers`, `grammar` found by repository, and `hand` for every field an override supplies.
Every other source names languages its own way, so `tools/harmonize.ts` resolves each name to one Helix language: an exact name, then Helix's `language-id` (the LSP id), then Helix's own
`injection-regex`, then a file type that only one Helix language claims, then the file types the name claims in GitHub Linguist against the file types Helix assigns.
A name that resolves to nothing or to several languages is left out, and the generation report lists it. A formatter, linter or debugger takes its
`filetypes` from the names its package lists, resolved this way, and is left out when none resolves.

`servers.yaml` and `filetypes.yaml` are derived from Helix's `languages.toml`, which is under the Mozilla Public License 2.0. Both files stay under that
licence: `LICENSES/MPL-2.0.txt` holds its text, the `upstream` block of each file names the repository, pinned commit and licence, and `validate` fails
when either is missing. The rest of the registry is a larger work under its own terms (MPL-2.0 section 3.3).

Besides the Mason packages, `tools/upstreams.yaml` can follow a GitHub release (`releases`, such as ripgrep) or an npm package (`npm`, such as sandbox-runtime). `track` picks the newest settled release and reads the sha256 GitHub or npm publishes for it, and `validate --online` checks both again.

### Project markers, workspace servers, priorities and requirements

All four are optional and say nothing a client may not ignore.

- `packages[].requires`: typed runtime needs `{runtime, programs, phase (install or run), constraint?}`. `runtime` names an entry of `tools/toolchains.yaml`. The runtime and programs come from the package's client files (`requires.runtime`, `requires.program`, `requires.runs`), the constraint from the package's own manifest (npm `engines.node` only today).
- `packages[].class`: `A` (one artifact over HTTP is the whole tool, carried with `qualifiers.integrity` and `qualifiers.url`), `B` (the manager must resolve dependencies) or `C` (source only), set on every manager package.
- `toolchains.yaml`: one entry per runtime, `programs` and `probe` generated from the clients, the rest (`version_pattern`, `constraint_syntax`, `docs`, `managers`, `installer`, `known_dirs`) from one `toolchain` entry each in `exceptions.yaml`. `installer` is copy text, never executed.
- `schemas.yaml`: one pointer per SchemaStore catalog entry with `fileMatch` at the pinned commit (`repo`, `commit`): `id`, `url`, `file_match`, `filetypes` and, for TOML globs, `file_match_regex` in the dialect taplo reads. No schema body is stored. `schema_delivery {path, shape}` on the JSON, YAML and TOML servers and `features.emmet` on languages come from the pinned VS Code source and `exceptions.yaml`.
- `filetypes[].configuration`: the editing behaviour of a language with VS Code field names (`comments`, `brackets`, `autoClosingPairs`, `surroundingPairs`, `indent`, `wordPattern`, `folding`, `indentationRules`, `onEnterRules`). Each field comes from the first source that states it: VS Code's built in `language-configuration.json` files (MIT, pinned in `upstreams.yaml`), then Helix, then, for brackets and pairs, the tokens the grammar's own highlights query captures as `@punctuation.bracket`, paired by the Unicode Bidi_Paired_Bracket property. `comments` joins the line and block comment from different sources. `provenance.yaml` names the source of each field and `track` prints every disagreement between VS Code and Helix. A field stated by hand sits in `exceptions.yaml`, and `{not_applicable: reason}` says a language has none by nature. `validate` fails when a language with a catalog grammar lacks `comments`, `brackets`, `autoClosingPairs`, `surroundingPairs` or `indent`.
- `filetypes[].fence_names`: every lowercase name a Markdown fence may use for the language (id, `language_id`, aliases and the Linguist names joined to it). A language's own id always wins over an alias of another language, and a name two languages claim fails the run.
- `filetypes[].markers`: a list of exact file names (no globs, no paths, never empty), derived from the language
  entry. A language counts in a project only when one of them exists at any
  depth, so a stray `.rb` file in a repository without a `Gemfile` does not bring Ruby tooling. A
  filetype without `markers` counts whenever it has files. `validate` rejects a marker on a filetype
  `filetypes.yaml` does not list and an empty marker.
- `servers[].root` and `testrunners[].root`: where the tool's root is, one block with three keys. A server takes Helix `roots` (`topmost`), or when Helix has none the nvim-lspconfig `root_markers` (`nearest`, as `vim.fs.root` finds them), and `workspace_required` there becomes `not-offered`.
  `markers` are file or folder names, any one counts. `pick` is `topmost` (the default, as in Helix) or
  `nearest`, searched from the file up to the project folder. `when_none` says what a client does when no
  marker is found: `project-folder` (the default, the project folder is the root), `single-file` (the
  server runs for that one file with no root, as LSP allows with a null `rootUri`) or `not-offered` (the
  tool is not a candidate for that file). `validate` rejects a `not-offered` server with no marker.
- `filetypes[].servers`: the servers of a language in Helix's `language-servers` order. A server ranks per language by its position there, first is the default. There is no priority field.
- `servers[]` carries no `filetypes`: the languages of a server are the `filetypes[]` that list it, so the fact is stored once.
- `packages[].requires`: the program names that must be found on the host (`npm`, `node`, `python3`,
  `cargo`), generated from `requires.program` of the package's client and of the launchers of its
  `bin` entries. A client that finds one missing shows the tool once as unavailable, with the reason.
  `validate` checks the shape only: unique, non empty, lowercase program names without spaces.

An override may also correct a server's `filetypes`.

### Placeholders in tool entries

`{file}` is the file being processed, `{dir}` its folder and `{relative_file}` its path from the
project root. conform's `$FILENAME`, `$DIRNAME` and `$RELATIVE_FILEPATH` become these. A function
argument that returns the buffer path becomes `{file}`.

### Parsers

A linter `parser` is `kind: regex`, with `patterns` (plain regexes with the named groups `path`,
`line`, `column`, `end_line`, `end_column`, `severity`, `code` and `message`, line and column numbers
1 based as the tool prints them), an optional `severity` map and optional `defaults`; or `kind: json`,
which an override supplies. nvim-lint's Lua patterns and errorformats are translated at track time,
and any that cannot be are left out and reported, never guessed.

### What `track` cannot read

Servers and filetypes come from Helix's TOML, which holds only data. Formatters, linters and debuggers still come from Lua (conform.nvim, nvim-lint and mason-nvim-dap), which is read statically: literal tables, string concatenation, a short list of helpers
(`root_pattern`, `root_file`, `from_node_modules`, `exepath`, `from_pattern`, `from_errorformat`)
and functions that only return the buffer path. A field set by any other function is skipped and
counted, and `npm run track` prints the count for each kind. A `cmd` function is read when it only
starts an rpc client with a literal command, or falls back to a literal binary. An entry still missing
a required field (a server `cmd`, a formatter `command`, a linter `cmd` or `parser`, a debugger
`adapter`), naming a filetype Helix does not have, or whose command is not a binary of its package (`package_binary`) stays in its file with `runnable: false` and an `unavailable` list of typed reasons (`missing_field`, `package_binary`, `unknown_language`), and `npm run track` prints what is missing for each. A host must skip an entry marked `runnable: false` and may show its reasons; an override completes it.

### Interpreters and peers

`servers[].interpreter` says how a server's runtime environment is found, so a client names no language to offer a picker:
`id` (the choice is shared by every server declaring the same id), `label`, `programs` (names searched on the host),
`marker` (a glob under the project root, such as `*/pyvenv.cfg` from PEP 405, whose match proves the folder holding it is an
environment), `active_env` (environment variables whose value is the folder of an active environment, such as `VIRTUAL_ENV`),
`executable` (a list of candidate paths inside an environment, the first that exists wins), `pin` (the name of a project file
that names a version, read and shown, never resolved or run) and `receives` (the `settings` or `init_options` key path that
gets the choice, and `value`, `executable` or `folder`, saying which one). No environment manager is named and no command of
the project is ever run to find an environment: a client lists what these rules find, always offers to choose a folder or an
executable by hand, and the user's stored choice wins. Environment folders are only read in a trusted project. `validate`
rejects an interpreter that cannot be found, one that finds environments without an `executable`, and two servers that
declare one id differently.

`servers[].peers[].init_options` are the initialization options of the peer's server. `{package_dir}` is the folder the
declaring server is installed in, and no other placeholder is filled.

### Exceptions

`tools/exceptions.yaml` is the only place for a fact no trusted upstream publishes as data. `tools/schema/exceptions.json` drives it. An entry names a `target` (`server`, `formatter`, `linter`, `debugger`, `package`, `requirement`, `interpreter` or `language`), holds either a typed `set` or an `exclude` with a `cause`, and always carries a `fact`, a `reason`, the Jensen `consumer` file, an `upstream_to_ask` URL and a `remove_when` check. A `set` field is written only where the generated entry has none, a `package` target reaches every formatter and linter of that package, a `requirement` target adds a runtime need to a package, a `language` target may add `servers` that Helix defines but lists for no language, and no merge is deep. `generate` fails, naming the entry, when upstream now carries a field, when the target is gone or when an excluded tool now resolves in full. `max_entries` equals the entry count, so the file can only shrink. `provenance.yaml` tags every written field `exception:<id>`, and `validate --online` also checks that each `upstream_to_ask` answers.

### Hashes

A GitHub release asset carries the sha256 GitHub publishes for it. Every other download carries none,
which is the trust Mason itself offers, and a client should say so before it installs one. `track` reuses
a recorded sha256 while the url is unchanged.

## Clients

A client file says how to install one kind of package or launch one kind of binary. They are the only
install logic: a host that can run argv lists, download, extract and write a shim can install every
package in `packages.yaml`, and holds no per package manager code. Jensen installs system wide, with launchers in `~/.local/bin` and package files in `~/.local/lib/jensen`, so other editors that have `~/.local/bin` on their PATH use the same tools.

- `kind: package-manager` with a `source`: npm, pypi, cargo, golang, gem, nuget, composer, luarocks,
  opam, openvsx, github and generic. A package's `source` picks the client.
- `kind: builder`: `shell`, which runs a build script. A package with `runs_script: true` is
  installed through it, after the user agrees to run the script.
- `kind: launcher`: how a `bin` entry whose `client` is `node`, `python`, `ruby`, `php`, `dotnet`,
  `java-jar`, `pyvenv` or `path` is started. A launcher writes a shim in the package's `bin_root`
  that runs the `target` through its `runner`.

A client has `requires` (a `program` and an optional `probe` that must succeed), `dependency_dirs` and `output_dirs` (folders the package manager or build tool fills inside a project, such as `node_modules` or `target`, which a scan skips and a new worktree links or drops), `lock_files` (file names its package manager writes to pin versions, such as `Cargo.lock` or `package-lock.json`, which a scan skips), `mirror_env` (the environment variables its package manager reads a mirror address from, such as `NPM_CONFIG_REGISTRY`), a `bin_root` per
platform (where its binaries land, relative to the package folder), an optional `env` set whenever its
binaries run, and `install` steps. A step is one of:

- `run`: an argv with no shell, with optional `env`, `cwd`, `platform`, `when` and `unless`.
- `download` and `to`: fetch a url.
- `extract` and `to`: unpack an archive.
- `download_files` and `extract_files`: fetch, and unpack, each file of the chosen artifact, checking
  `sha256` when the file has one. A file named `name:dest` unpacks into `dest`.

Placeholders are filled strictly and an unknown one is an error: `{dir}` (the package folder), `{name}`
(the package id), `{version}`, `{coordinate}`, `{namespace}` and `{leaf}` (the parts of the coordinate),
`{target}` and `{rest}` (a bin entry's target), `{url}`, `{file}`, `{script}`, `{bin_root}`,
`{bin_root:<client>}`, `{qualifier.<key>}` and `{extra_packages}`, which expands to nothing or to
several arguments. A step with `when: qualifier.<key>` runs only when the package has that qualifier,
and one with `unless` only when it does not.

An artifact is one Mason `asset`, `download` or `build` entry, listing the `targets` it applies to
(`linux_x64_gnu`, `darwin_arm64`, `win`, `unix` and so on). A host picks the artifact whose target
matches the machine, installs its `files`, and finds each binary at `artifact.bin[name]`.
Package level strings that Mason makes depend on the platform are resolved for non Windows machines.

## Rules

`rules/<domain>.yaml` holds what Jensen treats as a test, a lock file, a secret, a read only command or a deployment file. They are hand maintained, except `lock-files.yaml`, which `materialize` derives from Linguist `generated.rb` and the clients' `lock_files`, and `linguist-lists.yaml`, which it derives from Linguist `languages.yml`: `container_files`, `process_files` and the shell `interpreters`, merged into their domains when bundled. No pinned upstream states the other lists whole. The `tools` bundle carries them as `rules: { schema_version, files }`. `rules/schema.json` refuses an empty or unknown list, and a new migration `hazard` or run file `format` needs a new `schema_version`, since an older client refuses the whole catalog on one it does not know. A dropped entry in `guard.yaml`, `shells.yaml` or `environment.yaml` weakens a guard, so review every change to them.

Clients also declare `locked_install`, `runner`, `archive_layout` and `launcher_script`.

## Grammars

Jensen reads imports through tree-sitter grammars and holds none itself. When a project holds a
language, Jensen installs that language's grammar from here: it downloads the wasm the entry in
`grammars/grammars.yaml` names, checks it against the sha256 there, and loads it into a sandboxed wasm
runtime. Nothing native is loaded.

One catalog drives everything: the parser lists of Helix and nvim-treesitter are joined by repository and
subfolder (`discover.ts`), and a repository on github.com, gitlab.com, codeberg.org or git.sr.ht is read
through its own raw and archive addresses (`hosts.ts`). Every catalog grammar ends in one of two forms.

- Installable: the upstream project attaches a wasm to a settled release whose `tree-sitter.json` lists the
  grammar. `track` keeps `grammars/sources.yaml` current with no hand edit and picks the newest such release
  whose wasm loads in `web-tree-sitter`. Each entry records an `upstream_wasm` block (tag, asset url, sha256,
  `provenance`, `abi`). `provenance` says who vouches for the sha256: `github-digest` (GitHub publishes it),
  `github-attestation` (a Sigstore attestation verified by `integrity.ts`), `upstream-checksum` (a checksum
  file of the release) or `jensen-computed` (nothing upstream published one, so the registry hashed the
  download and says so in a `computed` block). `validate --online` repeats every check.
- Source only: `grammars/pins.yaml` pins the repository at a commit (`source.repo`, `source.revision`,
  `source.location`, `source.generate`) with its queries as raw urls at that commit. It is an input of the CI
  and never ships in a bundle. The one `grammars` workflow builds these on a push to `develop` (or by hand) with
  `tree-sitter build --wasm` from the pinned commit in 16 shards, publishes the wasm as a pre-release asset of
  this registry and records it in `grammars/built.yaml`. A push to `main` builds nothing: it verifies every
  ledger digest against the assets built on `develop` and marks those releases stable. The entry then moves to `grammars.yaml` with
  `provenance: jensen-built`, a `built` block (source, CLI version, wasi-sdk version) and the digest GitHub
  publishes for the registry asset. The tree-sitter ABI of every wasm is recorded and must lie in the range the
  runtime loads.

No crate registry is read: Cargo documents that the provenance of a package is not verified, and the
repository tags and `tree-sitter.json` carry the same facts. See `specs/language-layer/registry-integrity.md`.

### Queries

Jensen reads up to eight queries per grammar: `tags` and `locals` (symbols), `imports` (the import
graph), `metrics` (complexity) and `injections` (embedded languages). Nothing is written per language. A
query is the one the grammar's upstream repository publishes at the pinned commit, or else one
generated from the grammar's own `src/node-types.json`:

- `tags`: a node with a `name` field and a definition like type, such as `function_definition`.
- `imports`: an import, use, include or require node, captured on the field that names the module.
- `metrics`: a node with a `body` field and a function like name is a `@function`, its parameters come from the
  node's `parameters` field, `if`, `case`, `catch` and `ternary` like nodes are `@branch`, `for`, `while` and `loop`
  like nodes are `@loop`, a node whose `operator` field holds `&&`, `||`, `and` or `or` is `@boolean`, and
  branches, loops, `try`, `switch`, `match` and `with` are `@nesting`.

`highlights`, `indents` and `folds` are hosted copies of one vendor each, taken from a pinned tree with `; inherits:` parents written first: `highlights` from Helix, else from nvim-treesitter by parser name, `indents` from Helix, `folds` from nvim-treesitter (`tools/upstreams.yaml` pins both). The entry carries a `vendor` block (repo, revision, paths). `track` prints the highlights capture names that no Helix scope documents.

`locals` and `injections` come from upstream only. A generated file starts with the line `; generated from
node-types.json by registry.ts` and its entry carries `generated: true`. A grammar whose repository ships no
`node-types.json`, as with parsers that must be generated first, gets no generated query. A generated query
that matches too much or too little is fixed in `grammars/generate.ts` for every grammar, never with a file for
one. `npm run track` writes the queries of a new grammar, `npm run queries` writes all of them again, and
`validate --online` regenerates every generated query and requires identical bytes. `node registry.ts report`
shows how many grammars use a generated query per kind, and `coverage.baseline.json` fails `validate` when a grammar loses a query.

`config` queries say how a language reads configuration (environment variables, keys). `grammars/config.yaml` lists every grammar once, each with the `doc` page it was checked against. Under `grammars`, sample reads written in the language itself (`KEY` is the key, `DEFAULT` a fallback, `ANY` any argument, `wrap` the code around a read, `doc` the source) are parsed with that grammar's own wasm, turned into a query and proved on it: each sample reads a renamed key and a misspelled reader reads nothing. `like` reuses another entry's samples, `match` reads keys out of a node's text with a regex (`{key}` stands for the key shape) where the parser exposes no finer node. Under `unread`, the other grammars carry `why` they have no query. `injections` gives a host with no upstream injections query (or an unusable one) the language and node of its embedded code; each target must be in that language's `embeds`. An entry can hold `fallbacks` (templates around `§`, each one a read with a default), `more` groups of reads with their own `wrap`, `case: env`, `declares: true` (the sample gives a key a default elsewhere), `defaulted: true`, and `open` (node types whose other children are ignored). There is no hand written query. Captures: `@config.key` (required), `@config.read` (gives the line), `@config.default` (a fallback exists) and `@config.defaulted` (a key given a default elsewhere). `(#set! config.case "env")` uppercases and turns `.` and `-` into `_`, and `(#set! config.pattern "<regex>")` takes the named groups `key` and `default`. `grammars/config.test.ts` runs derived queries on real snippets; `CONFIG_WASM_DIR` adds the grammars npm does not ship a wasm for.

## Runtimes

A runtime entry describes an agent Jensen can drive: its program and aliases, the config folder it keeps,
the ACP adapter to install and how, and the command that adds an MCP server to it. Every field is backed by
a vendor documentation link, and install commands name a package without a version.

## Sandbox

`sandbox/policies.yaml` says what Jensen's sandbox lets through. Each harness (Claude, Codex, Gemini and so on) lists the home
paths it may write and the network domains it needs, with the vendor page that says so. Each toolchain (bun, cargo and so on) is
chosen by marker files in the project and lists the cache folders and registry domains its builds need. A path is under `~/`, a domain is a
host name, and every entry carries its source.

## Architecture

`architecture/<provider>.yaml` tells Jensen's Infra map how to draw a resource type: the service name, a plain purpose, a role,
the attributes worth showing (`show`), the types it nests in (`group_parent`) with the attributes that point at the parent
(`parent_ref`), and whether it is drawn compact. The `tools` bundle merges every file into its `architecture` key as
`{ schema_version, types }`.

`google.yaml` is generated, never hand edited: `snapshot-google.ts` reads the `hashicorp/google` provider schema (`tofu providers schema -json`)
and the provider's `website/docs/r` pages at the pinned tag into `google.input.json`, and `generate-google.ts` applies the curated
`google.rules.ts` (containers, names, roles, compact types) to it. The resource descriptions come from the provider documentation
(`hashicorp/terraform-provider-google`, MPL-2.0, text in `LICENSES/MPL-2.0.txt`). `node architecture/coverage-google.ts` fails when the
snapshot and `google.yaml` disagree on a type or when `google.yaml` is not what the generator writes.

`aws.yaml` is generated the same way: `extract-aws.ts` reads the resource types registered by `hashicorp/terraform-provider-aws`
(`internal/service/*/service_package_gen.go`) and their `website/docs/r` pages at a pinned tag into `aws-snapshot.json`, and `generate-aws.ts`
applies the curated `aws-rules.ts` (containers and the attributes that reach them, service names, roles, compact types). The provider is MPL-2.0
(text in `LICENSES/MPL-2.0.txt`) and the descriptions come from its docs. `node architecture/coverage-aws.ts` prints the counts and fails when
the snapshot and `aws.yaml` disagree on a type, a `parent_ref` names an attribute the docs do not list, or `aws.yaml` is not what the generator writes.

## Plugins

`plugins/sources.yaml` lists the repositories that publish plugins, with the tag prefix of each plugin and its category. `track` reads the newest settled release of each, takes
the plugin's `manifest.json` (id, name, author, description, version, minimum app version) and the digest GitHub publishes for it, and writes `plugins/index.json`.
`validate --online` downloads each manifest again and requires the same digest, and refuses an entry whose repository or tag `sources.yaml` does not list.

## Checking a download against its source

Two checks protect a download. The registry's own files are checked against the release `checksums.txt`. The
download itself is checked against the `sha256` its entry records, together with its provenance. Asking the source
for its current value, so a difference can be named instead of only refused, is defined by `verify.ts` and is not
built into the Jensen client yet. A grammar's `provenance` is one of `github-digest`, `github-attestation`, `upstream-checksum` (an upstream vouches for
the digest), `jensen-computed` or `jensen-built` (Jensen vouches for it, and the client shows that).
A package's provenance is derived by `verify.ts`: `upstream-checksum` when the package manager publishes a
checksum (npm, PyPI, crates.io, RubyGems, the Go checksum database, NuGet), `github-digest` when every file of
a GitHub release carries GitHub's digest, otherwise `jensen-computed`.

| Download | Recorded | Source now | Result |
|---|---|---|---|
| equals | equals | equals | `ok` |
| equals | equals | differs | `source-altered`: the source changed after the registry recorded it |
| equals the source | differs | equals | `wrong-version`: the registry is stale |
| differs from both | | | `altered-download` |
| differs | differs, provenance `computed` | none | `unverifiable-change` |

`classifyDownload` in `verify.ts` is that table, and Jensen implements the same one. Each result is shown
with the item, the source url and the three values, and the install stops: it is never retried against
another source.

## Binding an MCP server to an integration

An MCP server is a candidate for an integration when it lists that integration in `serves`. Adding a
server to `mcp/` is enough: it appears as a choice for the integrations it serves, and the integration
file does not change. An integration only names its `default_mcp`, which must be one of the servers
that serves it. `validate` rejects a server that no auth method of an integration can satisfy, a
`serves` entry that names no integration, and a `default_mcp` that does not serve it.

## Integrations

An integration names its auth methods and their fields, its permissions, and an optional native
protocol. `cli_login` is a bare flag and needs a native protocol: the entry never names a command to
run, only the protocol in Jensen's code knows which binary to ask. `default_on: true` turns an
integration on without setup, and is accepted only when no credential is needed and a `default_mcp`
is set.

Icons are one `<path>` on a 24 by 24 canvas and nothing else. `track` generates them from the
`simple-icons` package, rebuilding each file from the path data alone, and `validate` refuses any byte
that differs. An integration with no Simple Icons slug supplies `integrations/icons/<id>.svg` in the
same form and sets `icon: { local: true, hex: ... }`. Clients must check the sha256 in `index.yaml`,
re-check the form, and draw the icon as an image or mask, never as inline markup.

## Values the machine supplies

A server run on this machine can have an optional, non secret env variable filled in by the client
for each launch, with `from`: `project_root` is the open project, `free_port` is a free local port,
and `loopback_url` is the loopback address of that port (it needs a `free_port` variable in the
same entry). A value the user sets wins. Nothing but those three is possible, so an entry cannot ask
the client to read anything else from the machine.

## How a client installs a server

The content hash of a skill is the sha256 of its files' `path NUL sha256 NEWLINE` lines, sorted by
path. A client writes the npm manifest as `{"name":"jensen-mcp","private":true,"dependencies":{<name>:<version>}}`
and runs `npm ci --ignore-scripts` against the lockfile. For pypi it runs
`pip install --require-hashes --no-deps -r requirements.txt` in a fresh venv.

## Adding an item

1. Add `skills/<id>.yaml`, `mcp/<id>.yaml`, `integrations/<id>.yaml`, `agents/<id>.yaml` or `runtimes/<id>.yaml`. For a plugin, add its repository to `plugins/sources.yaml`. A tool or grammar needs no file: `track` finds it upstream.
   A skill entry also names its `categories` from the list in `skills/schema.json`, and its `languages` when it only fits some.
2. Run `npm ci && npm run track` (needs `uv` for pypi servers and an npm of 11.10 or newer). For a skill run `GITHUB_TOKEN=$(gh auth token) node registry.ts skills` instead. It rewrites `index.yaml`, the lockfiles, the icons and `checksums.txt`.
3. Open a pull request. `npm test` runs the unit tests and `node registry.ts validate --online` regenerates the tool catalogs from their pins and checks every entry against its folder's `schema.json`, that `index.yaml` matches them, that every hash matches its file, and that every skill file still downloads to its pinned sha256.

## Suggesting an entry

This registry takes no pull requests from outside the organisation: a workflow closes them with a pointer to the suggestion form. To suggest a tool, grammar, skill, agent, MCP server or integration, open an issue with the "Suggest an entry" form. Maintainers and the scheduled `track` and `deps` jobs and Dependabot are the only ones who change the files.
