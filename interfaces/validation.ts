//! What a validator or tracker is handed, and the map from each registry schema to its generated type.

import type { AgentEntry } from "../types/agents.ts";
import type { ArchitectureFile } from "../types/architecture.ts";
import type { Client } from "../types/clients.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaCodeLoadingJson as CodeLoadingFile } from "../types/code_loading.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaDebuggersJson as DebuggersFile } from "../types/debuggers.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaEntrypointsJson as EntrypointsFile } from "../types/entrypoints.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaExceptionsJson as ExceptionsFile } from "../types/exceptions.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaFiletypesJson as FiletypesFile } from "../types/filetypes.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaFormattersJson as FormattersFile } from "../types/formatters.ts";
import type { BuiltFile, InstallableFile, PinsFile, UnbuildableFile } from "../types/grammars.ts";
import type { IndexIntegration, IntegrationEntry } from "../types/integrations.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaLintersJson as LintersFile } from "../types/linters.ts";
import type { IndexMcp, McpEntry } from "../types/mcp.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaPackagesJson as PackagesFile } from "../types/packages.ts";
import type { HttpsGithubComJensenOrgRegistrySandboxSchemaPoliciesJson as PoliciesFile } from "../types/policies.ts";
import type { RuntimeEntry } from "../types/runtimes.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaSchemasJson as SchemasFile } from "../types/schemas.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaServersJson as ServersFile } from "../types/servers.ts";
import type { IndexSkill, SkillEntry } from "../types/skills.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaTestrunnersJson as TestrunnersFile } from "../types/testrunners.ts";
import type { HttpsGithubComJensenOrgRegistryToolsSchemaToolchainsJson as ToolchainsFile } from "../types/toolchains.ts";

export type Parse<Value> = (value: unknown, label: string) => Value;
export type Check = (value: unknown, label: string) => string[];
export type Validator = (folder: string, name: string) => Check;

export interface Tracking {
  check: Validator;
  problems: string[];
}

export interface Validation extends Tracking {
  index: Record<string, unknown>;
  same: (label: string, left: unknown, right: unknown) => void;
}

export interface Thrown {
  message?: string;
  code?: string;
  status?: number;
  stderr?: unknown;
  cause?: unknown;
}

export interface Retry {
  attempts?: number;
  minTimeout?: number;
}

export type Shared = Record<string, Record<string, unknown>>;

export interface Registered {
  "clients/schema.json": Client;
  "agents/schema.json#agentEntry": AgentEntry;
  "agents/schema.json#indexAgent": AgentEntry;
  "skills/schema.json#skillEntry": SkillEntry;
  "skills/schema.json#indexSkill": IndexSkill;
  "mcp/schema.json#mcpEntry": McpEntry;
  "mcp/schema.json#indexMcp": IndexMcp;
  "runtimes/schema.json#runtimeEntry": RuntimeEntry;
  "runtimes/schema.json#indexRuntime": RuntimeEntry;
  "integrations/schema.json#integrationEntry": IntegrationEntry;
  "integrations/schema.json#indexIntegration": IndexIntegration;
  "sandbox/schema/policies.json": PoliciesFile;
  "architecture/schema.json#architectureFile": ArchitectureFile;
  "tools/schema/packages.json": PackagesFile;
  "tools/schema/exceptions.json": ExceptionsFile;
  "tools/schema/servers.json": ServersFile;
  "tools/schema/formatters.json": FormattersFile;
  "tools/schema/linters.json": LintersFile;
  "tools/schema/debuggers.json": DebuggersFile;
  "tools/schema/filetypes.json": FiletypesFile;
  "tools/schema/testrunners.json": TestrunnersFile;
  "tools/schema/entrypoints.json": EntrypointsFile;
  "tools/schema/toolchains.json": ToolchainsFile;
  "tools/schema/schemas.json": SchemasFile;
  "tools/schema/code_loading.json": CodeLoadingFile;
  "grammars/schema.json#installableFile": InstallableFile;
  "grammars/schema.json#pinsFile": PinsFile;
  "grammars/schema.json#builtFile": BuiltFile;
  "grammars/schema.json#unbuildableFile": UnbuildableFile;
}
