//! Generated from tools/schema/servers.json by npm run types, do not edit by hand.

/**
 * @minItems 1
 */
export type Unavailable = Reason[]
export type Strings = string[]
/**
 * @minItems 1
 */
export type Markers = string[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaServersJson {
schema_version: 5
upstream: {
[k: string]: unknown
}
servers: Entry[]
interpreters: InterpreterDef[]
shared?: {
[k: string]: unknown
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaServersJson`'s JSON-Schema
 * via the `definition` "entry".
 */
export interface Entry {
id: string
package?: string
runnable?: false
unavailable?: Unavailable
cmd?: Strings
root?: Root
settings?: {
[k: string]: unknown
}
settings_schema?: {
[k: string]: unknown
}
peers?: Peer[]
interpreter?: Interpreter
root_ref?: string
interpreter_ref?: string
schema_delivery?: SchemaDelivery
}
export interface Reason {
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
detail: string
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaServersJson`'s JSON-Schema
 * via the `definition` "root".
 */
export interface Root {
markers?: Markers
pick?: ("topmost" | "nearest")
when_none?: ("project-folder" | "single-file" | "not-offered")
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaServersJson`'s JSON-Schema
 * via the `definition` "peer".
 */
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
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaServersJson`'s JSON-Schema
 * via the `definition` "interpreter".
 */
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
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaServersJson`'s JSON-Schema
 * via the `definition` "schemaDelivery".
 */
export interface SchemaDelivery {
/**
 * @minItems 1
 */
path: string[]
shape: ("file_match_list" | "url_to_globs" | "pattern_to_url")
}
export interface InterpreterDef {
id: string
[k: string]: unknown
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaServersJson`'s JSON-Schema
 * via the `definition` "interpreterEnv".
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
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaServersJson`'s JSON-Schema
 * via the `definition` "interpreterDef".
 */
export interface InterpreterEnv1 {
id: string
[k: string]: unknown
}
