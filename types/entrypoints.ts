//! Generated from tools/schema/entrypoints.json by npm run types, do not edit by hand.

export interface HttpsGithubComJensenOrgRegistryToolsSchemaEntrypointsJson {
schema_version: 5
upstream?: {
[k: string]: unknown
}
entrypoints: {
id: string
manifest: string
format: ("toml" | "json" | "yaml" | "xml" | "ruby" | "gradle")
declarations: {
kind: ("binary" | "script" | "export" | "test_target" | "main")
selector: string
}[]
implicit: string[]
}[]
}
