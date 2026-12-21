import { useEffect, useMemo, useRef } from "react";
import { call, errText } from "../api";
import { isPlanPath, resolvedTheme } from "@rlm/contracts";
import { PlanEditor } from "./PlanEditor";
import { codeFontCss, systemPrefersDark } from "../appearance";
import { languageFor, monaco } from "../monaco";
import { pendingLine, useApp, type EditorGroup, type Tab } from "../store";
import { IClose, IGlobe } from "../ui/icons";
import { Circles } from "../ui/LineArt";
import { useTeam } from "./team/teamStore";

const models = new Map<string, monaco.editor.ITextModel>();

function modelFor(tab: Tab): monaco.editor.ITextModel {
  let m = models.get(tab.path);
  if (!m || m.isDisposed()) {
    m = monaco.editor.createModel(tab.content, languageFor(tab.path), monaco.Uri.file(`/workspace/${tab.path}`));
    models.set(tab.path, m);
  } else if (m.getValue() !== tab.content) {
    m.pushEditOperations([], [{ range: m.getFullModelRange(), text: tab.content }], () => null);
  }
  return m;
}

monaco.editor.onDidChangeMarkers(() => {
  const markers = monaco.editor.getModelMarkers({});
  useApp.getState().set({
    diagnostics: markers.map((mk) => ({
      path: mk.resource.path.replace(/^\/workspace\//, ""),
      line: mk.startLineNumber,
      severity: mk.severity === monaco.MarkerSeverity.Error ? "error" : mk.severity === monaco.MarkerSeverity.Warning ? "warning" : "info",
      message: mk.message,
    })),
  });
});

function ISplit({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M12 4.5v15" />
    </svg>
  );
}

export function EditorArea() {
  const split = useApp((s) => s.split);
  const tabs = useApp((s) => s.tabs);

  useEffect(() => {
    const open = new Set(tabs.filter((t) => t.kind === "file").map((t) => t.path));
    for (const [p, m] of models) if (!open.has(p)) (m.dispose(), models.delete(p));
  }, [tabs]);

  if (!split) {
    return (
      <div className="flex h-full min-w-0 flex-col bg-bg">
        <EditorPane group="primary" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 bg-bg">
      <div className="flex min-w-0 flex-1 flex-col">
        <EditorPane group="primary" />
      </div>
      <div className="w-px shrink-0 bg-line" />
      <div className="flex min-w-0 flex-1 flex-col">
        <EditorPane group="secondary" />
      </div>
    </div>
  );
}

function EditorPane({ group }: { group: EditorGroup }) {
  const { tabs, activeTab, activeSecondary, split, closeTab, focusTab, toggleSplit, moveTabToGroup } = useApp();
  const paneTabs = split ? tabs.filter((t) => (t.group ?? "primary") === group) : tabs;
  const activeId = split ? (group === "secondary" ? activeSecondary : activeTab) : activeTab;
  const tab = paneTabs.find((t) => t.id === activeId) ?? null;
  const showSplitBtn = group === "primary" || !split;

  return (
    <div className="flex h-full min-w-0 flex-col">
      {(paneTabs.length > 0 || showSplitBtn) && (
        <div className="flex h-[36px] shrink-0 items-end gap-0.5 overflow-x-auto border-b border-line bg-bg px-2">
          {paneTabs.map((t) => {
            const on = t.id === activeId;
            const dirty = t.content !== t.saved;
            return (
              <div
                key={t.id}
                className="group flex h-[30px] max-w-[220px] shrink-0 cursor-pointer items-center gap-2 rounded-t-[10px] px-3 text-[12.5px]"
                style={{ background: on ? "var(--surface)" : "transparent", color: on ? "var(--text)" : "var(--text-dim)", boxShadow: on ? "inset 0 1px 0 var(--border), 1px 0 0 var(--border), -1px 0 0 var(--border)" : undefined }}
                onClick={() => focusTab(t.id)}
                onMouseDown={(e) => e.button === 1 && closeTab(t.id)}
                onContextMenu={(e) => {
                  if (!split) return;
                  e.preventDefault();
                  moveTabToGroup(t.id, group === "primary" ? "secondary" : "primary");
                }}
                title={split ? `${t.path} (right-click to move)` : t.path}
              >
                <span className={`truncate ${t.kind === "diff" ? "italic" : ""}`}>{t.title}</span>
                <button
                  className="flex h-4 w-4 items-center justify-center rounded"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!dirty) return closeTab(t.id);
                    void useApp
                      .getState()
                      .askConfirm({ title: "Discard unsaved changes?", body: `Unsaved changes to ${t.title} will be lost.`, confirm: "Discard", danger: true })
                      .then((ok) => ok && closeTab(t.id));
                  }}
                >
                  {dirty ? <span className="h-2 w-2 rounded-full bg-ink group-hover:hidden" /> : null}
                  <IClose size={12} className={dirty ? "hidden group-hover:block" : "opacity-0 group-hover:opacity-100"} />
                </button>
              </div>
            );
          })}
          <span className="flex-1" />
          {tab?.kind === "file" && /\.(html?|svg)$/i.test(tab.path) && (
            <button
              className="btn btn-sm mb-[4px] shrink-0"
              title="Open this file in the built-in browser (saves first)"
              onClick={() => {
                const a = useApp.getState();
                void (tab.content !== tab.saved ? a.saveTab(tab.id) : Promise.resolve()).then(() => a.openInBrowser(tab.path));
              }}
            >
              <IGlobe size={12} /> Preview
            </button>
          )}
          {showSplitBtn && (
            <button className="iconbtn mb-[4px] shrink-0" title={split ? "Close editor split" : "Split editor"} onClick={() => toggleSplit()}>
              <ISplit size={14} />
            </button>
          )}
        </div>
      )}
      <Breadcrumbs tab={tab} />
      <div className="relative min-h-0 flex-1">
        {!tab && <EmptyEditor />}
        {tab?.kind === "file" && (tab.binary ? <div className="p-6 text-dim">Binary file — not shown.</div> : isPlanPath(tab.path) ? <PlanEditor tab={tab} /> : <CodeEditor tab={tab} />)}
        {tab?.kind === "diff" && <DiffView tab={tab} />}
      </div>
    </div>
  );
}

function Breadcrumbs({ tab }: { tab: Tab | null }) {
  const enabled = useApp((s) => s.settings?.editor.breadcrumbs ?? true);
  const toast = useApp((s) => s.toast);
  if (!enabled || !tab || (tab.kind !== "file" && tab.kind !== "diff")) return null;
  const parts = tab.path.split(/[/\\]/).filter(Boolean);
  if (!parts.length) return null;
  return (
    <div className="flex h-[26px] shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-3 text-[11.5px] text-dim">
      {parts.map((part, i) => {
        const folder = parts.slice(0, i + 1).join("/");
        const last = i === parts.length - 1;
        return (
          <span key={`${folder}-${i}`} className="flex shrink-0 items-center gap-1">
            {i > 0 && <span className="text-faint">/</span>}
            <button
              type="button"
              className={`truncate hover:text-ink ${last ? "text-ink" : ""}`}
              title={folder}
              onClick={() => toast(last ? tab.path : folder)}
            >
              {part}
            </button>
          </span>
        );
      })}
    </div>
  );
}

function EmptyEditor() {
  const keys: Array<[string, string]> = [
    ["Quick open", "Ctrl+P"],
    ["Commands", "Ctrl+Shift+P"],
    ["Ask the agent", "Ctrl+L"],
    ["New chat", "Ctrl+Shift+N"],
    ["Toggle terminal", "Ctrl+J"],
  ];
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden">
      <Circles count={2} />
      <div className="relative text-center">
        <div className="heading text-[34px]">Nothing open</div>
        <div className="mt-1 text-dim">Pick a file, or ask the agent to build something.</div>
        <div className="mt-6 inline-grid grid-cols-[auto_auto] gap-x-6 gap-y-1.5 text-left text-[12px]">
          {keys.map(([l, k]) => (
            <div key={l} className="contents">
              <span className="text-dim">{l}</span>
              <span className="mono text-faint">{k}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function editorOptions(s: {
  fontSize: number;
  fontFamily: string;
  lineHeight: number;
  minimap: boolean;
  wordWrap: boolean;
  tabSize: 2 | 4 | 8;
  insertSpaces: boolean;
  detectIndentation: boolean;
  stickyScroll: boolean;
  cursorStyle: "line" | "block" | "underline";
  cursorBlinking: "solid" | "blink" | "smooth";
  lineNumbers: "on" | "off" | "relative";
  renderWhitespace: "none" | "boundary" | "all";
}): monaco.editor.IStandaloneEditorConstructionOptions {
  return {
    fontFamily: s.fontFamily,
    fontSize: s.fontSize,
    lineHeight: Math.round(s.fontSize * s.lineHeight),
    minimap: { enabled: s.minimap },
    wordWrap: s.wordWrap ? "on" : "off",
    scrollBeyondLastLine: false,
    smoothScrolling: true,
    renderLineHighlight: "line",
    padding: { top: 12 },
    automaticLayout: true,
    tabSize: s.tabSize,
    insertSpaces: s.insertSpaces,
    detectIndentation: s.detectIndentation,
    bracketPairColorization: { enabled: false },
    guides: { indentation: true },
    stickyScroll: { enabled: s.stickyScroll },
    cursorStyle: s.cursorStyle,
    cursorBlinking: s.cursorBlinking,
    lineNumbers: s.lineNumbers,
    renderWhitespace: s.renderWhitespace,
    fixedOverflowWidgets: true,
  };
}

function useEditorChrome() {
  const settings = useApp((s) => s.settings);
  const fontSize = settings?.fontSize ?? 13;
  const a = settings?.appearance;
  const e = settings?.editor;
  const theme = settings ? resolvedTheme(settings, systemPrefersDark()) : "dark";
  return useMemo(
    () => ({
      theme,
      opts: {
        fontSize,
        fontFamily: a ? codeFontCss(a) : '"JetBrains Mono", ui-monospace, monospace',
        lineHeight: a?.editorLineHeight ?? 1.6,
        minimap: a?.editorMinimap ?? false,
        wordWrap: a?.editorWordWrap ?? false,
        tabSize: e?.tabSize ?? 2,
        insertSpaces: e?.insertSpaces ?? true,
        detectIndentation: e?.detectIndentation ?? true,
        stickyScroll: e?.stickyScroll ?? false,
        cursorStyle: e?.cursorStyle ?? "line",
        cursorBlinking: e?.cursorBlinking ?? "blink",
        lineNumbers: e?.lineNumbers ?? "on",
        renderWhitespace: e?.renderWhitespace ?? "none",
      },
      diff: {
        sideBySide: a?.diffSideBySide ?? true,
        ignoreTrimWhitespace: a?.diffIgnoreTrimWhitespace ?? false,
        wordWrap: a?.diffWordWrap ?? false,
      },
    }),
    [theme, fontSize, a, e],
  );
}

function CodeEditor({ tab }: { tab: Tab }) {
  const el = useRef<HTMLDivElement>(null);
  const ed = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const tabId = useRef(tab.id);
  tabId.current = tab.id;
  const { theme, opts } = useEditorChrome();

  useEffect(() => {
    const editor = monaco.editor.create(el.current!, { ...editorOptions(opts), theme: theme === "dark" ? "rlm-dark" : "rlm-light" });
    ed.current = editor;
    const subs = [
      editor.onDidChangeModelContent(() => {
        const m = editor.getModel();
        if (!m) return;
        const path = m.uri.path.replace(/^\/workspace\//, "");
        const st = useApp.getState();
        const t = st.tabs.find((x) => x.kind === "file" && x.path === path);
        if (t && t.content !== m.getValue()) st.setTabContent(t.id, m.getValue());
      }),
      editor.onDidChangeCursorSelection((e) => {
        const m = editor.getModel();
        const text = m ? m.getValueInRange(e.selection) : "";
        useApp.getState().set({ selection: text.slice(0, 8000), cursorLine: e.selection.positionLineNumber });
      }),
      editor.addAction({
        id: "rlm.reportBug",
        label: "Report a bug on this line to the team",
        contextMenuGroupId: "9_team",
        run: (ed) => {
          const m = ed.getModel();
          if (!m) return;
          const file = m.uri.path.replace(/^\/workspace\//, "");
          const line = ed.getPosition()?.lineNumber ?? 1;
          const diag = useApp.getState().diagnostics.find((d) => d.path === file && Math.abs(d.line - line) <= 1);
          useTeam.getState().reportBug({ file, line, error: diag?.message });
        },
      }),
    ];
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void useApp.getState().saveTab(tabId.current);
    });
    return () => {
      subs.forEach((s) => s.dispose());
      editor.dispose();
    };
  }, []);

  useEffect(() => {
    monaco.editor.setTheme(theme === "dark" ? "rlm-dark" : "rlm-light");
  }, [theme]);
  useEffect(() => {
    ed.current?.updateOptions(editorOptions(opts));
  }, [opts]);

  useEffect(() => {
    const editor = ed.current;
    if (!editor) return;
    const m = modelFor(tab);
    if (editor.getModel() !== m) editor.setModel(m);
    if (pendingLine.path === tab.path && pendingLine.line) {
      const line = pendingLine.line;
      Object.assign(pendingLine, { path: "", line: 0 });
      editor.revealLineInCenter(line);
      editor.setPosition({ lineNumber: line, column: 1 });
      editor.focus();
    }
  }, [tab.path, tab.content]);

  return <div ref={el} className="h-full w-full" />;
}

function DiffView({ tab }: { tab: Tab }) {
  const el = useRef<HTMLDivElement>(null);
  const { theme, opts, diff } = useEditorChrome();
  const { closeTab, toast, set, treeVersion } = useApp();

  useEffect(() => {
    const d = monaco.editor.createDiffEditor(el.current!, {
      ...editorOptions({ ...opts, wordWrap: diff.wordWrap || opts.wordWrap }),
      readOnly: true,
      renderSideBySide: diff.sideBySide,
      ignoreTrimWhitespace: diff.ignoreTrimWhitespace,
      theme: theme === "dark" ? "rlm-dark" : "rlm-light",
      originalEditable: false,
    });
    const lang = languageFor(tab.path);
    const original = monaco.editor.createModel(tab.diff?.before ?? "", lang);
    const modified = monaco.editor.createModel(tab.diff?.after ?? "", lang);
    d.setModel({ original, modified });
    return () => {
      d.dispose();
      original.dispose();
      modified.dispose();
    };
  }, [tab.id, tab.diff?.before, tab.diff?.after, theme, opts, diff]);

  const resolve = async (accept: boolean) => {
    try {
      await call("edits:resolve", { editId: tab.diff!.editId!, accept });
      toast(accept ? "Edit kept" : "Edit reverted");
      set({ treeVersion: treeVersion + 1 });
      closeTab(tab.id);
    } catch (e) {
      toast(errText(e), "error");
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="panel-toolbar flex h-[var(--ctl-28)] shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="panel-section-label mb-0">Diff</span>
        <span className="mono min-w-0 truncate text-[11px] text-dim" title={tab.path}>
          {tab.path}
        </span>
        <div className="flex-1" />
        {tab.diff?.editId && (
          <>
            <button type="button" className="search-opt search-opt--action" onClick={() => void resolve(false)}>
              Revert
            </button>
            <button type="button" className="btn btn-primary btn-sm" style={{ height: "var(--ctl-24)" }} onClick={() => void resolve(true)}>
              Keep
            </button>
          </>
        )}
      </div>
      <div ref={el} className="min-h-0 flex-1" />
    </div>
  );
}
