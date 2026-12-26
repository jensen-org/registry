//! Generated from tools/schema/linters.json by npm run types, do not edit by hand.

/**
 * @minItems 1
 */
export type Unavailable = Reason[]
export type Strings = string[]
/**
 * Arguments after the program, as nvim-lint passes them.
 */
export type Strings1 = string[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaLintersJson {
schema_version: 5
upstream: {
[k: string]: unknown
}
linters: Entry[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaLintersJson`'s JSON-Schema
 * via the `definition` "entry".
 */
export interface Entry {
id: string
package?: string
runnable?: false
unavailable?: Unavailable
filetypes?: Strings
cmd?: string
args?: Strings1
/**
 * nvim-lint `stdin`: true when the linter reads the content on standard input, false when it does not, and then the file name is added to the arguments.
 */
stdin?: boolean
/**
 * nvim-lint `append_fname`: append the file name to args when stdin is false (default true).
 */
append_file?: boolean
/**
 * nvim-lint `stream`: which output holds the findings, stdout, stderr or both. Defaults to stdout.
 */
stream?: ("stdout" | "stderr" | "both")
/**
 * nvim-lint: true when a non zero exit code is normal for the linter. Otherwise nvim-lint warns that the command exited with that code.
 */
ignore_exitcode?: boolean
/**
 * nvim-lint: a custom environment for the process. It replaces the entire environment, it is not additive, except that PATH is kept when not set.
 */
env?: {
[k: string]: unknown
}
parser?: Parser
config?: unknown[]
priority?: number
}
export interface Reason {
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
detail: string
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaLintersJson`'s JSON-Schema
 * via the `definition` "parser".
 */
export interface Parser {
kind: ("regex" | "json")
[k: string]: unknown
}
