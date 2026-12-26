//! Generated from architecture/schema.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `JensenRegistryArchitectureCatalog`'s JSON-Schema
 * via the `definition` "resourceType".
 */
export type ResourceType = string
/**
 * This interface was referenced by `JensenRegistryArchitectureCatalog`'s JSON-Schema
 * via the `definition` "attributePath".
 */
export type AttributePath = string

/**
 * Files under architecture/: per Terraform resource type, how an architecture view names, describes, nests and annotates it. The tools bundle carries them merged as its architecture key.
 */
export interface JensenRegistryArchitectureCatalog {
[k: string]: unknown
}
/**
 * This interface was referenced by `JensenRegistryArchitectureCatalog`'s JSON-Schema
 * via the `definition` "typeEntry".
 */
export interface TypeEntry {
type: ResourceType
service: string
purpose: string
role: ("network" | "compute" | "workload" | "identity" | "storage" | "platform")
group_level?: number
group_parent?: ResourceType[]
parent_ref?: AttributePath[]
show?: AttributePath[]
compact?: boolean
}
/**
 * This interface was referenced by `JensenRegistryArchitectureCatalog`'s JSON-Schema
 * via the `definition` "architectureFile".
 */
export interface ArchitectureFile {
schema_version: 1
provider: string
/**
 * @minItems 1
 */
types: TypeEntry[]
}
/**
 * This interface was referenced by `JensenRegistryArchitectureCatalog`'s JSON-Schema
 * via the `definition` "architectureBundle".
 */
export interface ArchitectureBundle {
schema_version: 1
/**
 * @minItems 1
 */
types: TypeEntry[]
}
