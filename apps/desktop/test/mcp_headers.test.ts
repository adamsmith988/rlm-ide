import { describe, expect, it } from "vitest";
import { mcpHeadersKey, mergeMcpHeaders, splitMcpHeaders } from "../src/main/mcp_headers";

describe("MCP header migration", () => {
  it("moves headers out of the settings object and restores them for the form", () => {
    const disk = {
      mcp: [
        { id: "docs", name: "Docs", headers: "Authorization=Bearer secret-token" },
        { id: "plain", name: "Plain", headers: "" },
      ],
    };
    const split = splitMcpHeaders(disk);
    expect(split.settings.mcp.map((m) => m.headers)).toEqual(["", ""]);
    expect(JSON.stringify(split.settings)).not.toContain("secret-token");
    expect(split.headers).toEqual([{ id: "docs", headers: "Authorization=Bearer secret-token" }]);

    const store = new Map<string, string>();
    for (const row of split.headers) store.set(mcpHeadersKey(row.id), row.headers);
    const ui = mergeMcpHeaders(split.settings, (id) => store.get(mcpHeadersKey(id)) ?? null);
    expect(ui.mcp[0]?.headers).toBe("Authorization=Bearer secret-token");
    expect(ui.mcp[1]?.headers).toBe("");
    expect(split.settings.mcp[0]?.headers).toBe("");
  });
});
