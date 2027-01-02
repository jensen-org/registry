//! Generated from runtimes/schema.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "id".
 */
export type Id = string
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "program".
 */
export type Program = string
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "path".
 */
export type Path = string
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "strings".
 */
export type Strings = string[]
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "scope".
 */
export type Scope = ("user" | "project")

/**
 * Entry files under runtimes/ and the runtime items of index.yaml. Every field a runtime declares is backed by a vendor documentation url in docs.
 */
export interface JensenRegistryRuntimes {
[k: string]: unknown
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "install".
 */
export interface Install {
label: string
commands: Strings
docs_url?: string
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "acp".
 */
export interface Acp {
program: Program
args?: Strings
env?: {
[k: string]: string
}
ready?: {
args: Strings
contains?: string
}
login?: Strings
requires?: Program[]
install: Install
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "mcp".
 */
export interface Mcp {
via: ("session" | "command" | "file")
add?: Strings
config?: Path
format?: ("json" | "toml")
project?: Path
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "launch".
 */
export interface Launch {
args?: Strings
print_args?: Strings
lean_args?: Strings
system_prompt_flag?: string
resume_args?: Strings
writable_root_flag?: string
document?: {
variable: string
document: string
}
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "runtimeEntry".
 * 
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "indexRuntime".
 */
export interface RuntimeEntry {
id: Id
label: string
tier: (1 | 2)
program: Program
aliases?: Id[]
/**
 * @minItems 1
 */
docs: string[]
config_dir: Path
acp_registry?: Id
acp?: Acp
mcp: Mcp
guidance?: {
file: Path
include?: Path
}
hooks?: ("claude" | "codex" | "gemini")
/**
 * @minItems 1
 */
hook_events?: {
event: string
matcher?: string
timeout: number
}[]
hooks_file?: Path
launch?: Launch
trusted_mcp?: Strings
assets?: Assets
transcript?: Transcript
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "assets".
 */
export interface Assets {
skills?: Place[]
commands?: Place[]
agents?: Place[]
mcp?: McpFile[]
guidance?: Path[]
plugins?: boolean
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "place".
 */
export interface Place {
scope: Scope
dir: Path
origin: Id
native: boolean
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "mcpFile".
 */
export interface McpFile {
scope: Scope
path: Path
shape: ("mcp_servers" | "claude_json" | "opencode" | "toml")
origin: Id
native: boolean
}
/**
 * This interface was referenced by `JensenRegistryRuntimes`'s JSON-Schema
 * via the `definition` "transcript".
 */
export interface Transcript {
format: ("claude_jsonl" | "codex_rollout" | "gemini_chat" | "pi_session" | "opencode_sqlite" | "goose_sqlite" | "hermes_sqlite")
/**
 * @minItems 1
 */
locations: {
root: string
env?: string
pattern: string
}[]
}
