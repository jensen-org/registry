//! Generated from tools/schema/packages.json by npm run types, do not edit by hand.

export type Strings = string[]
/**
 * @minItems 1
 */
export type Unavailable = Reason[]

export interface HttpsGithubComJensenOrgRegistryToolsSchemaPackagesJson {
schema_version: 5
upstream: {
[k: string]: unknown
}
packages: Package[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaPackagesJson`'s JSON-Schema
 * via the `definition` "package".
 */
export interface Package {
id: string
source: string
coordinate: string
version: string
qualifiers?: {
[k: string]: string
}
description?: string
homepage?: string
languages?: Strings
filetypes?: Strings
categories?: Strings
lspconfig?: string
extra_packages?: Strings
supported_platforms?: Strings
runs_script?: true
/**
 * @minItems 1
 */
requires?: {
runtime: string
/**
 * @minItems 1
 */
programs: string[]
phase: ("install" | "run")
constraint?: string
}[]
class?: ("A" | "B" | "C")
/**
 * Class A npm packages whose binary ships in one optional dependency per platform. Install the entry whose os, cpu and libc match the host, from url, and check integrity.
 * 
 * @minItems 1
 */
platform_packages?: {
name: string
version: string
os: string[]
cpu: string[]
libc?: string[]
integrity: string
url: string
}[]
bin?: {
[k: string]: {
client: string
target?: string
}
}
share?: {
[k: string]: string
}
opt?: {
[k: string]: string
}
artifacts?: Artifact[]
unavailable?: Unavailable
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaPackagesJson`'s JSON-Schema
 * via the `definition` "artifact".
 */
export interface Artifact {
targets: Strings
files?: File[]
file?: string
bin?: {
[k: string]: string
}
clients?: {
[k: string]: string
}
run?: string
env?: {
[k: string]: string
}
staged?: boolean
extra?: {
[k: string]: unknown
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryToolsSchemaPackagesJson`'s JSON-Schema
 * via the `definition` "file".
 */
export interface File {
name: string
url?: string
dest?: string
sha256?: string
}
export interface Reason {
cause: ("missing_field" | "package_binary" | "unknown_language" | "asset_missing" | "no_upstream_query" | "invalid_upstream_query")
detail: string
}
