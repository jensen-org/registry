const schemaHas = (node, path) => {
  if (!path.length) return true;
  for (let end = 1; end <= path.length; end += 1) {
    const child = node?.properties?.[path.slice(0, end).join(".")];
    if (child && schemaHas(child, path.slice(end))) return true;
  }
  return false;
};

export function interpreterKeyProblems(servers) {
  const problems = [];
  for (const server of servers) {
    const receives = server.interpreter?.receives;
    if (receives?.in === "settings" && server.settings_schema && !schemaHas(server.settings_schema, receives.path)) {
      problems.push(`tools/servers.yaml: ${server.id} sends the interpreter to ${receives.path.join(".")}, which its settings_schema does not define`);
    }
  }
  return problems;
}

export function unverifiedInterpreterKeys(servers) {
  return servers
    .filter((server) => server.interpreter && !(server.interpreter.receives.in === "settings" && server.settings_schema))
    .map((server) => `${server.id}: ${server.interpreter.receives.in} ${server.interpreter.receives.path.join(".")} has no upstream schema to check it against`);
}
