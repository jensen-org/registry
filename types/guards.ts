//! Generated from guards/schema/guards.json by npm run types, do not edit by hand.

export interface HttpsGithubComJensenOrgRegistryGuardsSchemaGuardsJson {
sandbox: {
caches: {
[k: string]: string
}
/**
 * @minItems 1
 */
groups: string[]
/**
 * @minItems 1
 */
credential_names: string[]
}
assistants: {
[k: string]: {
user_file?: string
/**
 * @minItems 1
 */
events: {
event: string
matcher?: string
timeout: number
}[]
translate?: {
event_field: string
/**
 * @minItems 1
 */
context_events: string[]
/**
 * @minItems 1
 */
deny_events: string[]
decode: string
encode: string
}
}
}
/**
 * @minItems 1
 */
suggestions: {
label: string
text: string
}[]
}
