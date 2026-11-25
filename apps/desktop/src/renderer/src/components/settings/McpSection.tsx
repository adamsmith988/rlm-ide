import { useEffect, useState } from "react";
import type { McpCatalogEntry, McpStateView, Settings } from "@rlm/contracts";
import { api, call, errText } from "../../api";
import { useApp } from "../../store";
import { Row, Section, Text, Toggle } from "./fields";

function useMcp(): McpStateView | null {
  const [s, set] = useState<McpStateView | null>(null);
  useEffect(() => {
    void call<McpStateView>("mcp:state", {}).then(set, () => undefined);
    return api.onMcpState(set);
  }, []);
  return s;
}

function Pill({ children, tone }: { children: React.ReactNode; tone?: "ok" | "warn" | "err" }) {
  const color = tone === "ok" ? "var(--ok)" : tone === "warn" ? "var(--warn)" : tone === "err" ? "var(--err)" : "var(--text-dim)";
  return (
    <span className="mono inline-flex shrink-0 items-center rounded-full border px-2 py-[1px] text-[10.5px]" style={{ borderColor: color, color }}>
      {children}
    </span>
  );
}

const PHASE: Record<McpStateView["servers"][number]["phase"], [string, "ok" | "warn" | "err" | undefined]> = {
  idle: ["idle", undefined],
  installing: ["installing", "warn"],
  connecting: ["connecting", "warn"],
  connected: ["connected", "ok"],
  error: ["error", "err"],
};

const PLUGIN: Record<McpStateView["pluginPhase"], [string, "ok" | "warn" | "err" | undefined]> = {
  not_loaded: ["not loaded", undefined],
  loading: ["loading", "warn"],
  ready: ["ready", "ok"],
  error: ["error", "err"],
};

export function McpSection({ s }: { s: Settings }) {
  const toast = useApp((x) => x.toast);
  const update = useApp((x) => x.updateSettings);
  const v = useMcp();
  const [pending, setPending] = useState("");
  const [tab, setTab] = useState<"stdio" | "http">("stdio");
  const [catalog, setCatalog] = useState<McpCatalogEntry[]>([]);
  const [q, setQ] = useState("");
  const [form, setForm] = useState({
    id: "",
    name: "",
    command: "npx",
    args: "-y @modelcontextprotocol/server-memory",
    cwd: "",
    url: "http://127.0.0.1:3000/mcp",
    autoConnect: false,
  });
  const [logId, setLogId] = useState<string | null>(null);

  useEffect(() => {
    void call<McpCatalogEntry[]>("mcp:catalog", { query: q }).then(setCatalog, () => undefined);
  }, [q, v?.pluginPhase]);

  if (!v) return <div className="text-dim">Loading MCP…</div>;

  const act = async (label: string, fn: () => Promise<unknown>, done?: string) => {
    setPending(label);
    try {
      await fn();
      if (done) toast(done);
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setPending("");
    }
  };
  const busy = !!pending || !!v.busy;
  const [pluginLabel, pluginTone] = PLUGIN[v.pluginPhase];

  return (
    <>
      <Section title="MCP plugin" hint="Model Context Protocol servers expose extra tools to the agent. The MCP plugin is independently versioned and can be updated without rebuilding the IDE.">
        <div className="card px-4 py-3" data-testid="mcp-plugin-card">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                MCP <Pill tone={pluginTone}>{pluginLabel}</Pill>
                {v.pluginVersion && <span className="mono text-[11px] font-normal text-faint">v{v.pluginVersion}</span>}
                {v.apiVersion != null && <span className="mono text-[11px] font-normal text-faint">api {v.apiVersion}</span>}
              </div>
              <div className="mt-[2px] text-[11.5px] text-dim">{v.busy || v.error || v.packageSpec || "bundled / workspace"}</div>
            </div>
            <button className="btn btn-sm" disabled={busy} data-testid="mcp-load" onClick={() => void act("load", () => call("mcp:state", {}))}>
              Refresh
            </button>
            <button className="btn btn-sm" disabled={busy} data-testid="mcp-install-plugin" onClick={() => void act("install", () => call("plugins:mcp:installPlugin", { packageSpec: "" }), "Plugin installed")}>
              Install / copy
            </button>
            <button className="btn btn-sm" disabled={busy} onClick={() => void act("update", () => call("plugins:mcp:updatePlugin", {}), "Plugin updated")}>
              Update
            </button>
          </div>
        </div>
        <Row label="Enable MCP" hint="When off, no MCP servers are loaded.">
          <Toggle value={s.plugins.mcp.enabled} onChange={(enabled) => void update({ plugins: { mcp: { ...s.plugins.mcp, enabled } } })} />
        </Row>
        <Row label="Package spec" hint="npm package or leave empty for the workspace/bundled plugin.">
          <Text
            value={s.plugins.mcp.packageSpec}
            placeholder="@rlm/mcp@latest"
            onChange={(packageSpec) => void update({ plugins: { mcp: { ...s.plugins.mcp, packageSpec } } })}
          />
        </Row>
        <Row label="Catalog URL" hint="Optional remote JSON catalog merged over the built-in list.">
          <Text value={s.mcp.catalogUrl} placeholder="https://…" onChange={(catalogUrl) => void update({ mcp: { ...s.mcp, catalogUrl } })} />
        </Row>
      </Section>

      <Section title="Connected servers" hint="Each connected server contributes tools as mcp.&lt;server&gt;.&lt;tool&gt; in the agent REPL. Side effects still go through Tools & safety approvals.">
        {v.servers.length === 0 && <div className="text-[12.5px] text-dim">No servers configured yet.</div>}
        <div className="flex flex-col gap-2">
          {v.servers.map((srv) => {
            const [label, tone] = PHASE[srv.phase];
            return (
              <div key={srv.id} className="card px-4 py-3" data-testid={`mcp-server-${srv.id}`}>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-semibold">
                      {srv.name} <Pill tone={tone}>{label}</Pill>
                      <span className="mono text-[11px] font-normal text-faint">{srv.transport}</span>
                      {srv.toolCount > 0 && <span className="mono text-[11px] font-normal text-faint">{srv.toolCount} tools</span>}
                    </div>
                    <div className="mt-[2px] truncate text-[11.5px] text-dim">
                      {srv.transport === "stdio" ? `${srv.command} ${srv.args.join(" ")}` : srv.url}
                      {srv.lastError ? ` · ${srv.lastError}` : ""}
                    </div>
                  </div>
                  {srv.phase !== "connected" && srv.phase !== "connecting" && (
                    <button className="btn btn-primary btn-sm" disabled={busy || !srv.enabled} onClick={() => void act("connect", () => call("mcp:connect", { id: srv.id }))}>
                      Connect
                    </button>
                  )}
                  {srv.phase === "connected" && (
                    <>
                      <button className="btn btn-sm" disabled={busy} onClick={() => void act("restart", () => call("mcp:restart", { id: srv.id }))}>
                        Restart
                      </button>
                      <button className="btn btn-sm" disabled={busy} onClick={() => void act("disconnect", () => call("mcp:disconnect", { id: srv.id }))}>
                        Disconnect
                      </button>
                    </>
                  )}
                  <button className="btn btn-sm" onClick={() => setLogId(logId === srv.id ? null : srv.id)}>
                    Log
                  </button>
                  <button className="btn btn-sm" disabled={busy} onClick={() => void act("remove", () => call("mcp:remove", { id: srv.id }), "Server removed")}>
                    Remove
                  </button>
                </div>
                {logId === srv.id && <pre className="mono mt-2 max-h-40 overflow-auto rounded border border-line bg-bg p-2 text-[11px] text-dim">{srv.logTail || "(empty)"}</pre>}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Add server" hint="Stdio runs a local MCP process. Remote uses Streamable HTTP, falling back to legacy SSE.">
        <div className="mb-3 flex gap-2">
          <button className={`tile ${tab === "stdio" ? "on" : ""}`} onClick={() => setTab("stdio")}>
            Stdio
          </button>
          <button className={`tile ${tab === "http" ? "on" : ""}`} onClick={() => setTab("http")}>
            Remote URL
          </button>
        </div>
        <Row label="Id" hint="Lowercase id used in tool names (mcp.&lt;id&gt;.*).">
          <Text value={form.id} placeholder="memory" onChange={(id) => setForm({ ...form, id })} />
        </Row>
        <Row label="Name">
          <Text value={form.name} placeholder="Memory server" onChange={(name) => setForm({ ...form, name })} />
        </Row>
        {tab === "stdio" ? (
          <>
            <Row label="Command">
              <Text value={form.command} onChange={(command) => setForm({ ...form, command })} />
            </Row>
            <Row label="Args" hint="Space-separated.">
              <Text value={form.args} onChange={(args) => setForm({ ...form, args })} />
            </Row>
            <Row label="Working directory">
              <Text value={form.cwd} placeholder="optional" onChange={(cwd) => setForm({ ...form, cwd })} />
            </Row>
          </>
        ) : (
          <Row label="URL">
            <Text value={form.url} onChange={(url) => setForm({ ...form, url })} />
          </Row>
        )}
        <Row label="Auto-connect">
          <Toggle value={form.autoConnect} onChange={(autoConnect) => setForm({ ...form, autoConnect })} />
        </Row>
        <button
          className="btn btn-primary btn-sm"
          disabled={busy || !form.id.trim() || !form.name.trim()}
          data-testid="mcp-add-server"
          onClick={() =>
            void act(
              "add",
              () =>
                call("mcp:add", {
                  config: {
                    id: form.id.trim().toLowerCase(),
                    name: form.name.trim(),
                    enabled: true,
                    transport: tab === "stdio" ? "stdio" : "http",
                    command: tab === "stdio" ? form.command : "",
                    args: tab === "stdio" ? form.args.split(/\s+/).filter(Boolean) : [],
                    cwd: form.cwd,
                    envKeys: [],
                    url: tab === "http" ? form.url : "",
                    headersKeys: [],
                    autoConnect: form.autoConnect,
                    toolPrefix: "",
                    approval: "default",
                  },
                  env: {},
                  headers: {},
                }),
              "Server added",
            )
          }
        >
          Add server
        </button>
      </Section>

      <Section title="Catalog" hint="Curated MCP servers you can install into the app data folder.">
        <div className="mb-3 flex gap-2">
          <Text value={q} placeholder="Search…" onChange={setQ} />
          <button className="btn btn-sm" disabled={busy} onClick={() => void act("refresh-cat", () => call("mcp:refreshCatalog", {}), "Catalog refreshed")}>
            Refresh
          </button>
        </div>
        <div className="flex flex-col gap-2">
          {catalog.map((e) => (
            <div key={e.id} className="card flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold">{e.title}</div>
                <div className="text-[11.5px] text-dim">{e.description}</div>
                <div className="mono mt-1 text-[10.5px] text-faint">{e.tags.join(" · ") || e.transport}</div>
              </div>
              <button className="btn btn-primary btn-sm" disabled={busy} data-testid={`mcp-install-${e.id}`} onClick={() => void act("inst", () => call("mcp:install", { entryId: e.id }), `${e.title} installed`)}>
                Install
              </button>
            </div>
          ))}
          {catalog.length === 0 && <div className="text-[12.5px] text-dim">No catalog entries match.</div>}
        </div>
      </Section>
    </>
  );
}
