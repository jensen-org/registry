//! The coverage report and the bundle documents the registry publishes.

export type CoveredType = { id: string; grammar?: string; related?: string[]; servers?: string[] };

export interface CoveredGrammar {
  id: string;
  queries?: { name: string; generated?: boolean }[];
}

export interface CoveredTool {
  id?: string;
  filetypes?: string[];
}

export interface CoverageInputs {
  filetypes: CoveredType[];
  grammars: CoveredGrammar[];
  formatters: CoveredTool[];
  linters: CoveredTool[];
}

export interface Coverage {
  filetypes: number;
  grammars: number;
  queries: Record<string, number>;
  queryIds: Record<string, string[]>;
  generated: Record<string, number>;
  withGrammar: number;
  withServer: number;
  withFormatter: number;
  withLinter: number;
  withoutGrammar: string[];
  withoutServer: string[];
  grammarsWithoutImports: string[];
}

export type Resource = "agents" | "clients" | "grammars" | "integrations" | "mcp" | "plugins" | "runtimes" | "skills" | "toolchains" | "tools";

export interface Bundle<Name extends Resource, Data> {
  schema_version: number;
  resource: Name;
  data: Data;
}
