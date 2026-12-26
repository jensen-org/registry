//! Generated from tools/schema/testrunners.json by npm run types, do not edit by hand.

/**
 * @minItems 1
 */
export type Markers = string[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaTestrunnersJson {
schema_version: 5
upstream?: {
[k: string]: unknown
}
testrunners: {
id: string
package?: string
filetypes?: string[]
root?: {
markers?: Markers
pick?: ("topmost" | "nearest")
when_none?: ("project-folder" | "single-file" | "not-offered")
}
/**
 * @minItems 1
 */
cmd: string[]
pattern: string
coverage?: {
path: string
format: ("lcov" | "go_cover" | "istanbul_json" | "cobertura" | "jacoco" | "clover")
}
}[]
}
