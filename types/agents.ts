//! Generated from agents/schema.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `JensenRegistryAgents`'s JSON-Schema
 * via the `definition` "id".
 */
export type Id = string

/**
 * Entry files under agents/ and the agent items of index.yaml.
 */
export interface JensenRegistryAgents {
[k: string]: unknown
}
/**
 * This interface was referenced by `JensenRegistryAgents`'s JSON-Schema
 * via the `definition` "agentEntry".
 * 
 * This interface was referenced by `JensenRegistryAgents`'s JSON-Schema
 * via the `definition` "indexAgent".
 */
export interface AgentEntry {
id: Id
name: string
summary: string
prompt: string
trigger: ("ask" | "diff")
skills?: Id[]
}
