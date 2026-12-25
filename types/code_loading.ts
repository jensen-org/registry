//! Generated from tools/schema/code_loading.json by npm run types, do not edit by hand.

export interface HttpsGithubComJensenOrgRegistryToolsSchemaCodeLoadingJson {
schema_version: 5
/**
 * @minItems 1
 */
rules: ({
[k: string]: unknown
} & {
id: string
/**
 * @minItems 1
 */
names: string[]
executes?: true
/**
 * @minItems 1
 */
code_keys?: string[]
/**
 * @minItems 1
 */
attach?: string[]
/**
 * @minItems 1
 */
evidence: {
url: string
quote: string
}[]
})[]
}
