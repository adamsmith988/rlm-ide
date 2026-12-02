import { useEffect, useMemo, useState } from "react";
import { call, errText } from "../api";
import { useApp } from "../store";
import { IClose, ICopy, IFolder, IPlug, IRefresh, ISearch, ITrash } from "../ui/icons";
import { RunInspector } from "./terminal/RunInspector";
import { TerminalPanel } from "./terminal/TerminalPanel";

export function BottomPanel() {
  const { bottomTab, set, diagnostics } = useApp();
  const tabsDef: Array<[typeof bottomTab, string]> = [
    ["terminal", "TERMINAL"],
    ["output", "AGENT"],
    ["mcp", "MCP"],
    ["problems", `PROBLEMS${diagnostics.length ? ` (${diagnostics.length})` : ""}`],
  ];

  return (
    <div className="panel-bottom flex h-full flex-col bg-bg">
      <div className="panel-bottom__tabs flex h-[var(--ctl-28)] shrink-0 items-center gap-0.5 border-b border-line px-2">
        {tabsDef.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`panel-bottom__tab${bottomTab === id ? " panel-bottom__tab--on" : ""}`}
            onClick={() => set({ bottomTab: id })}
          >
            {label}
          </button>
        ))}
        <div className="flex-1" />
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            className="iconbtn"
            style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
            title="Close panel"
            aria-label="Close panel"
            onClick={() => set({ bottom: false })}
          >
            <IClose size={12} />
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <TerminalPanel active={bottomTab === "terminal"} />
        {bottomTab === "output" && <RunInspector />}
        {bottomTab === "mcp" && <McpPanel />}
        {bottomTab === "problems" && <Problems />}
      </div>
    </div>
  );
}

type McpStatusRow = { id: string; name: string; error: string | null; tools: Array<{ name: string }> };
type McpActivityRow = {
  id: string;
  at: number;
  server: string;
  tool: string;
  ok: boolean;
  durationMs: number;
  textPreview: string;
  savedPath: string | null;
  image: string | null;
  error: string | null;
  argsPreview?: string | null;
};

function shortPath(p: string | null): string {
  if (!p) return "(open a folder)";
  const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length <= 2) return parts.join("/") || p;
  return parts.slice(-2).join("/");
}

function McpPanel() {
  const workspace = useApp((s) => s.workspace);
  const [servers, setServers] = useState<McpStatusRow[]>([]);
  const [activity, setActivity] = useState<McpActivityRow[]>([]);
  const [outputDir, setOutputDir] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      void call<McpStatusRow[]>("mcp:status", {})
        .then((list) => {
          if (!cancelled) setServers(list ?? []);
        })
        .catch(() => {
          if (!cancelled) setServers([]);
        });
      void call<McpActivityRow[]>("mcp:activity", {})
        .then((list) => {
          if (!cancelled) setActivity(list ?? []);
        })
        .catch(() => {
          if (!cancelled) setActivity([]);
        });
      void call<string | null>("mcp:outputDir", {})
        .then((dir) => {
          if (!cancelled) setOutputDir(dir);
        })
        .catch(() => {
          if (!cancelled) setOutputDir(null);
        });
    };
    tick();
    const t = window.setInterval(tick, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [workspace?.root]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return activity;
    return activity.filter((a) => `${a.server} ${a.tool} ${a.textPreview} ${a.argsPreview ?? ""}`.toLowerCase().includes(q));
  }, [activity, filter]);

  const revealOut = () => {
    if (!outputDir) {
      useApp.getState().toast("Open a workspace to use MCP output folder", "error");
      return;
    }
    void call("shell:reveal", { path: outputDir }).catch(async () => {
      const parent = outputDir.replace(/[\\/]mcp-output$/, "");
      await call("shell:reveal", { path: parent }).catch((e) => useApp.getState().toast(errText(e), "error"));
    });
  };

  const clearActivity = () => {
    void call("mcp:clearActivity", {})
      .then(() => {
        setActivity([]);
        setOpenId(null);
      })
      .catch((e) => useApp.getState().toast(errText(e), "error"));
  };

  return (
    <div className="absolute inset-0 flex flex-col overflow-hidden" data-testid="mcp-panel">
      <div className="panel-toolbar flex h-[var(--ctl-24)] shrink-0 items-center gap-1 border-b border-line px-2">
        {filterOpen ? (
          <input
            className="term-find__input flex-1"
            placeholder="Filter server / tool"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setFilterOpen(false)}
            autoFocus
          />
        ) : (
          <span className="min-w-0 flex-1 truncate text-[11px] text-dim" title={outputDir ?? undefined}>
            Outputs · <span className="mono text-text">{shortPath(outputDir)}</span>
          </span>
        )}
        <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Filter" onClick={() => setFilterOpen((v) => !v)}>
          <ISearch size={12} />
        </button>
        <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Clear activity" onClick={clearActivity}>
          <ITrash size={12} />
        </button>
        <button
          type="button"
          className="iconbtn"
          style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
          title="Refresh"
          onClick={() => void call("mcp:refresh", {}).then((list) => setServers((list as McpStatusRow[]) ?? []))}
        >
          <IRefresh size={12} />
        </button>
        <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Reveal outputs folder" onClick={revealOut}>
          <IFolder size={12} />
        </button>
      </div>

      <div className="shrink-0 border-b border-line px-3 py-2">
        <div className="panel-section-label">Servers</div>
        {servers.length === 0 ? (
          <div className="panel-empty">
            <IPlug size={16} className="panel-empty__icon" />
            <div className="panel-empty__body">
              <div className="panel-empty__title">No MCP servers connected</div>
              <button type="button" className="panel-empty__link" onClick={() => useApp.getState().set({ activity: "settings", sidebar: true })}>
                Open Settings → Skills &amp; MCP
              </button>
            </div>
          </div>
        ) : (
          servers.map((s) => (
            <div key={s.id} className="flex items-center gap-2 py-0.5 text-[12px]">
              <span className="font-semibold">{s.name}</span>
              <span className="mono text-[11px] text-dim">{s.error ? `error: ${s.error}` : `${s.tools.length} tools`}</span>
            </div>
          ))
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2">
        <div className="panel-section-label shrink-0">Recent calls</div>
        <div className="mcp-calls min-h-[120px] flex-1 overflow-auto">
          {filtered.length === 0 ? (
            <div className="panel-empty panel-empty--pad">
              <div className="panel-empty__body">
                <div className="panel-empty__title">Waiting for agent MCP calls</div>
                <div className="panel-empty__hint">Request args and saved outputs show up here when the agent uses a tool.</div>
              </div>
            </div>
          ) : (
            filtered.map((a) => {
              const open = openId === a.id;
              return (
                <div key={a.id} className={`mcp-row${open ? " mcp-row--open" : ""}`}>
                  <button type="button" className="mcp-row__head" onClick={() => setOpenId(open ? null : a.id)}>
                    <span className={a.ok ? "text-ok" : "text-err"}>●</span>
                    <span className="font-semibold">{a.server}</span>
                    <span className="mono truncate text-dim">{a.tool}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-faint">
                      {a.ok ? "ok" : "err"} · {a.durationMs}ms · {new Date(a.at).toLocaleTimeString()}
                    </span>
                  </button>
                  {open && (
                    <div className="mcp-row__body">
                      <div className="mcp-row__cols">
                        <div className="mcp-call__col">
                          <div className="mcp-call__head">Request</div>
                          <pre className="selectable mono max-h-28 overflow-auto text-[11px] text-dim">{a.argsPreview || "{}"}</pre>
                        </div>
                        <div className="mcp-call__col">
                          <div className="mcp-call__head">Effect</div>
                          {a.error && <div className="mb-1 text-[11px] text-err">{a.error}</div>}
                          {a.image && <img src={a.image} alt="" className="md-img mb-1 max-h-36 rounded border border-line" />}
                          {a.savedPath && (
                            <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="mono truncate text-dim" title={a.savedPath}>
                                {shortPath(a.savedPath)}
                              </span>
                              <button type="button" className="panel-text-btn" onClick={() => void call("shell:openPath", { path: a.savedPath! })}>
                                Open
                              </button>
                              <button type="button" className="panel-text-btn" onClick={() => void call("shell:reveal", { path: a.savedPath! })}>
                                Reveal
                              </button>
                            </div>
                          )}
                          {a.textPreview && !a.image && (
                            <pre className="selectable mono max-h-28 overflow-auto text-[11px] text-dim">{a.textPreview}</pre>
                          )}
                          {!a.error && !a.image && !a.savedPath && !a.textPreview && (
                            <div className="text-[11px] text-faint">No output payload</div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function Problems() {
  const { diagnostics, openFile } = useApp();
  const [severity, setSeverity] = useState<"all" | "error" | "warning">("all");

  const list = useMemo(() => {
    if (severity === "all") return diagnostics;
    return diagnostics.filter((d) => d.severity === severity);
  }, [diagnostics, severity]);

  const copyAll = () => {
    const text = list.map((d) => `${d.severity.toUpperCase()} ${d.path}:${d.line} ${d.message}`).join("\n");
    void navigator.clipboard.writeText(text);
    useApp.getState().toast("Copied");
  };

  return (
    <div className="absolute inset-0 flex flex-col" data-testid="problems-panel">
      <div className="panel-toolbar flex h-[var(--ctl-24)] shrink-0 items-center gap-0.5 border-b border-line px-2">
        {(["all", "error", "warning"] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={`panel-seg${severity === s ? " panel-seg--on" : ""}`}
            onClick={() => setSeverity(s)}
          >
            {s === "all" ? "All" : s === "error" ? "Errors" : "Warnings"}
          </button>
        ))}
        <button
          type="button"
          className="iconbtn ml-auto"
          style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
          title="Copy all"
          onClick={copyAll}
          disabled={!list.length}
        >
          <ICopy size={12} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 text-[12px]">
        {!list.length ? (
          <div className="panel-empty panel-empty--pad">
            <div className="panel-empty__body">
              <div className="panel-empty__title">No problems in open files</div>
              <div className="panel-empty__hint">Open a file with diagnostics to see errors and warnings here.</div>
            </div>
          </div>
        ) : (
          list.map((d, i) => (
            <button
              key={`${d.path}:${d.line}:${i}`}
              type="button"
              className="flex w-full gap-2 rounded px-2 py-[3px] text-left hover:bg-surface-2"
              onClick={() => void openFile(d.path, { line: d.line })}
            >
              <span style={{ color: d.severity === "error" ? "var(--err)" : "var(--warn)" }}>{d.severity === "error" ? "●" : "▲"}</span>
              <span className="truncate">{d.message}</span>
              <span className="mono ml-auto shrink-0 text-faint">
                {d.path}:{d.line}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
