//! Generated from tools/schema/unavailable.json by npm run types, do not edit by hand.

/**
 * @minItems 1
 * 
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaUnavailableJson`'s JSON-Schema
 * via the `definition` "unavailable".
 */
export type Unavailable = Reason[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaUnavailableJson {
[k: string]: unknown
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaUnavailableJson`'s JSON-Schema
 * via the `definition` "reason".
 */
export interface Reason {
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
detail: string
}
