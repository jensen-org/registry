//! Generated from clients/schema.json by npm run types, do not edit by hand.

export type HttpsGithubComJensenOrgRegistryClientsSchemaJson = {
id: string
kind: ("package-manager" | "builder" | "launcher")
source?: string
uses?: string
runs_script?: true
requires?: {
program: string
runtime: string
runs?: string
probe?: Argv
}
hosts?: string[]
/**
 * @minItems 1
 */
dependency_dirs?: string[]
/**
 * @minItems 1
 */
output_dirs?: string[]
/**
 * @minItems 1
 */
lock_files?: string[]
/**
 * @minItems 1
 */
mirror_env?: string[]
bin_root?: Platforms
env?: {
[k: string]: string
}
/**
 * @minItems 1
 */
install?: Step[]
archive_layout?: ("npm" | "wheel" | "nupkg")
launcher_script?: string
locked_install?: {
lock_file: string
manifest?: {
file: string
template: string
}
/**
 * @minItems 1
 */
steps: Argv[]
}
runner?: {
program: string
args: Argv
name_pattern: string
version_pattern: string
}
launcher?: ({
[k: string]: unknown
} & {
runner?: Argv
target?: string
link?: string
})
}
/**
 * @minItems 1
 * 
 * This interface was referenced by `undefined`'s JSON-Schema
 * via the `definition` "argv".
 */
export type Argv = string[]
/**
 * This interface was referenced by `undefined`'s JSON-Schema
 * via the `definition` "step".
 */
export type Step = ({
run?: Argv
env?: {
[k: string]: string
}
cwd?: string
when?: string
unless?: string
platform?: ("unix" | "windows")
download?: string
extract?: string
to?: string
download_files?: true
extract_files?: true
} & Step1)
export type Step1 = {
[k: string]: unknown
}

/**
 * This interface was referenced by `undefined`'s JSON-Schema
 * via the `definition` "platforms".
 */
export interface Platforms {
unix: string
windows: string
}
export interface Client {
id: string
kind: ("package-manager" | "builder" | "launcher")
source?: string
uses?: string
runs_script?: true
requires?: {
program: string
runtime: string
runs?: string
probe?: Argv
}
hosts?: string[]
/**
 * @minItems 1
 */
dependency_dirs?: string[]
/**
 * @minItems 1
 */
output_dirs?: string[]
/**
 * @minItems 1
 */
lock_files?: string[]
/**
 * @minItems 1
 */
mirror_env?: string[]
bin_root?: Platforms
env?: {
[k: string]: string
}
/**
 * @minItems 1
 */
install?: Step[]
archive_layout?: ("npm" | "wheel" | "nupkg")
launcher_script?: string
locked_install?: {
lock_file: string
manifest?: {
file: string
template: string
}
/**
 * @minItems 1
 */
steps: Argv[]
}
runner?: {
program: string
args: Argv
name_pattern: string
version_pattern: string
}
launcher?: ({
[k: string]: unknown
} & {
runner?: Argv
target?: string
link?: string
})
}
