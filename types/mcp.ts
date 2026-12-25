//! Generated from mcp/schema.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `JensenRegistryMCPServers`'s JSON-Schema
 * via the `definition` "id".
 */
export type Id = string
/**
 * This interface was referenced by `JensenRegistryMCPServers`'s JSON-Schema
 * via the `definition` "sha256".
 */
export type Sha256 = string
/**
 * This interface was referenced by `JensenRegistryMCPServers`'s JSON-Schema
 * via the `definition` "envName".
 */
export type EnvName = string
/**
 * This interface was referenced by `JensenRegistryMCPServers`'s JSON-Schema
 * via the `definition` "env".
 */
export type Env = {
name: string
secret: boolean
optional?: boolean
description?: string
from?: ("project_root" | "free_port" | "loopback_url")
}[]
/**
 * @maxItems 8
 * 
 * This interface was referenced by `JensenRegistryMCPServers`'s JSON-Schema
 * via the `definition` "headers".
 */
export type Headers = {
name: string
scheme: ("bearer" | "basic" | "raw")
secret: EnvName
user?: EnvName
}[]

/**
 * Entry files under mcp/ and the MCP items of index.yaml. Also holds the env and header shapes that integrations reuse.
 */
export interface JensenRegistryMCPServers {
[k: string]: unknown
}
export interface McpEntry {
id: Id
description: string
provider?: string
license?: string
advised: boolean
tags?: string[]
transport: ("stdio" | "http")
url?: string
package?: {
ecosystem: ("npm" | "pypi")
name: string
bin: string
args?: string[]
}
env?: Env
headers?: Headers
oauth?: boolean
/**
 * @maxItems 12
 */
serves?: Id[]
}
/**
 * This interface was referenced by `JensenRegistryMCPServers`'s JSON-Schema
 * via the `definition` "indexMcp".
 */
export interface IndexMcp {
id: Id
description: string
provider?: string
license?: string
advised: boolean
tags?: string[]
transport: ("stdio" | "http")
url?: string
package?: {
ecosystem: ("npm" | "pypi")
name: string
version: string
purl: string
bin: string
args?: string[]
lockfile: {
path: string
url: string
sha256: Sha256
}
}
env: Env
headers?: Headers
oauth?: boolean
/**
 * @maxItems 12
 */
serves?: Id[]
}
