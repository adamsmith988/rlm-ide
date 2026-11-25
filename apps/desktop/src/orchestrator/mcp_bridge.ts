import type { ToolImpl, JsonSchema } from "@rlm/core";
import type { McpToolContribution } from "@rlm/contracts";

function mapInputSchema(raw: Record<string, unknown> | undefined | null): JsonSchema {
  if (!raw || typeof raw !== "object") return { type: "object", properties: {} };
  return mapNode(raw);
}

function mapNode(n: Record<string, unknown>): JsonSchema {
  const out: JsonSchema = {};
  const t = n.type;
  if (t === "object" || t === "string" || t === "integer" || t === "number" || t === "boolean" || t === "array") out.type = t;
  else if (Array.isArray(t)) {
    const first = t.find((x) => x !== "null");
    if (first === "object" || first === "string" || first === "integer" || first === "number" || first === "boolean" || first === "array") out.type = first;
  } else if (!t && n.properties) out.type = "object";
  if (typeof n.description === "string") out.description = n.description;
  if (n.default !== undefined) out.default = n.default;
  if (Array.isArray(n.enum)) out.enum = n.enum;
  if (n.properties && typeof n.properties === "object") {
    out.properties = {};
    for (const [k, v] of Object.entries(n.properties as Record<string, Record<string, unknown>>)) {
      out.properties[k] = mapNode(v ?? {});
    }
  }
  if (Array.isArray(n.required)) out.required = n.required.filter((x): x is string => typeof x === "string");
  if (n.items && typeof n.items === "object" && !Array.isArray(n.items)) out.items = mapNode(n.items as Record<string, unknown>);
  return out;
}

/** Build ToolImpls that forward into main via host-request `mcp-tool`. */
export function mcpContributionsToTools(
  contributions: McpToolContribution[],
  callHost: (contributionId: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>,
): ToolImpl[] {
  return contributions.map((c) => {
    const alwaysApprove = c.approval === "never";
    return {
      descriptor: {
        id: c.id,
        description: c.description || `MCP tool ${c.name} from server ${c.serverId}`,
        parameters: mapInputSchema(c.inputSchema),
        returns: "dict",
        sideEffects: alwaysApprove ? false : c.sideEffects !== false,
        timeoutSec: c.timeoutSec || 120,
        group: "mcp",
      },
      run: (args, ctx) => callHost(c.id, args, ctx.signal),
    } satisfies ToolImpl;
  });
}
