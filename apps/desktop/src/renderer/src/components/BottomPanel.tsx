import { useMemo, useState } from "react";
import { useApp } from "../store";
import { IClose, ICopy } from "../ui/icons";
import { RunInspector } from "./terminal/RunInspector";
import { TerminalPanel } from "./terminal/TerminalPanel";

export function BottomPanel() {
  const { bottomTab, set, diagnostics } = useApp();
  const tabsDef: Array<[typeof bottomTab, string]> = [
    ["terminal", "TERMINAL"],
    ["output", "AGENT"],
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
        {bottomTab === "problems" && <Problems />}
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
