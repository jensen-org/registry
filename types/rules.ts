//! Generated from rules/schema.json by npm run types, do not edit by hand.

/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "text".
 */
export type Text = string
/**
 * @minItems 1
 * 
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "texts".
 */
export type Texts = string[]
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "argvs".
 */
export type Argvs = string[][]

/**
 * Each file under rules/ against the $defs entry of its name. Jensen refuses the whole catalog on a file it cannot read, so required lists are never empty.
 */
export interface HttpsGithubComJensenOrgRegistryRulesSchemaJson {
[k: string]: unknown
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "commands".
 */
export interface Commands {
schema_version: 5
/**
 * @minItems 1
 */
command_classes: {
key: Text
label: Text
programs?: Texts
markers?: Texts
}[]
/**
 * @minItems 1
 */
condensed_commands: {
program: Text
subcommands?: Argvs
}[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "deployment".
 */
export interface Deployment {
schema_version: 5
deployment: {
system_namespaces: Texts
secret_holder_keys: Texts
version_names: Texts
version_suffixes: Texts
config_files: {
names?: Texts
prefixes?: Texts
suffixes?: Texts
directories?: Texts
}
/**
 * @minItems 1
 */
sources: {
kind: ("dot_env" | "compose" | "helm_values" | "kustomize_overlay" | "terraform_vars")
/**
 * @minItems 1
 */
any_of: {
names?: Texts
prefixes?: Texts
suffixes?: Texts
directories?: Texts
}[]
}[]
pipeline_files: Texts
pipeline_directories: Texts
compose_files: Texts
container_files: Texts
process_files: Texts
chart_files: Texts
flag_prefixes: Texts
flag_suffixes: Texts
service_roots: Texts
value_holder_keys: Texts
connect_words: Texts
image_job_words: Texts
undo_words: Texts
/**
 * @minItems 1
 */
workspace_manifests: {
file: Text
marker: Text
}[]
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "environment".
 */
export interface Environment {
schema_version: 5
environment: {
inherited: {
exact: Texts
prefixes: Texts
}
dangerous: {
exact: Texts
prefixes: Texts
}
caller_allowed: {
exact: Texts
prefixes: Texts
}
platform: {
exact: Texts
prefixes: Texts
}
cloud_prefixes: Texts
loader_prefixes: Texts
credential_suffixes: Texts
gateway_prefixes: Texts
network_keys: Texts
private_directories: Texts
person_sockets: Texts
expired_credential_messages: Texts
secret_words: Texts
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "gate".
 */
export interface Gate {
schema_version: 5
gate: {
build_files: Texts
target: Text
runner: Text
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "generated-files".
 */
export interface GeneratedFiles {
schema_version: 5
generated_files: {
name_suffixes: Texts
head_lines: number
markers: Texts
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "editor".
 */
export interface Editor {
schema_version: 5
editor: {
script_attribute: {
element: Text
start_tag: Text
attribute: Text
name: Text
}
emmet_languages: Texts
dependency_markers: Texts
declaration_suffixes: Texts
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "push-rejections".
 */
export interface PushRejections {
schema_version: 5
push_rejections: {
secret_words: Texts
generic_words: Texts
negation_words: Texts
rule_anchors: Texts
rule_fillers: Texts
/**
 * @minItems 1
 */
classes: {
class: ("commit_message_template" | "branch_name" | "author_email" | "signed_commits" | "protected_branch" | "file_rule")
words: Texts
}[]
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "guard".
 */
export interface Guard {
schema_version: 5
guard: {
branch_roles: {
production: Texts
staging: Texts
development: Texts
}
tag_reading_flags: Texts
executing_forms?: {
program: string
flags?: Texts
words?: Texts[]
value_flags?: Texts
env?: Texts
}[]
/**
 * @minItems 1
 */
programs: {
judge: ("kubernetes" | "helm" | "terraform" | "gcloud" | "aws" | "readonly_flag" | "login_only" | "verbs")
[k: string]: unknown
}[]
tiers: {
prod: Texts
staging: Texts
dev: Texts
}
inert: Texts
mutating_verbs: Texts
data_argument_programs: Texts
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "lock-files".
 */
export interface LockFiles {
schema_version: 5
upstream: {
[k: string]: unknown
}
/**
 * @minItems 1
 */
lock_files: string[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "logs".
 */
export interface Logs {
schema_version: 5
logs: {
position_noise_patterns: Texts
frames: Texts
foreign_paths: Texts
error_markers: Texts
continuation_markers: Texts
trailing_line_markers: Texts
important_words: Texts
gutter_prefixes: Texts
position_patterns: Texts
error_pattern: Text
warning_pattern: Text
benign_pattern: Text
continuation_pattern: Text
diagnostic_prefix_pattern: Text
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "migrations".
 */
export interface Migrations {
schema_version: 5
migrations: {
directories: Texts
/**
 * @minItems 1
 */
hazards: {
hazard: ("drop_table" | "drop_column" | "type_change" | "rename" | "truncate")
needle: Text
also?: Texts
}[]
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "packages".
 */
export interface Packages {
schema_version: 5
box_cache_env: {
[k: string]: Text
}
/**
 * @minItems 1
 */
shared_build_dirs: {
env: Text
dir: Text
}[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "run-files".
 */
export interface RunFiles {
schema_version: 5
/**
 * @minItems 1
 */
run_files: {
format: ("make" | "just" | "taskfile" | "package_scripts")
files: Texts
runners: Texts
}[]
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "shells".
 */
export interface Shells {
schema_version: 5
shells: {
interpreters: Texts
reserved: Texts
script_runners: Texts
evaluators: Texts
shell_openers: {
[k: string]: string[]
}
executing_flags: Texts
git_value_options: Texts
system_directories: Texts
control_tokens: Texts
profile_files: Texts
profile_keys: Texts
login_capture: Texts
script_hosts: Texts
benign_commands: Texts
script_characters: Text
windows_default: Text
/**
 * @minItems 1
 */
wrappers: {
name: Text
value_flags?: Texts
switches?: Texts
operands?: number
subcommands?: Texts
appends_arguments?: boolean
}[]
/**
 * @minItems 1
 */
profiles: {
shells: Texts
file: Text
path_line: Text
macos_file?: Text
directory_env?: Text
}[]
builtins: {
export: Texts
unset: Texts
change_directory: Texts
}
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "terraform".
 */
export interface Terraform {
schema_version: 5
terraform: {
/**
 * @minItems 1
 */
binaries: {
program: Text
minimum: Text
default?: boolean
}[]
language_server: {
program: Text
needs: Text
how: Text
}
linter: {
program: Text
needs: Text
how: Text
}
access_types: Texts
network_types: Texts
safety_attributes: Texts
secret_presence_attributes: Texts
stateful_attributes: Texts
source_suffixes: Texts
root_suffixes: Texts
parsed_suffixes: Texts
local_state_directory: Text
cache_directory: Text
}
}
/**
 * This interface was referenced by `HttpsGithubComJensenOrgRegistryRulesSchemaJson`'s JSON-Schema
 * via the `definition` "tests".
 */
export interface Tests {
schema_version: 5
test_globs: Texts
}
