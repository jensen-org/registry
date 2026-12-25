//! Generated from tools/schema/exceptions.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "entry".
 */
export type Entry = ({
id: string
target: Target
set?: {
[k: string]: unknown
}
exclude?: Exclude
fact: string
reason: string
consumer: string
upstream_to_ask: string
remove_when: RemoveWhen
/**
 * @minItems 1
 */
evidence?: {
url: string
quote: string
}[]
} & Entry1)
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "removeWhen".
 */
export type RemoveWhen = ({
generated_has: string
} | {
generated_resolves: true
})
export type Entry1 = {
[k: string]: unknown
}
/**
 * @minItems 1
 */
export type Config = (string | {
name: string
executes?: true
/**
 * @minItems 1
 */
code_keys?: string[]
})[]
export type Strings = string[]
/**
 * @minItems 1
 */
export type Embeds = string[]
/**
 * @minItems 2
 * @maxItems 2
 */
export type Pair = unknown[]
/**
 * @minItems 1
 */
export type Requires = {
runtime: string
/**
 * @minItems 1
 */
programs: string[]
phase: ("install" | "run")
constraint?: string
}[]
/**
 * @minItems 1
 */
export type KnownDirs = string[]
export type TextList = string[]
export type Value = (string | number | boolean | null | Value[] | {
[k: string]: Value
})
export type Configurations = Configuration1[]
/**
 * @minItems 1
 */
export type Unavailable1 = Reason[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson {
schema_version: 5
max_entries: number
entries: Entry[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "target".
 */
export interface Target {
kind: ("server" | "formatter" | "linter" | "debugger" | "package" | "interpreter" | "language" | "toolchain" | "requirement")
id: string
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "exclude".
 */
export interface Exclude {
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "serverSet".
 */
export interface ServerSet {
/**
 * @minItems 1
 */
peers?: Peer[]
interpreter?: Interpreter
schema_delivery?: SchemaDelivery
settings?: {
[k: string]: unknown
}
}
export interface Peer {
method: string
language: string
command: string
reply: string
shape: "tsserver"
init_options?: {
[k: string]: unknown
}
}
export interface Interpreter {
id: string
receives: {
in: ("settings" | "init_options")
/**
 * @minItems 1
 */
path: string[]
value: ("executable" | "folder")
}
}
export interface SchemaDelivery {
/**
 * @minItems 1
 */
path: string[]
shape: ("file_match_list" | "url_to_globs" | "pattern_to_url")
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "configSet".
 */
export interface ConfigSet {
config?: Config
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "linterSet".
 */
export interface LinterSet {
config?: Config
parser?: Parser
args?: Strings
stdin?: boolean
stream?: ("stdout" | "stderr" | "both")
append_file?: boolean
ignore_exitcode?: boolean
}
export interface Parser {
kind: ("regex" | "json")
[k: string]: unknown
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "languageSet".
 */
export interface LanguageSet {
/**
 * @minItems 1
 */
servers?: string[]
embeds?: Embeds
configuration?: Configuration
features?: Features
}
export interface Configuration {
comments?: ({
lineComment?: string
blockComment?: Pair
} | NotApplicable | Unavailable)
brackets?: (Pair[] | NotApplicable | Unavailable)
autoClosingPairs?: (OpenClose[] | NotApplicable | Unavailable)
surroundingPairs?: (OpenClose[] | NotApplicable | Unavailable)
indent?: ({
unit: string
tabSize?: number
} | NotApplicable | Unavailable)
wordPattern?: ((string | {
pattern: string
flags?: string
}) | NotApplicable | Unavailable)
folding?: ({
[k: string]: unknown
} | NotApplicable | Unavailable)
indentationRules?: ({
[k: string]: unknown
} | NotApplicable | Unavailable)
onEnterRules?: ({
[k: string]: unknown
}[] | NotApplicable | Unavailable)
}
export interface NotApplicable {
not_applicable: string
}
export interface Unavailable {
unavailable: string
}
export interface OpenClose {
open: string
close: string
notIn?: ("string" | "comment" | "regex")[]
}
export interface Features {
emmet?: true
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "interpreterSet".
 */
export interface InterpreterEnv {
label: string
programs?: string[]
marker?: string
/**
 * @minItems 1
 */
executable?: string[]
active_env?: string[]
/**
 * @minItems 1
 */
version_keys?: string[]
pin?: string
requires_trust?: true
[k: string]: unknown
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "requirementSet".
 */
export interface RequirementSet {
requires: Requires
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "toolchainSet".
 */
export interface ToolchainSet {
version_pattern?: string
constraint_syntax?: ("semver" | "pep440" | "go" | "maven" | "nuget" | "gem" | "composer" | "cargo" | "opam" | "luarocks")
docs?: Docs
managers?: Managers
installer?: Installer
known_dirs?: KnownDirs
}
export interface Docs {
[k: string]: string
}
export interface Managers {
/**
 * @minItems 1
 */
[k: string]: {
manager: string
package: string
}[]
}
export interface Installer {
[k: string]: {
label: string
command: string
url: string
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson`'s JSON-Schema
 * via the `definition` "debuggerSet".
 */
export interface DebuggerSet {
adapter?: ({
type: "executable"
id?: string
bin: string
args?: TextList
options?: Options
} | {
type: "server"
port: ("${port}" | number)
stdio?: {
args: TextList
}
id?: string
bin: string
args?: TextList
options?: Options
})
program_kind?: ("source" | "executable")
package?: string
configurations?: Configurations
runnable?: false
unavailable?: Unavailable1
}
export interface Options {
initialize_timeout_sec?: number
disconnect_timeout_sec?: number
max_retries?: number
}
export interface Configuration1 {
name: string
type: string
request: ("launch" | "attach")
program?: string
cwd?: string
args?: TextList
env?: {
[k: string]: string
}
port?: number
stopOnEntry?: boolean
stopAtEntry?: boolean
miDebuggerPath?: ExecutableRef
firefoxExecutable?: ExecutableRef
[k: string]: Value | string | "launch" | "attach" | TextList | {
[k: string]: string
} | number | boolean | ExecutableRef | undefined
}
export interface ExecutableRef {
bin: string
}
export interface Reason {
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
detail: string
}
