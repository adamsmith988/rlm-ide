import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { resolvedTheme } from "@rlm/contracts";
import { api, call, errText } from "../api";
import { codeFontCss, systemPrefersDark } from "../appearance";
import { useApp } from "../store";
import { IClose, ICopy, IPlus } from "../ui/icons";

export function BottomPanel() {
  const { bottomTab, set, diagnostics } = useApp();
  const [terms, setTerms] = useState<number[]>([1]);
  const [activeTerm, setActiveTerm] = useState(1);
  const agentLog = useApp((s) => s.agentLog);
  const profileLabel = useApp((s) => {
    const id = s.settings?.terminal?.profileId;
    if (!id) return "Terminal";
    return id === "powershell" ? "PowerShell" : id === "cmd" ? "Command Prompt" : id;
  });
  const tabsDef: Array<[typeof bottomTab, string]> = [
    ["terminal", "TERMINAL"],
    ["output", "AGENT"],
    ["problems", `PROBLEMS${diagnostics.length ? ` (${diagnostics.length})` : ""}`],
  ];

  const killActive = () => {
    if (terms.length <= 1) return;
    const next = terms.filter((x) => x !== activeTerm);
    setTerms(next);
    setActiveTerm(next[0]!);
  };

  return (
    <div className="panel-bottom flex h-full flex-col bg-bg">
      <div className="panel-bottom__tabs flex h-[var(--ctl-32)] shrink-0 items-center gap-0.5 border-b border-line px-2">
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
        {bottomTab === "terminal" && (
          <div className="ml-2 flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
            {terms.map((t, i) => (
              <div key={t} className={`panel-bottom__shell${t === activeTerm ? " panel-bottom__shell--on" : ""}`}>
                <button type="button" className="panel-bottom__shell-label" onClick={() => setActiveTerm(t)}>
                  <span className="truncate">{i === 0 ? profileLabel : `${profileLabel} (${i + 1})`}</span>
                </button>
                {terms.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close shell ${i + 1}`}
                    className="panel-bottom__shell-close"
                    onClick={() => {
                      const next = terms.filter((x) => x !== t);
                      setTerms(next);
                      if (activeTerm === t) setActiveTerm(next[0]!);
                    }}
                  >
                    <IClose size={10} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {bottomTab !== "terminal" && <div className="flex-1" />}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {bottomTab === "terminal" && (
            <>
              <button
                type="button"
                className="iconbtn"
                style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
                title="New terminal"
                aria-label="New terminal"
                onClick={() => {
                  const id = Math.max(...terms) + 1;
                  setTerms([...terms, id]);
                  setActiveTerm(id);
                }}
              >
                <IPlus size={12} />
              </button>
              <button
                type="button"
                className="iconbtn"
                style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
                title="Kill terminal"
                aria-label="Kill terminal"
                disabled={terms.length <= 1}
                onClick={killActive}
              >
                <IClose size={12} />
              </button>
            </>
          )}
          {bottomTab === "output" && (
            <button
              type="button"
              className="iconbtn"
              style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
              title="Copy agent output"
              aria-label="Copy agent output"
              onClick={() => {
                void navigator.clipboard.writeText(agentLog);
                useApp.getState().toast("Copied");
              }}
            >
              <ICopy size={12} />
            </button>
          )}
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
        {terms.map((t) => (
          <div
            key={t}
            className="absolute inset-0"
            style={{ visibility: bottomTab === "terminal" && t === activeTerm ? "visible" : "hidden" }}
          >
            <XTerm visible={bottomTab === "terminal" && t === activeTerm} />
          </div>
        ))}
        {bottomTab === "output" && (
          <div className="absolute inset-0 flex flex-col" data-testid="agent-output">
            <pre className="selectable min-h-0 flex-1 overflow-auto px-3 py-2 font-code text-[11.5px] leading-[1.45] text-dim">
              {agentLog || "The agent's code output shows up here while it runs."}
            </pre>
          </div>
        )}
        {bottomTab === "problems" && <Problems />}
      </div>
    </div>
  );
}

function Problems() {
  const { diagnostics, openFile } = useApp();
  if (!diagnostics.length) return <div className="px-4 py-2 text-[12px] text-faint">No problems in open files.</div>;
  return (
    <div className="absolute inset-0 overflow-auto px-2 text-[12px]">
      {diagnostics.map((d, i) => (
        <button key={i} type="button" className="flex w-full gap-2 rounded px-2 py-[3px] text-left hover:bg-surface-2" onClick={() => void openFile(d.path, { line: d.line })}>
          <span style={{ color: d.severity === "error" ? "var(--err)" : "var(--warn)" }}>{d.severity === "error" ? "●" : "▲"}</span>
          <span className="truncate">{d.message}</span>
          <span className="mono ml-auto shrink-0 text-faint">
            {d.path}:{d.line}
          </span>
        </button>
      ))}
    </div>
  );
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function xtermTheme() {
  return {
    background: cssVar("--bg"),
    foreground: cssVar("--text"),
    cursor: cssVar("--text"),
    cursorAccent: cssVar("--bg"),
    selectionBackground: cssVar("--surface-3"),
    selectionForeground: cssVar("--text"),
    black: cssVar("--bg"),
    red: cssVar("--err"),
    green: cssVar("--ok"),
    yellow: cssVar("--warn"),
    blue: cssVar("--text-dim"),
    magenta: cssVar("--text-dim"),
    cyan: cssVar("--text-dim"),
    white: cssVar("--text"),
    brightBlack: cssVar("--text-faint"),
    brightRed: cssVar("--err"),
    brightGreen: cssVar("--ok"),
    brightYellow: cssVar("--warn"),
    brightBlue: cssVar("--text"),
    brightMagenta: cssVar("--text"),
    brightCyan: cssVar("--text"),
    brightWhite: cssVar("--text"),
  };
}

function XTerm({ visible }: { visible: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const fit = useRef<FitAddon | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const [booted, setBooted] = useState(false);
  const settings = useApp((s) => s.settings);
  const theme = settings ? resolvedTheme(settings, systemPrefersDark()) : "dark";
  const appearance = settings?.appearance;
  const termCfg = settings?.terminal;
  const root = useApp((s) => s.workspace?.root);
  const fontFamily = appearance ? codeFontCss(appearance) : '"JetBrains Mono", ui-monospace, monospace';
  const fontSize = appearance?.terminalFontSize ?? 13;
  const lineHeight = appearance?.terminalLineHeight ?? 1.4;
  const scrollback = termCfg?.scrollback ?? 5000;
  const cursorStyle = termCfg?.cursorStyle ?? "block";
  const profileId = termCfg?.profileId ?? "";

  // Defer PTY until the panel is actually shown — avoids FitAddon thrashing on a 0×0 host (renderer OOM → white window).
  useEffect(() => {
    if (visible) setBooted(true);
  }, [visible]);

  useEffect(() => {
    if (!booted) return;
    const host = el.current;
    if (!host) return;
    const term = new Terminal({
      fontFamily,
      fontSize,
      lineHeight,
      cursorBlink: true,
      cursorStyle: cursorStyle === "bar" ? "bar" : cursorStyle === "underline" ? "underline" : "block",
      allowProposedApi: true,
      scrollback: Math.min(scrollback, 5000),
      theme: xtermTheme(),
    });
    const f = new FitAddon();
    term.loadAddon(f);
    term.open(host);
    fit.current = f;
    termRef.current = term;
    let id: string | null = null;
    let disposed = false;
    let fitTimer: ReturnType<typeof setTimeout> | undefined;
    let lastCols = 0;
    let lastRows = 0;
    const applyFit = () => {
      if (disposed || !host.isConnected) return;
      if (host.clientWidth < 20 || host.clientHeight < 20) return;
      try {
        f.fit();
        const cols = term.cols;
        const rows = term.rows;
        if (cols < 2 || rows < 2) return;
        if (cols === lastCols && rows === lastRows) return;
        lastCols = cols;
        lastRows = rows;
        if (id) void call("pty:resize", { id, cols, rows });
      } catch {
        /* not laid out */
      }
    };
    const scheduleFit = () => {
      clearTimeout(fitTimer);
      fitTimer = setTimeout(applyFit, 80);
    };
    const offData = api.onPtyData((m) => m.id === id && term.write(m.data));
    const offExit = api.onPtyExit((m) => m.id === id && term.write(`\r\n\x1b[2m[process exited with code ${m.code}]\x1b[0m\r\n`));
    scheduleFit();
    const createTimer = setTimeout(() => {
      if (disposed) return;
      call<string>("pty:create", { cols: Math.max(term.cols || 80, 20), rows: Math.max(term.rows || 24, 5), profileId: profileId || undefined }).then(
        (pid) => {
          if (disposed) void call("pty:kill", { id: pid });
          else id = pid;
        },
        (e) => term.write(`\x1b[31m${errText(e)}\x1b[0m\r\n`),
      );
    }, 100);
    const sub = term.onData((d) => id && void call("pty:write", { id, data: d }));
    const shell = host.parentElement ?? host;
    const ro = new ResizeObserver(scheduleFit);
    ro.observe(shell);
    return () => {
      disposed = true;
      clearTimeout(fitTimer);
      clearTimeout(createTimer);
      ro.disconnect();
      sub.dispose();
      offData();
      offExit();
      if (id) void call("pty:kill", { id });
      term.dispose();
      fit.current = null;
      termRef.current = null;
    };
    // Intentionally only remount when the workspace root changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, booted]);

  useEffect(() => {
    const t = termRef.current;
    if (!t) return;
    t.options.theme = xtermTheme();
    t.options.fontFamily = fontFamily;
    t.options.fontSize = fontSize;
    t.options.lineHeight = lineHeight;
    t.options.scrollback = Math.min(scrollback, 5000);
    t.options.cursorStyle = cursorStyle === "bar" ? "bar" : cursorStyle === "underline" ? "underline" : "block";
  }, [theme, fontFamily, fontSize, lineHeight, scrollback, cursorStyle]);

  useEffect(() => {
    if (!visible || !booted) return;
    const t = setTimeout(() => {
      const host = el.current;
      if (!host || host.clientWidth < 20 || host.clientHeight < 20) return;
      try {
        fit.current?.fit();
      } catch {
        /* hidden */
      }
      termRef.current?.focus();
    }, 40);
    return () => clearTimeout(t);
  }, [visible, booted]);

  return <div ref={el} className="panel-bottom__xterm h-full w-full" />;
}
