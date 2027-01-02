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
 * @minItems 1
 * 
 * This interface was referenced by `JensenRegistrySkills`'s JSON-Schema
 * via the `definition` "categories".
 */
export type Categories = ("review" | "planning" | "design" | "implementation" | "testing" | "verification" | "debugging" | "delivery" | "setup" | "writing" | "research" | "teaching" | "diagrams" | "backend" | "frontend")[]
/**
 * @minItems 1
 * 
 * This interface was referenced by `JensenRegistrySkills`'s JSON-Schema
 * via the `definition` "languages".
 */
export type Languages = Id[]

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
categories: Categories
languages?: Languages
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
license: string
advised: boolean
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
categories: Categories
languages?: Languages
}
