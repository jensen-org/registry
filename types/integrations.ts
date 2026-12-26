//! Generated from integrations/schema.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "id".
 */
export type Id = string
/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "sha256".
 */
export type Sha256 = string
/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "slug".
 */
export type Slug = string
/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "hex".
 */
export type Hex = string
/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "integrationIcon".
 */
export type IntegrationIcon = ({
simple_icons?: Slug
local?: true
hex?: Hex
} & IntegrationIcon1)
export type IntegrationIcon1 = ({
local?: never
hex?: never
[k: string]: unknown
} | {
simple_icons?: never
[k: string]: unknown
})
export type Env = {
name: string
secret: boolean
optional?: boolean
description?: string
from?: ("project_root" | "free_port" | "loopback_url")
}[]
/**
 * @minItems 1
 * @maxItems 64
 * 
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "words".
 */
export type Words = string[]

/**
 * Entry files under integrations/ and the integration items of index.yaml.
 */
export interface JensenRegistryIntegrations {
[k: string]: unknown
}
/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "integrationEntry".
 */
export interface IntegrationEntry {
id: Id
name: string
description: string
provider?: string
advised: boolean
default_on?: boolean
tags?: string[]
category: string
icon: IntegrationIcon
/**
 * @maxItems 8
 */
hosts?: string[]
native?: string
/**
 * @minItems 1
 * @maxItems 6
 */
auth: {
method: ("api_key" | "oauth" | "cli_login" | "none")
label?: string
fields?: Env
/**
 * @maxItems 32
 */
scopes?: string[]
}[]
/**
 * @maxItems 32
 */
permissions?: {
action: string
label: string
hint?: string
group?: string
write: boolean
}[]
default_mcp?: Id
/**
 * @maxItems 16
 */
skills?: Id[]
/**
 * @maxItems 64
 */
requests?: RequestTool[]
commands?: ForgeCommands
}
/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "requestTool".
 */
export interface RequestTool {
tool: string
does: ("open" | "retarget" | "merge" | "write")
branch_arg?: string
head_arg?: string
update_arg?: string
}
/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "forgeCommands".
 */
export interface ForgeCommands {
program: string
request: {
noun: string
open: Words
edit: Words
merge: Words
base_flags: Words
head_flags: Words
open_valued_flags: Words
head_repository_flags: string[]
edit_valued_flags: Words
merge_valued_flags: Words
}
release: {
noun: string
change: Words
}
repository_flags: Words
api: {
noun: string
graphql: string
method_flags: Words
field_flags: Words
input_flags: Words
valued_flags: Words
write_flags: Words
talk: Words
branch_content: Words
merge: Words
release: string
/**
 * @minItems 1
 */
roots: {
segment: string
depth: number
}[]
}
/**
 * @maxItems 64
 */
quick_actions: string[]
}
/**
 * This interface was referenced by `JensenRegistryIntegrations`'s JSON-Schema
 * via the `definition` "indexIntegration".
 */
export interface IndexIntegration {
id: Id
name: string
description: string
provider?: string
advised: boolean
default_on?: boolean
tags?: string[]
category: string
hosts?: string[]
native?: string
auth: unknown[]
mcp: {
id: Id
default: boolean
}[]
permissions: unknown[]
/**
 * @maxItems 16
 */
skills?: Id[]
icon: {
source: string
path: string
url: string
sha256: Sha256
size: number
hex: Hex
}
default_mcp?: Id
/**
 * @maxItems 64
 */
requests?: RequestTool[]
commands?: ForgeCommands
}
