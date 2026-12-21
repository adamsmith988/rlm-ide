/** MCP request headers live in the secret store under this key, not in settings.json. */
export function mcpHeadersKey(id: string): string {
  return `mcp:${id}:headers`;
}

export interface HeaderCarrier {
  id: string;
  headers: string;
}

/** File copy: every server keeps an empty headers field. Non-empty values are returned for the secret store. */
export function splitMcpHeaders<T extends { mcp: HeaderCarrier[] }>(settings: T): { settings: T; headers: HeaderCarrier[] } {
  return {
    settings: { ...settings, mcp: settings.mcp.map((m) => ({ ...m, headers: "" })) },
    headers: settings.mcp.filter((m) => m.headers.trim()).map((m) => ({ id: m.id, headers: m.headers })),
  };
}

/** UI copy: fill headers from the secret store so the form is not blank. */
export function mergeMcpHeaders<T extends { mcp: HeaderCarrier[] }>(settings: T, stored: (id: string) => string | null): T {
  return {
    ...settings,
    mcp: settings.mcp.map((m) => ({ ...m, headers: stored(m.id) ?? "" })),
  };
}
