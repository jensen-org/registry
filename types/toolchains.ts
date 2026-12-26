//! Generated from tools/schema/toolchains.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaToolchainsJson`'s JSON-Schema
 * via the `definition` "constraintSyntax".
 */
export type ConstraintSyntax = ("semver" | "pep440" | "go" | "maven" | "nuget" | "gem" | "composer" | "cargo" | "opam" | "luarocks")

export interface HttpsGithubComJensenOrgRegistryToolsSchemaToolchainsJson {
schema_version: 5
toolchains: Toolchain[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaToolchainsJson`'s JSON-Schema
 * via the `definition` "toolchain".
 */
export interface Toolchain {
id: string
/**
 * @minItems 1
 */
programs: string[]
/**
 * @minItems 1
 */
probe: string[]
version_pattern: string
constraint_syntax: ConstraintSyntax
docs?: {
[k: string]: string
}
managers?: {
/**
 * @minItems 1
 */
[k: string]: {
manager: string
package: string
}[]
}
installer?: {
[k: string]: {
label: string
command: string
url: string
}
}
/**
 * @minItems 1
 */
known_dirs?: string[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaToolchainsJson`'s JSON-Schema
 * via the `definition` "os".
 */
export interface Os {

}
