//! Generated from tools/schema/common.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaCommonJson`'s JSON-Schema
 * via the `definition` "strings".
 */
export type Strings = string[]
/**
 * @minItems 1
 * 
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaCommonJson`'s JSON-Schema
 * via the `definition` "config".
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
 * 
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaCommonJson`'s JSON-Schema
 * via the `definition` "markers".
 */
export type Markers = string[]
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaCommonJson`'s JSON-Schema
 * via the `definition` "cause".
 */
export type Cause = ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")

export interface HttpsGithubComJensenOrgRegistryToolsSchemaCommonJson {
[k: string]: unknown
}
