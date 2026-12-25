//! Generated from tools/schema/debuggers.json by npm run types, do not edit by hand.

export type Strings = string[]
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson`'s JSON-Schema
 * via the `definition` "adapter".
 */
export type Adapter = ({
type: "executable"
id?: string
bin: Text
args?: TextList
options?: Options
} | {
type: "server"
port: ("${port}" | number)
stdio?: {
args: TextList
}
id?: string
bin: Text
args?: TextList
options?: Options
})
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson`'s JSON-Schema
 * via the `definition` "text".
 */
export type Text = string
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson`'s JSON-Schema
 * via the `definition` "textList".
 */
export type TextList = Text[]
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson`'s JSON-Schema
 * via the `definition` "value".
 */
export type Value = (Text | number | boolean | null | Value[] | {
[k: string]: Value
})
/**
 * @minItems 1
 */
export type Unavailable = Reason[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson {
schema_version: 5
upstream: {
[k: string]: unknown
}
debuggers: Entry[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson`'s JSON-Schema
 * via the `definition` "entry".
 */
export interface Entry {
id: string
package?: string
runnable?: false
filetypes?: Strings
adapter?: Adapter
configurations?: Configuration[]
unavailable?: Unavailable
program_kind?: ("source" | "executable")
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson`'s JSON-Schema
 * via the `definition` "options".
 */
export interface Options {
initialize_timeout_sec?: number
disconnect_timeout_sec?: number
max_retries?: number
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson`'s JSON-Schema
 * via the `definition` "configuration".
 */
export interface Configuration {
name: string
type: string
request: ("launch" | "attach")
program?: Text
cwd?: Text
args?: TextList
env?: {
[k: string]: Text
}
port?: number
stopOnEntry?: boolean
stopAtEntry?: boolean
miDebuggerPath?: ExecutableRef
firefoxExecutable?: ExecutableRef
[k: string]: Value | string | "launch" | "attach" | TextList | {
[k: string]: Text
} | number | boolean | ExecutableRef | undefined
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson`'s JSON-Schema
 * via the `definition` "executableRef".
 */
export interface ExecutableRef {
bin: Text
}
export interface Reason {
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
detail: string
}
