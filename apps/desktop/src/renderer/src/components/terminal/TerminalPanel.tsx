import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call, errText } from "../../api";
import { useApp } from "../../store";
import { IClose, ICopy, IDown, IPin, IPlus, IRefresh, ISearch, ISidebar, ITrash, IUp } from "../../ui/icons";
import { setPinnedAgentSession } from "./terminalBus";
import { XTermHost, type XTermHostHandle } from "./XTermHost";

export type TermSession = {
  id: number;
  title: string;
  profileId: string;
  cwdHint: string;
  customTitle?: boolean;
  /** Pin to top of the session list (order pin). */
  listPinned?: boolean;
};

type Profile = { id: string; label: string; path: string };
type ListMode = "horizontal" | "vertical";

function profileShort(id: string, profiles: Profile[]): string {
  const p = profiles.find((x) => x.id === id);
  if (p) {
    if (/powershell/i.test(p.label) && /7|pwsh/i.test(p.id + p.label)) return "pwsh";
    if (/powershell/i.test(p.label) || id === "powershell") return "ps";
    if (id === "cmd" || /command prompt/i.test(p.label)) return "cmd";
    return p.label.slice(0, 10);
  }
  if (id === "powershell") return "ps";
  if (id === "pwsh") return "pwsh";
  if (id === "cmd") return "cmd";
  return id ? id.slice(0, 10) : "sh";
}

function shortCwd(root: string | undefined): string {
  if (!root) return "";
  const parts = root.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? root;
}

function displayTitle(s: TermSession, profiles: Profile[], settingsProfile: string, indexAmongSame: number): string {
  if (s.customTitle) return s.title.slice(0, 18);
  const base = profileShort(s.profileId || settingsProfile, profiles);
  return indexAmongSame > 0 ? `${base} ${indexAmongSame + 1}` : base;
}

function sortSessions(list: TermSession[]): TermSession[] {
  const pinned = list.filter((s) => s.listPinned);
  const rest = list.filter((s) => !s.listPinned);
  return [...pinned, ...rest];
}

let nextId = 2;

export function TerminalPanel({ active }: { active: boolean }) {
  const settingsProfile = useApp((s) => s.settings?.terminal?.profileId ?? "");
  const workspaceRoot = useApp((s) => s.workspace?.root);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [sessions, setSessions] = useState<TermSession[]>(() => [{ id: 1, title: "ps", profileId: "", cwdHint: "" }]);
  const [activeId, setActiveId] = useState(1);
  const [split, setSplit] = useState(false);
  const [paneBId, setPaneBId] = useState<number | null>(null);
  const [focusPane, setFocusPane] = useState<"a" | "b">("a");
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findCase, setFindCase] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [exitedMap, setExitedMap] = useState<Record<number, boolean>>({});
  const [agentPinId, setAgentPinId] = useState<number | null>(null);
  const [listMode, setListMode] = useState<ListMode>("horizontal");
  const [dragId, setDragId] = useState<number | null>(null);
  const hostsRef = useRef(new Map<number, XTermHostHandle>());
  const findInput = useRef<HTMLInputElement>(null);

  const ordered = useMemo(() => sortSessions(sessions), [sessions]);

  const titleIndex = useMemo(() => {
    const counts = new Map<string, number>();
    const idx = new Map<number, number>();
    for (const s of ordered) {
      const key = s.customTitle ? `c:${s.title}` : s.profileId || settingsProfile || "default";
      const n = counts.get(key) ?? 0;
      idx.set(s.id, n);
      counts.set(key, n + 1);
    }
    return idx;
  }, [ordered, settingsProfile]);

  useEffect(() => {
    void call<Profile[]>("pty:profiles", {})
      .then(setProfiles)
      .catch((e) => {
        void import("../../api").then(({ reportFailure }) => reportFailure("pty profiles", e, { toast: false }));
        setProfiles([]);
      });
  }, []);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.(".term-shell-picker") && !t?.closest?.("[aria-label='New terminal']")) setPickerOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [pickerOpen]);

  useEffect(() => {
    const hint = shortCwd(workspaceRoot);
    setSessions((prev) => prev.map((s) => ({ ...s, cwdHint: s.cwdHint || hint })));
  }, [workspaceRoot]);

  const focusedSessionId = split && focusPane === "b" && paneBId != null ? paneBId : activeId;
  const focusedHandle = () => hostsRef.current.get(focusedSessionId) ?? null;

  const setHostRef = useCallback((id: number, handle: XTermHostHandle | null) => {
    if (handle) hostsRef.current.set(id, handle);
    else hostsRef.current.delete(id);
  }, []);

  const onExited = useCallback((id: number, exited: boolean) => {
    setExitedMap((m) => (m[id] === exited ? m : { ...m, [id]: exited }));
  }, []);

  const addSession = (profileId?: string) => {
    const id = nextId++;
    const pid = profileId ?? settingsProfile;
    const s: TermSession = {
      id,
      title: profileShort(pid, profiles),
      profileId: pid,
      cwdHint: shortCwd(workspaceRoot),
      customTitle: false,
    };
    setSessions((prev) => [...prev, s]);
    setActiveId(id);
    setFocusPane("a");
    setPickerOpen(false);
  };

  const killSession = (id: number) => {
    const wasAgent = agentPinId === id;
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const nid = nextId++;
        const pid = settingsProfile;
        const fresh: TermSession = {
          id: nid,
          title: profileShort(pid, profiles),
          profileId: pid,
          cwdHint: shortCwd(workspaceRoot),
        };
        queueMicrotask(() => {
          setActiveId(nid);
          setPaneBId(null);
          setSplit(false);
          if (wasAgent) {
            setAgentPinId(nid);
            setPinnedAgentSession(nid);
          }
        });
        return [fresh];
      }
      queueMicrotask(() => {
        if (activeId === id) setActiveId(remaining[0]!.id);
        if (paneBId === id) setPaneBId(remaining.find((s) => s.id !== (activeId === id ? remaining[0]!.id : activeId))?.id ?? remaining[0]!.id);
        if (wasAgent) {
          setAgentPinId(null);
          setPinnedAgentSession(null);
        }
      });
      return remaining;
    });
  };

  const toggleAgentPin = (id: number) => {
    const next = agentPinId === id ? null : id;
    setAgentPinId(next);
    setPinnedAgentSession(next);
    useApp.getState().toast(next != null ? "Pinned as Agent terminal" : "Agent terminal unpinned");
  };

  const toggleListPin = (id: number) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, listPinned: !s.listPinned } : s)));
  };

  const reorder = (fromId: number, toId: number) => {
    if (fromId === toId) return;
    setSessions((prev) => {
      const sorted = sortSessions(prev);
      const from = sorted.findIndex((s) => s.id === fromId);
      const to = sorted.findIndex((s) => s.id === toId);
      if (from < 0 || to < 0) return prev;
      const next = [...sorted];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item!);
      return next;
    });
  };

  const toggleSplit = () => {
    if (split) {
      setSplit(false);
      setPaneBId(null);
      setFocusPane("a");
      return;
    }
    let other = sessions.find((s) => s.id !== activeId)?.id;
    if (other == null) {
      const id = nextId++;
      const pid = settingsProfile;
      setSessions((prev) => [
        ...prev,
        { id, title: profileShort(pid, profiles), profileId: pid, cwdHint: shortCwd(workspaceRoot) },
      ]);
      other = id;
    }
    setPaneBId(other);
    setSplit(true);
    setFocusPane("b");
  };

  const startRename = (s: TermSession) => {
    setRenamingId(s.id);
    setRenameDraft(displayTitle(s, profiles, settingsProfile, titleIndex.get(s.id) ?? 0));
  };

  const commitRename = () => {
    if (renamingId == null) return;
    const title = renameDraft.trim() || "sh";
    setSessions((prev) => prev.map((s) => (s.id === renamingId ? { ...s, title, customTitle: true } : s)));
    setRenamingId(null);
  };

  const selectSession = (s: TermSession) => {
    if (split && focusPane === "b") {
      if (s.id === activeId) return;
      setPaneBId(s.id);
      return;
    }
    setActiveId(s.id);
    setFocusPane("a");
    if (paneBId === s.id) {
      const other = sessions.find((x) => x.id !== s.id)?.id ?? null;
      setPaneBId(other);
      if (other == null) setSplit(false);
    }
  };

  useEffect(() => {
    if (findOpen) findInput.current?.focus();
  }, [findOpen]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "f") return;
      if (!(e.target as HTMLElement | null)?.closest?.("[data-testid=terminal-panel]")) return;
      e.preventDefault();
      setFindOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  const paneVisible = (id: number) => {
    if (!active) return false;
    if (!split) return id === activeId;
    return id === activeId || id === paneBId;
  };

  const paneClass = (id: number) => {
    if (!split) return "absolute inset-0";
    if (id === activeId) return "absolute inset-y-0 left-0 w-1/2 term-pane term-pane--a";
    if (id === paneBId) return "absolute inset-y-0 right-0 w-1/2 term-pane term-pane--b";
    return "absolute inset-0";
  };

  const sessionTab = (s: TermSession) => {
    const title = displayTitle(s, profiles, settingsProfile, titleIndex.get(s.id) ?? 0);
    const tip = [s.customTitle ? s.title : title, s.cwdHint || workspaceRoot || ""].filter(Boolean).join(" — ");
    const on = s.id === focusedSessionId;
    return (
      <div
        key={s.id}
        className={`panel-bottom__shell${on ? " panel-bottom__shell--on" : ""}${agentPinId === s.id ? " panel-bottom__shell--agent" : ""}${s.listPinned ? " panel-bottom__shell--listpinned" : ""}`}
        draggable
        onDragStart={() => setDragId(s.id)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={() => {
          if (dragId != null) reorder(dragId, s.id);
          setDragId(null);
        }}
        onDragEnd={() => setDragId(null)}
      >
        <span className="panel-bottom__shell-grip" title="Drag to reorder" aria-hidden>
          ⋮⋮
        </span>
        {renamingId === s.id ? (
          <input
            className="panel-bottom__shell-rename"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") setRenamingId(null);
            }}
            autoFocus
          />
        ) : (
          <button type="button" className="panel-bottom__shell-label" title={tip} onClick={() => selectSession(s)} onDoubleClick={() => startRename(s)}>
            <span className="truncate">{title}</span>
          </button>
        )}
        <button
          type="button"
          className={`panel-bottom__shell-action${s.listPinned ? " is-on" : ""}`}
          title={s.listPinned ? "Unpin from top" : "Pin to top"}
          aria-label="Pin to top"
          onClick={() => toggleListPin(s.id)}
        >
          <IPin size={9} />
        </button>
        <button
          type="button"
          className={`panel-bottom__shell-action${agentPinId === s.id ? " is-agent" : ""}`}
          title={agentPinId === s.id ? "Unpin Agent terminal" : "Pin as Agent terminal"}
          aria-label="Pin as Agent terminal"
          onClick={() => toggleAgentPin(s.id)}
        >
          <span className="text-[9px] font-bold leading-none">A</span>
        </button>
        <button type="button" className="panel-bottom__shell-action" aria-label={`Close ${title}`} onClick={() => killSession(s.id)}>
          <IClose size={9} />
        </button>
      </div>
    );
  };

  const toolbarActions = (
    <div className="relative ml-auto flex shrink-0 items-center gap-0.5">
      {findOpen && (
        <div className="term-find mr-1 flex items-center gap-0.5">
          <input
            ref={findInput}
            className="term-find__input"
            placeholder="Find"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.shiftKey) focusedHandle()?.findPrev(findQuery, findCase);
                else focusedHandle()?.findNext(findQuery, findCase);
              }
              if (e.key === "Escape") setFindOpen(false);
            }}
          />
          <label className="term-find__case" title="Match case">
            <input type="checkbox" checked={findCase} onChange={(e) => setFindCase(e.target.checked)} />
            Aa
          </label>
          <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Previous" onClick={() => focusedHandle()?.findPrev(findQuery, findCase)}>
            <IUp size={11} />
          </button>
          <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Next" onClick={() => focusedHandle()?.findNext(findQuery, findCase)}>
            <IDown size={11} />
          </button>
        </div>
      )}
      <button
        type="button"
        className={`iconbtn${listMode === "vertical" ? " iconbtn--on" : ""}`}
        style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
        title={listMode === "vertical" ? "Horizontal tabs" : "Vertical session list"}
        aria-label="Toggle session list layout"
        onClick={() => setListMode((m) => (m === "horizontal" ? "vertical" : "horizontal"))}
      >
        <ISidebar size={12} />
      </button>
      <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Find" aria-label="Find" onClick={() => setFindOpen((v) => !v)}>
        <ISearch size={12} />
      </button>
      <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Clear" aria-label="Clear" onClick={() => focusedHandle()?.clear()}>
        <ITrash size={12} />
      </button>
      <button
        type="button"
        className="iconbtn"
        style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
        title="Copy"
        aria-label="Copy"
        onClick={() => void focusedHandle()?.copySelectionOrBuffer().catch((e) => useApp.getState().toast(errText(e), "error"))}
      >
        <ICopy size={12} />
      </button>
      <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Scroll to bottom" onClick={() => focusedHandle()?.scrollToBottom()}>
        <IDown size={12} />
      </button>
      <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Restart" onClick={() => void focusedHandle()?.restart()}>
        <IRefresh size={12} />
      </button>
      <button
        type="button"
        className={`iconbtn${split ? " iconbtn--on" : ""}`}
        style={{ width: "var(--ctl-24)", height: "var(--ctl-24)", fontSize: 10, fontWeight: 700 }}
        title={split ? "Unsplit" : "Split"}
        onClick={toggleSplit}
      >
        |||
      </button>
      <div className="relative">
        <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="New terminal" aria-label="New terminal" onClick={() => setPickerOpen((v) => !v)}>
          <IPlus size={12} />
        </button>
        {pickerOpen && (
          <div className="term-shell-picker">
            {(profiles.length ? profiles : [{ id: "", label: "Default", path: "" }]).map((p) => (
              <button key={p.id || "default"} type="button" className="term-shell-picker__item" onClick={() => addSession(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Kill terminal" onClick={() => killSession(focusedSessionId)}>
        <IClose size={12} />
      </button>
    </div>
  );

  return (
    <div
      className={`absolute inset-0 flex ${listMode === "vertical" ? "flex-row" : "flex-col"}`}
      data-testid="terminal-panel"
      style={{ visibility: active ? "visible" : "hidden", pointerEvents: active ? "auto" : "none" }}
    >
      {listMode === "vertical" && (
        <div className="term-session-rail flex w-[140px] shrink-0 flex-col border-r border-line">
          <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1">{ordered.map(sessionTab)}</div>
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="term-toolbar flex h-[var(--ctl-28)] shrink-0 items-center gap-0.5 border-b border-line px-1.5">
          {listMode === "horizontal" && <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">{ordered.map(sessionTab)}</div>}
          {listMode === "vertical" && <div className="min-w-0 flex-1 text-[11px] text-faint">Sessions</div>}
          {toolbarActions}
        </div>
        {exitedMap[focusedSessionId] && (
          <div className="flex shrink-0 items-center gap-2 border-b border-line bg-surface-2 px-2 py-1 text-[11px] text-dim">
            <span>Shell exited.</span>
            <button type="button" className="btn btn-sm" onClick={() => void focusedHandle()?.restart()}>
              Restart
            </button>
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          {sessions.map((s) => {
            const vis = paneVisible(s.id);
            const focused = s.id === focusedSessionId;
            return (
              <div
                key={s.id}
                className={`${paneClass(s.id)}${split && vis && focused ? " term-pane--focus" : ""}`}
                style={{
                  visibility: vis ? "visible" : "hidden",
                  pointerEvents: vis ? "auto" : "none",
                  zIndex: vis ? (focused ? 2 : 1) : 0,
                }}
              >
                <XTermHost
                  ref={(h) => setHostRef(s.id, h)}
                  sessionId={s.id}
                  profileId={s.profileId || settingsProfile}
                  visible={vis}
                  onFocusPane={() => {
                    if (split && s.id === paneBId) setFocusPane("b");
                    else {
                      setActiveId(s.id);
                      setFocusPane("a");
                    }
                  }}
                  onExitedChange={(ex) => onExited(s.id, ex)}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
