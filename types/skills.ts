//! Generated from skills/schema.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `JensenRegistrySkills`'s JSON-Schema
 * via the `definition` "id".
 */
export type Id = string
/**
 * This interface was referenced by `JensenRegistrySkills`'s JSON-Schema
 * via the `definition` "sha256".
 */
export type Sha256 = string

/**
 * Entry files under skills/ and the skill items of index.yaml.
 */
export interface JensenRegistrySkills {
[k: string]: unknown
}
/**
 * This interface was referenced by `JensenRegistrySkills`'s JSON-Schema
 * via the `definition` "skillEntry".
 */
export interface SkillEntry {
id: Id
repo: string
path: string
ref: string
provider?: string
license?: string
advised: boolean
tags?: string[]
}
/**
 * This interface was referenced by `JensenRegistrySkills`'s JSON-Schema
 * via the `definition` "indexSkill".
 */
export interface IndexSkill {
id: Id
name: string
description: string
provider?: string
license?: string
advised: boolean
tags?: string[]
repo: string
path: string
ref: string
commit: string
content_hash: Sha256
/**
 * @minItems 1
 */
files: {
path: string
url: string
sha256: Sha256
size: number
}[]
}
