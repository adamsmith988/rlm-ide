# MCP dogfood checklist

1. `pnpm install && pnpm --filter @rlm/mcp test && pnpm typecheck`
2. `pnpm dev` → Settings → MCP
3. Confirm plugin phase is **ready** (workspace load)
4. Catalog → Install **Echo (test fixture)** → Connect → see 1 tool
5. Open a chat; ask the agent to call `mcp.echo_fixture.echo(message="hi")` or inspect tool surface for `mcp.`
6. Add a stdio server manually (`npx -y @modelcontextprotocol/server-memory`) and Connect
7. Add a remote URL (if you have a local Streamable HTTP MCP) and Connect
8. Disconnect / Restart / Remove; confirm secrets for that server are cleared
9. Toggle Enable MCP off/on and Refresh
10. Package spec Install/Update copies workspace plugin into userData
