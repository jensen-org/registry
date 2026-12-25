//! Generated from sandbox/schema/policies.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson`'s JSON-Schema
 * via the `definition` "id".
 */
export type Id = string
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson`'s JSON-Schema
 * via the `definition` "path".
 */
export type Path = string
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson`'s JSON-Schema
 * via the `definition` "paths".
 */
export type Paths = Path[]
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson`'s JSON-Schema
 * via the `definition` "domains".
 */
export type Domains = string[]
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson`'s JSON-Schema
 * via the `definition` "source".
 */
export type Source = string

export interface HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson {
schema_version: 1
/**
 * @minItems 1
 */
harnesses: Harness[]
/**
 * @minItems 1
 */
toolchains: Toolchain[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson`'s JSON-Schema
 * via the `definition` "harness".
 */
export interface Harness {
id: Id
write: Paths
domains: Domains
source: Source
native_sandbox_off_env?: {
[k: string]: string
}
native_sandbox_source?: Source
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson`'s JSON-Schema
 * via the `definition` "toolchain".
 */
export interface Toolchain {
id: Id
/**
 * @minItems 1
 */
markers?: string[]
read?: Paths
write?: Paths
domains: Domains
source: Source
}
