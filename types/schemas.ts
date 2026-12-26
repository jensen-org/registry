//! Generated from tools/schema/schemas.json by npm run types, do not edit by hand.

export interface HttpsGithubComJensenOrgRegistryToolsSchemaSchemasJson {
schema_version: 5
schemas: Schema[]
repo: string
commit: string
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaSchemasJson`'s JSON-Schema
 * via the `definition` "schema".
 */
export interface Schema {
id: string
url: string
/**
 * @minItems 1
 */
file_match: string[]
/**
 * @minItems 1
 */
file_match_regex?: string[]
/**
 * @minItems 1
 */
filetypes?: string[]
}
