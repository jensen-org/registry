import { isRecord } from "../lib.ts";

type Server = { id: string; settings_schema?: object | undefined; interpreter?: { receives: { in: string; path: string[] } } | undefined };

const member = (holder: unknown, key: string) => (isRecord(holder) && Object.hasOwn(holder, key) ? holder[key] : undefined);

const resolved = (node: unknown, root: unknown) => {
  const ref = member(node, "$ref");
  return typeof ref === "string" ? member(member(root, "$defs"), ref.replace("#/$defs/", "")) : node;
};

const schemaHas = (node: unknown, path: string[], root: unknown): boolean => {
  if (!path.length) return true;
  const here = resolved(node, root);
  for (let end = 1; end <= path.length; end += 1) {
    const child = member(member(here, "properties"), path.slice(0, end).join("."));
    if (child && schemaHas(child, path.slice(end), root)) return true;
  }
  return false;
};

export function interpreterKeyProblems(servers: Server[]) {
  const problems: string[] = [];
  for (const server of servers) {
    const receives = server.interpreter?.receives;
    if (receives?.in === "settings" && server.settings_schema && !schemaHas(server.settings_schema, receives.path, server.settings_schema)) {
      problems.push(`tools/servers.yaml: ${server.id} sends the interpreter to ${receives.path.join(".")}, which its settings_schema does not define`);
    }
  }
  return problems;
}

export function unverifiedInterpreterKeys(servers: Server[]) {
  return servers
    .filter((server) => server.interpreter && !(server.interpreter.receives.in === "settings" && server.settings_schema))
    .map((server) => `${server.id}: ${server.interpreter!.receives.in} ${server.interpreter!.receives.path.join(".")} has no upstream schema to check it against`);
}
