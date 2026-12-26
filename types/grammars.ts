//! Generated from grammars/schema.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "id".
 */
export type Id = string
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "sha256".
 */
export type Sha256 = string
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "commit".
 */
export type Commit = string
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "https".
 */
export type Https = string
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "installable".
 */
export type Installable = {
id: Id
version: string
url: Https
sha256: Sha256
provenance: ("github-digest" | "github-attestation" | "upstream-checksum" | "jensen-computed" | "jensen-built")
abi: number
attested?: Attested
computed?: Computed
built?: Built
queries: Query[]
/**
 * @minItems 1
 */
unavailable?: UnavailableQuery[]
}

/**
 * grammars/grammars.yaml, the catalog of built grammars whose wasm is an upstream release asset or was built by the registry CI, and grammars/pins.yaml, the pinned commits the registry CI builds from, which never ship.
 */
export interface JensenRegistryGrammars {
[k: string]: unknown
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "unavailableQuery".
 */
export interface UnavailableQuery {
name: ("highlights" | "indents" | "folds" | "imports")
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
detail: string
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "query".
 */
export interface Query {
name: ("highlights" | "tags" | "locals" | "injections" | "metrics" | "imports" | "folds" | "indents" | "config")
path: string
sha256: Sha256
generated?: true
derived?: true
upstream?: QueryFile
/**
 * @minItems 1
 */
compose?: QueryInput[]
vendor?: {
repo: string
revision: Commit
/**
 * @minItems 1
 */
paths: string[]
}
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "queryFile".
 */
export interface QueryFile {
repo: Https
revision: Commit
path: string
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "queryInput".
 */
export interface QueryInput {
repo: Https
revision: Commit
path: string
sha256: Sha256
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "attested".
 */
export interface Attested {
commit: Commit
signer: Https
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "computed".
 */
export interface Computed {
algorithm: "sha256"
revision: Commit
date: string
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "built".
 */
export interface Built {
repo: string
revision: Commit
location?: string
generate?: true
cli: string
wasi_sdk: string
date: string
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "pin".
 */
export interface Pin {
id: Id
version: Commit
source: {
repo: string
revision: Commit
location?: string
generate?: true
}
queries: Query[]
/**
 * @minItems 1
 */
unavailable?: UnavailableQuery[]
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "record".
 */
export interface Record {
id: Id
revision: Commit
location?: string
url: Https
sha256: Sha256
abi: number
cli: string
wasi_sdk: string
date: string
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "builtFile".
 */
export interface BuiltFile {
schema_version: 5
grammars: Record[]
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "unbuildableFile".
 */
export interface UnbuildableFile {
schema_version: 5
grammars: {
id: string
revision: string
location?: string
cause: ("cpp_scanner" | "libc_symbol")
detail: string
}[]
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "installableFile".
 */
export interface InstallableFile {
schema_version: 5
queries_bundle: {
url: Https
sha256: Sha256
}
grammars: Installable[]
}
/**
 * This interface was referenced by `JensenRegistryGrammars`'s JSON-Schema
 * via the `definition` "pinsFile".
 */
export interface PinsFile {
schema_version: 5
grammars: Pin[]
}
