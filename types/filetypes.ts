//! Generated from tools/schema/filetypes.json by npm run types, do not edit by hand.

/**
 * @minItems 1
 * 
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson`'s JSON-Schema
 * via the `definition` "embeds".
 */
export type Embeds = string[]
/**
 * @minItems 1
 */
export type Markers = string[]
/**
 * @minItems 2
 * @maxItems 2
 * 
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson`'s JSON-Schema
 * via the `definition` "pair".
 */
export type Pair = unknown[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson {
schema_version: 5
upstream: {
[k: string]: unknown
}
filetypes: {
id: string
language_id: string
file_types?: string[]
globs?: string[]
shebangs?: string[]
aliases?: string[]
servers?: string[]
highlights?: {
url: string
sha256: string
}[]
grammar?: string
embeds?: Embeds
markers?: Markers
configuration?: Configuration
/**
 * @minItems 1
 */
fence_names: string[]
features?: Features
}[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson`'s JSON-Schema
 * via the `definition` "configuration".
 */
export interface Configuration {
comments?: ({
lineComment?: string
blockComment?: Pair
} | NotApplicable | Unavailable)
brackets?: (Pair[] | NotApplicable | Unavailable)
autoClosingPairs?: (OpenClose[] | NotApplicable | Unavailable)
surroundingPairs?: (OpenClose[] | NotApplicable | Unavailable)
indent?: ({
unit: string
tabSize?: number
} | NotApplicable | Unavailable)
wordPattern?: ((string | {
pattern: string
flags?: string
}) | NotApplicable | Unavailable)
folding?: ({
[k: string]: unknown
} | NotApplicable | Unavailable)
indentationRules?: ({
[k: string]: unknown
} | NotApplicable | Unavailable)
onEnterRules?: ({
[k: string]: unknown
}[] | NotApplicable | Unavailable)
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson`'s JSON-Schema
 * via the `definition` "notApplicable".
 */
export interface NotApplicable {
not_applicable: string
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson`'s JSON-Schema
 * via the `definition` "unavailable".
 */
export interface Unavailable {
unavailable: string
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson`'s JSON-Schema
 * via the `definition` "openClose".
 */
export interface OpenClose {
open: string
close: string
notIn?: ("string" | "comment" | "regex")[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson`'s JSON-Schema
 * via the `definition` "features".
 */
export interface Features {
emmet?: true
}
