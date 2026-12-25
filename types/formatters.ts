//! Generated from tools/schema/formatters.json by npm run types, do not edit by hand.

export type Strings = string[]
/**
 * Arguments after the program, translated from conform.nvim. {file} stands for the path of the file being formatted.
 */
export type Strings1 = string[]
/**
 * Arguments used instead of args when only a selection is formatted (conform runner: `if ctx.range and config.range_args`).
 */
export type Strings2 = string[]
/**
 * conform `cwd = util.root_file(markers)`, which is `vim.fs.root(dirname of the file, markers)`: the working directory is the nearest ancestor of the file that holds one of these names. Absent means no cwd rule.
 */
export type Strings3 = string[]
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
/**
 * @minItems 1
 */
export type Unavailable = Reason[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaFormattersJson {
schema_version: 5
upstream: {
[k: string]: unknown
}
formatters: Entry[]
shared?: {
[k: string]: unknown
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaFormattersJson`'s JSON-Schema
 * via the `definition` "entry".
 */
export interface Entry {
id: string
package?: string
runnable?: false
filetypes?: Strings
command?: string
args?: Strings1
range_args?: Strings2
/**
 * conform `stdin`: send the text on standard input (default true). When false, conform writes the text to a temporary file named by tmpfile_format, runs the program on it and reads the formatted text back from that file.
 */
stdin?: boolean
cwd_markers?: Strings3
/**
 * conform: when no working directory is found from cwd_markers, do not run the formatter (default false).
 */
require_cwd?: boolean
/**
 * conform: exit codes that indicate success (default [0]). Any other code is a failed run and the formatted text is not used.
 */
exit_codes?: number[]
/**
 * conform passes it to `vim.system`, which sets these variables for the process and inherits the current environment otherwise.
 */
env?: {
[k: string]: unknown
}
config?: Config
priority?: number
unavailable?: Unavailable
args_ref?: string
}
export interface Reason {
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
detail: string
}
