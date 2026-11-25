/** MCP plugin / server state pushed to the renderer. Re-exported shapes mirror @rlm/plugin-api. */

export type McpTransport = "stdio" | "http" | "sse";
export type McpServerApproval = "default" | "always" | "never";
export type McpServerPhase = "idle" | "installing" | "connecting" | "connected" | "error";
export type McpPluginPhase = "not_loaded" | "loading" | "ready" | "error";

export interface McpServerView {
  id: string;
  name: string;
  enabled: boolean;
  transport: McpTransport;
  phase: McpServerPhase;
  toolCount: number;
  lastError: string | null;
  logTail: string;
  command: string;
  args: string[];
  cwd: string;
  url: string;
  envKeys: string[];
  headersKeys: string[];
  autoConnect: boolean;
  approval: McpServerApproval;
}

export interface McpStateView {
  pluginPhase: McpPluginPhase;
  pluginVersion: string | null;
  apiVersion: number | null;
  packageSpec: string;
  busy: string | null;
  error: string | null;
  servers: McpServerView[];
}

export interface McpCatalogEntry {
  id: string;
  title: string;
  description: string;
  transport: McpTransport;
  install: {
    kind: "npm" | "npx" | "binary";
    package: string;
    command: string;
    args: string[];
    envHints: string[];
  };
  homepage: string;
  tags: string[];
}

export interface McpToolContribution {
  id: string;
  serverId: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  sideEffects: boolean;
  timeoutSec: number;
  approval: McpServerApproval;
}

/** @deprecated alias */
export type McpToolContributionView = McpToolContribution;
