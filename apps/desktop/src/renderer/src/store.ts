import { create } from "zustand";
import { parsePlan, serializePlan, type AgentMode, type BrowserState, type ChatSummary, type OrchestratorStatus, type PlanTodo, type PlanTodoStatus, type Settings, type StoredMessage, type TaskBoardView, type TurnEvent } from "@rlm/contracts";
import { call, errText } from "./api";
import { applyEvent, settleApprovals, type ContextUsage, type UiMessage } from "./chat/model";
import { notifyPinnedAgentTerminal } from "./components/terminal/terminalBus";

/** Last segment of an absolute folder path (Windows or POSIX separators). */
export const baseName = (p: string): string => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;

export type Activity = "explorer" | "search" | "git" | "chats" | "team" | "hub" | "memory" | "settings";

export type EditorGroup = "primary" | "secondary";

export interface Tab {
  id: string;
  path: string;
  title: string;
  kind: "file" | "diff" | "settings" | "memory";
  content: string;
  saved: string;
  binary?: boolean;
  diff?: { before: string; after: string; editId?: string };
  /** Editor group when split is on; defaults to primary. */
  group?: EditorGroup;
}

/** Something from the browser the user attached to the next message. */
export type Attachment =
  | { id: string; kind: "screenshot"; image: string; pageUrl: string; title: string; width: number; height: number }
  | { id: string; kind: "element"; image: string | null; pageUrl: string; title: string; selector: string; tag: string; text: string; html: string }
  | { id: string; kind: "image"; name: string; path: string; image: string }
  | { id: string; kind: "file"; name: string; path: string; text: string };

interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
  /** Error toasts stay until dismissed; info auto-clears. */
  sticky?: boolean;
}

export interface ConfirmPrompt {
  title: string;
  body?: string;
  confirm?: string;
  cancel?: string;
  danger?: boolean;
}

/** A todo as shown: the file's text, with the state of the running Build (agent holding it) laid over it. */
export type PlanTodoView = PlanTodo & { agentId?: string | null; note?: string };

/** A chat's plan file as the host reads it from disk, with its latest run. */
export interface PlanInfo {
  path: string;
  name: string;
  overview?: string;
  ready: boolean;
  todos: PlanTodoView[];
  /** Fingerprint of the file on disk, ignoring todo status. */
  fingerprint: string;
  run?: { id: string; status: "running" | "done" | "error" | "cancelled"; fingerprint: string } | null;
}

/** The plan text with one todo's state replaced (an unchanged or unparseable text is returned as is). */
function withTodoStatus(text: string, id: string, status: PlanTodoStatus): string {
  try {
    const doc = parsePlan(text);
    const t = doc.todos.find((x) => x.id === id);
    if (!t || t.status === status) return text;
    t.status = status;
    return serializePlan(doc);
  } catch {
    return text;
  }
}

export interface AppState {
  settings: Settings | null;
  workspace: { root: string; name: string } | null;
  activity: Activity;
  sidebar: boolean;
  bottom: boolean;
  agent: boolean;
  bottomTab: "terminal" | "problems" | "output" | "mcp";
  tabs: Tab[];
  activeTab: string | null;
  /** Side-by-side editor groups. */
  split: boolean;
  /** Active tab id in the secondary group when `split` is on. */
  activeSecondary: string | null;
  selection: string;
  cursorLine: number;
  diagnostics: Array<{ path: string; line: number; severity: string; message: string }>;
  chats: ChatSummary[];
  chatId: string | null;
  messages: Record<string, UiMessage[]>;
  context: Record<string, ContextUsage>;
  boards: Record<string, TaskBoardView | null>;
  status: OrchestratorStatus & { inference?: { device: string; status: string; detail: string } };
  git: { branch: string | null; dirty: number };
  palette: null | "commands" | "files";
  toasts: Toast[];
  confirmDialog: (ConfirmPrompt & { resolve: (ok: boolean) => void }) | null;
  treeVersion: number;
  browser: boolean;
  browserState: BrowserState;
  attachments: Attachment[];
  /** Live output of the code the agent is running, shown in the bottom panel. */
  agentLog: string;
  /** Mode of the next message in the open chat; Build and sub-chats send in Agent mode. */
  composerMode: AgentMode;
  /** Each chat keeps its own mode: switching chats never carries Plan or Debug into another one. */
  composerModes: Record<string, AgentMode>;
  setComposerMode(mode: AgentMode): void;
  /** Plan file of each chat (null: none yet). */
  plans: Record<string, PlanInfo | null>;

  set(p: Partial<AppState>): void;
  openInBrowser(url: string): Promise<void>;
  attach(a: Attachment): void;
  detach(id: string): void;
  toast(text: string, tone?: "info" | "error"): void;
  dismissToast(id: number): void;
  askConfirm(opts: ConfirmPrompt): Promise<boolean>;
  resolveConfirm(ok: boolean): void;
  deleteChat(chatId: string): Promise<void>;
  loadSettings(): Promise<void>;
  updateSettings(patch: Record<string, unknown>): Promise<void>;
  openWorkspace(root: string): Promise<void>;
  /** Folder picker, then opens the folder here (or in another window with `newWindow`). */
  pickFolder(opts?: { newWindow?: boolean }): Promise<void>;
  /** Starts another IDE window, on `root` if given. */
  newWindow(root?: string): Promise<void>;
  openFile(path: string, opts?: { line?: number }): Promise<void>;
  openDiff(path: string, before: string, after: string, editId?: string): void;
  closeTab(id: string): void;
  focusTab(id: string): void;
  toggleSplit(): void;
  moveTabToGroup(id: string, group: EditorGroup): void;
  saveTab(id: string): Promise<void>;
  /** Persist every dirty file tab. */
  saveAllDirty(): Promise<void>;
  setTabContent(id: string, content: string): void;
  refreshChats(): Promise<void>;
  selectChat(id: string | null): Promise<void>;
  newChat(): Promise<string>;
  /** Resolves false when the message could not be sent (the composer keeps the text). */
  sendMessage(text: string, mentions: string[], mode?: AgentMode, skills?: string[]): Promise<boolean>;
  loadPlan(chatId: string): Promise<void>;
  /** Starts an Agent turn that implements the plan file (the chat's plan when no path is given). */
  buildPlan(path?: string): Promise<void>;
  stopTurn(): Promise<void>;
  onTurnEvent(ev: TurnEvent): void;
  onTaskBoard(b: TaskBoardView): void;
  loadBoard(chatId: string): Promise<void>;
  refreshGit(): Promise<void>;
}

let toastId = 0;

/** Attachments travel inside the message text so the model reads them and the transcript shows them. */
function attachmentMarkdown(a: Attachment): string {
  if (a.kind === "image") return `**Attached image** \`${a.name}\` (${a.path})\n\n![${a.name}](${a.image})`;
  if (a.kind === "file") {
    const fence = a.text.includes("```") ? "~~~" : "```";
    return `**Attached file** \`${a.name}\` (${a.path})\n\n${fence}\n${a.text}\n${fence}`;
  }
  const page = `[${(a.title || a.pageUrl).replace(/[[\]]/g, "")}](${a.pageUrl})`;
  if (a.kind === "screenshot") return `**Browser screenshot** of ${page} (${a.width}×${a.height})\n\n![screenshot](${a.image})`;
  const fence = a.html.includes("```") ? "~~~" : "```";
  return [
    `**Referenced element** \`${a.selector}\` on ${page}`,
    a.text ? `Text: "${a.text.slice(0, 200)}"` : "",
    a.image ? `![element](${a.image})` : "",
    `${fence}html\n${a.html}\n${fence}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
export const pendingLine: { path: string; line: number } | { path: ""; line: 0 } = { path: "", line: 0 };

function toUi(m: StoredMessage): UiMessage {
  let ui: UiMessage = { id: m.id, turnId: m.turnId, role: m.role, origin: m.origin, mode: m.mode, planBuild: m.planBuild, text: m.text, status: m.status, blocks: [], lastSeq: -1, feedback: m.feedback ?? null };
  if (m.role === "assistant" && m.events?.length) {
    // Cap replay size — unbounded event streams were blowing the renderer heap (white screen / OOM).
    const evs = m.events.length > 800 ? m.events.slice(-800) : m.events;
    for (const ev of evs) ui = applyEvent(ui, ev);
  }
  if (m.role === "assistant") {
    ui.status = m.status;
    if (!ui.blocks.some((b) => b.kind === "text") && m.text) ui.blocks.push({ kind: "text", text: m.text });
    if (ui.status !== "running") ui.blocks = settleApprovals(ui.blocks);
  }
  return ui;
}

export const useApp = create<AppState>((set, get) => ({
  settings: null,
  workspace: null,
  activity: "explorer",
  sidebar: true,
  // Both panels stay closed at startup. Opening PTY/xterm or hydrating large chat
  // event streams has OOMed the renderer (blank white window). Ctrl+J / Ctrl+L open them.
  bottom: false,
  agent: false,
  bottomTab: "terminal",
  tabs: [],
  activeTab: null,
  split: false,
  activeSecondary: null,
  selection: "",
  cursorLine: 1,
  diagnostics: [],
  chats: [],
  chatId: null,
  messages: {},
  context: {},
  boards: {},
  status: { memory: "online", kernel: "idle", model: "", contextLength: null },
  git: { branch: null, dirty: 0 },
  palette: null,
  toasts: [],
  confirmDialog: null,
  treeVersion: 0,
  browser: false,
  browserState: { open: false, url: "", title: "", loading: false, canGoBack: false, canGoForward: false, devtools: false, picking: false, agent: null, error: null, tabs: [], activeId: null, console: [] },
  attachments: [],
  agentLog: "",
  composerMode: "agent",
  composerModes: {},
  plans: {},

  set: (p) => set(p),

  async openInBrowser(url) {
    set({ browser: true });
    try {
      await call("browser:navigate", { url });
    } catch (e) {
      get().toast(errText(e), "error");
    }
  },

  attach(a) {
    set({ attachments: [...get().attachments, a], agent: true });
    setTimeout(() => document.getElementById("composer")?.focus(), 30);
  },

  detach(id) {
    set({ attachments: get().attachments.filter((a) => a.id !== id) });
  },

  toast(text, tone = "info") {
    const id = ++toastId;
    const sticky = tone === "error";
    set({ toasts: [...get().toasts, { id, text, tone, sticky }] });
    if (!sticky) {
      setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 3500);
    }
  },

  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },

  askConfirm(opts) {
    const prev = get().confirmDialog;
    if (prev) prev.resolve(false);
    return new Promise<boolean>((resolve) => {
      set({ confirmDialog: { ...opts, resolve } });
    });
  },

  resolveConfirm(ok) {
    const cur = get().confirmDialog;
    if (!cur) return;
    set({ confirmDialog: null });
    cur.resolve(ok);
  },

  async deleteChat(chatId) {
    try {
      await call("chat:delete", { chatId });
      const st = get();
      const messages = { ...st.messages };
      const plans = { ...st.plans };
      const boards = { ...st.boards };
      const context = { ...st.context };
      const composerModes = { ...st.composerModes };
      delete messages[chatId];
      delete plans[chatId];
      delete boards[chatId];
      delete context[chatId];
      delete composerModes[chatId];
      const wasOpen = st.chatId === chatId;
      set({
        messages,
        plans,
        boards,
        context,
        composerModes,
        chats: st.chats.filter((c) => c.id !== chatId),
        ...(wasOpen ? { chatId: null, composerMode: "agent" } : {}),
      });
      await get().refreshChats();
    } catch (e) {
      get().toast(`Could not delete chat: ${errText(e)}`, "error");
    }
  },

  async loadSettings() {
    const s = await call<Settings>("settings:get", {});
    set({ settings: s });
    const { applyAppearance } = await import("./appearance");
    applyAppearance(s);
  },

  async updateSettings(patch) {
    const s = await call<Settings>("settings:update", { patch });
    set({ settings: s });
    const { applyAppearance } = await import("./appearance");
    applyAppearance(s);
  },

  async openWorkspace(root) {
    try {
      const ws = await call<{ root: string; name: string }>("workspace:open", { root });
      set({ workspace: ws, tabs: [], activeTab: null, activeSecondary: null, split: false, activity: "explorer", treeVersion: get().treeVersion + 1 });
      await get().loadSettings();
      await get().refreshChats();
      await get().refreshGit();
      // Chats are per project. Only set the id here — full message hydrate waits until the agent panel needs it
      // (loading a large transcript during workspace open was OOMing the renderer → white window).
      set({ chatId: get().chats[0]?.id ?? null, messages: {} });
    } catch (e) {
      get().toast(errText(e), "error");
    }
  },

  async pickFolder(opts) {
    try {
      const root = await call<string | null>("dialog:openFolder", {});
      if (!root) return;
      if (opts?.newWindow) await get().newWindow(root);
      else await get().openWorkspace(root);
    } catch (e) {
      get().toast(errText(e), "error");
    }
  },

  async newWindow(root) {
    try {
      await call<boolean>("app:newWindow", root ? { root } : {});
      get().toast(root ? `Opening ${baseName(root)} in a new window…` : "Opening a new window…");
    } catch (e) {
      get().toast(errText(e), "error");
    }
  },

  async openFile(path, opts) {
    const existing = get().tabs.find((t) => t.kind === "file" && t.path === path);
    if (opts?.line) Object.assign(pendingLine, { path, line: opts.line });
    if (existing) {
      get().focusTab(existing.id);
      return;
    }
    try {
      const r = await call<{ content: string; binary: boolean }>("fs:readFile", { path });
      const tab: Tab = { id: `file:${path}`, path, title: path.split("/").pop() ?? path, kind: "file", content: r.content, saved: r.content, binary: r.binary, group: "primary" };
      set({ tabs: [...get().tabs, tab], activeTab: tab.id });
    } catch (e) {
      get().toast(errText(e), "error");
    }
  },

  openDiff(path, before, after, editId) {
    const id = `diff:${editId ?? path}`;
    const tabs = get().tabs.filter((t) => t.id !== id);
    const group: EditorGroup = get().split ? "secondary" : "primary";
    const tab: Tab = { id, path, title: `${path.split("/").pop()} (AI edit)`, kind: "diff", content: after, saved: after, diff: { before, after, editId }, group };
    if (group === "secondary") set({ tabs: [...tabs, tab], activeSecondary: id });
    else set({ tabs: [...tabs, tab], activeTab: id });
  },

  closeTab(id) {
    const tabs = get().tabs;
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const closed = tabs[i]!;
    const next = tabs.filter((t) => t.id !== id);
    const group = closed.group ?? "primary";
    const peers = next.filter((t) => (t.group ?? "primary") === group);
    const peerIdx = tabs.filter((t) => (t.group ?? "primary") === group).findIndex((t) => t.id === id);
    const fallback = peers[Math.min(Math.max(peerIdx, 0), Math.max(peers.length - 1, 0))]?.id ?? null;
    const patch: Partial<AppState> = { tabs: next };
    if (get().split) {
      if (group === "secondary" && get().activeSecondary === id) patch.activeSecondary = fallback;
      if (group === "primary" && get().activeTab === id) patch.activeTab = fallback;
    } else {
      if (get().activeTab === id) patch.activeTab = next[Math.min(i, next.length - 1)]?.id ?? null;
      if (get().activeSecondary === id) patch.activeSecondary = null;
    }
    set(patch);
  },

  focusTab(id) {
    const t = get().tabs.find((x) => x.id === id);
    if (!t) return;
    if (get().split && (t.group ?? "primary") === "secondary") set({ activeSecondary: id });
    else set({ activeTab: id });
  },

  toggleSplit() {
    const on = !get().split;
    if (on) {
      set({ split: true, activeSecondary: get().activeSecondary ?? get().tabs.find((t) => (t.group ?? "primary") === "secondary")?.id ?? null });
      return;
    }
    set({
      split: false,
      activeSecondary: null,
      tabs: get().tabs.map((t) => ({ ...t, group: "primary" as EditorGroup })),
    });
  },

  moveTabToGroup(id, group) {
    const tabs = get().tabs.map((t) => (t.id === id ? { ...t, group } : t));
    const patch: Partial<AppState> = { tabs };
    if (group === "secondary") {
      patch.activeSecondary = id;
      if (get().activeTab === id) {
        const primary = tabs.filter((t) => t.id !== id && (t.group ?? "primary") === "primary");
        patch.activeTab = primary[primary.length - 1]?.id ?? null;
      }
    } else {
      patch.activeTab = id;
      if (get().activeSecondary === id) {
        const secondary = tabs.filter((t) => t.id !== id && (t.group ?? "primary") === "secondary");
        patch.activeSecondary = secondary[secondary.length - 1]?.id ?? null;
      }
    }
    if (!get().split && group === "secondary") patch.split = true;
    set(patch);
  },

  async saveTab(id) {
    const t = get().tabs.find((x) => x.id === id);
    if (!t || t.kind !== "file") return;
    try {
      await call("fs:writeFile", { path: t.path, content: t.content });
      set({ tabs: get().tabs.map((x) => (x.id === id ? { ...x, saved: x.content } : x)) });
      void call("history:snapshot", { path: t.path, content: t.content }).catch((e) => {
        void import("./api").then(({ reportFailure }) => reportFailure("local history", e, { toast: false }));
      });
      void get().refreshGit();
    } catch (e) {
      get().toast(errText(e), "error");
    }
  },

  async saveAllDirty() {
    const dirty = get().tabs.filter((t) => t.kind === "file" && t.content !== t.saved);
    for (const t of dirty) await get().saveTab(t.id);
  },

  setTabContent(id, content) {
    set({ tabs: get().tabs.map((t) => (t.id === id ? { ...t, content } : t)) });
  },

  async refreshChats() {
    const chats = await call<ChatSummary[]>("chat:list", {});
    set({ chats });
  },

  setComposerMode(mode) {
    const id = get().chatId;
    set({ composerMode: mode, ...(id ? { composerModes: { ...get().composerModes, [id]: mode } } : {}) });
  },

  async selectChat(id) {
    set({ chatId: id, composerMode: id ? (get().composerModes[id] ?? "agent") : "agent" });
    if (!id) return;
    void get().loadBoard(id);
    void get().loadPlan(id);
    try {
      // History is text-only from the host (no multi‑MB event replay) — keeps click-to-open from OOM'ing.
      const msgs = await call<StoredMessage[]>("chat:messages", { chatId: id });
      set({ messages: { ...get().messages, [id]: msgs.map(toUi) } });
      // A chat opened for the first time continues in the mode of its last turn.
      if (!get().composerModes[id]) {
        const last = [...msgs].reverse().find((m) => m.role === "user" && m.mode);
        if (last?.mode && get().chatId === id) set({ composerMode: last.mode, composerModes: { ...get().composerModes, [id]: last.mode } });
      }
      const active = await call<string | null>("chat:activeTurn", { chatId: id });
      if (active) {
        const list = get().messages[id] ?? [];
        const msg = list.find((m) => m.turnId === active && m.role === "assistant");
        const replay = await call<TurnEvent[]>("chat:subscribe", { turnId: active, lastSeq: msg?.lastSeq ?? -1 });
        for (const ev of replay) get().onTurnEvent(ev);
      } else {
        const list = get().messages[id] ?? [];
        if (list.some((m) => m.status === "running")) {
          set({ messages: { ...get().messages, [id]: list.map((m) => (m.status === "running" ? { ...m, status: "cancelled" } : m)) } });
        }
      }
    } catch (e) {
      set({ messages: { ...get().messages, [id]: get().messages[id] ?? [] } });
      get().toast(`Could not load chat: ${e instanceof Error ? e.message : String(e)}`, "error");
    }
  },

  async newChat() {
    const c = await call<ChatSummary>("chat:create", { title: "New chat" });
    await get().refreshChats();
    set({ chatId: c.id, messages: { ...get().messages, [c.id]: [] }, agent: true, composerModes: { ...get().composerModes, [c.id]: get().composerMode } });
    await get().loadPlan(c.id);
    return c.id;
  },

  async loadPlan(chatId) {
    const plan = await call<PlanInfo | null>("plan:get", { chatId }).catch(() => null);
    set({ plans: { ...get().plans, [chatId]: plan } });
  },

  async buildPlan(path) {
    try {
      const chatId = get().chatId ?? (await get().newChat());
      const plan = get().plans[chatId];
      const target = path ?? plan?.path;
      // Build reads the plan from disk: an edit still only in the open tab is saved first, and a failed save stops the Build.
      const open = target ? get().tabs.find((t) => t.kind === "file" && t.path === target) : undefined;
      if (open && open.content !== open.saved) {
        await get().saveTab(open.id);
        const after = get().tabs.find((t) => t.id === open.id);
        if (after && after.content !== after.saved) {
          get().toast("The plan has unsaved changes that could not be saved, so Build was not started.", "error");
          return;
        }
      }
      set({ composerMode: "agent", agent: true, composerModes: { ...get().composerModes, [chatId]: "agent" } });
      await call("plan:build", { chatId, path: target });
      await get().loadPlan(chatId);
    } catch (e) {
      get().toast(`Could not build the plan: ${errText(e)}`, "error");
    }
  },

  async sendMessage(typed, mentions, modeArg, skills) {
    const mode = modeArg ?? get().composerMode;
    const tab = get().tabs.find((t) => t.id === get().activeTab);
    const attachments = get().attachments;
    const text = attachments.length ? `${typed || "See the attached browser context."}\n\n${attachments.map(attachmentMarkdown).join("\n\n")}` : typed;
    try {
      const chatId = get().chatId ?? (await get().newChat());
      const { turnId } = await call<{ turnId: string }>("chat:send", {
        chatId,
        text,
        editorContext: {
          activeFile: tab?.kind === "file" ? tab.path : undefined,
          selection: get().selection || undefined,
          openFiles: get().tabs.filter((t) => t.kind === "file").map((t) => t.path),
          mentions,
        },
        mode,
        ...(skills?.length ? { skills } : {}),
      });
      const list = get().messages[chatId] ?? [];
      const user: UiMessage = { id: `${turnId}:u`, turnId, role: "user", mode, text, status: "done", blocks: [], lastSeq: -1 };
      const assistant: UiMessage = { id: `${turnId}:a`, turnId, role: "assistant", text: "", status: "running", blocks: [], lastSeq: -1, startedAt: Date.now() };
      const existing = list.filter((m) => m.turnId !== turnId);
      const buffered = list.find((m) => m.turnId === turnId && m.role === "assistant");
      set({ messages: { ...get().messages, [chatId]: [...existing, user, buffered ?? assistant] }, attachments: get().attachments.filter((a) => !attachments.includes(a)) });
      void get().refreshChats();
      return true;
    } catch (e) {
      get().toast(`Could not send: ${errText(e)}`, "error");
      return false;
    }
  },

  async stopTurn() {
    const chatId = get().chatId;
    if (!chatId) return;
    const running = (get().messages[chatId] ?? []).find((m) => m.role === "assistant" && m.status === "running");
    if (running) await call("chat:stop", { turnId: running.turnId });
  },

  onTurnEvent(ev) {
    const msgs = get().messages;
    for (const [chatId, list] of Object.entries(msgs)) {
      const i = list.findIndex((m) => m.turnId === ev.turnId && m.role === "assistant");
      if (i < 0) continue;
      const next = [...list];
      next[i] = applyEvent(next[i]!, ev);
      const patch: Partial<AppState> = { messages: { ...msgs, [chatId]: next } };
      if (ev.type === "context_usage") patch.context = { ...get().context, [chatId]: ev };
      if (ev.type === "code_cell" || ev.type === "cell_output") {
        const line = ev.type === "code_cell" ? `\n\n$ ${ev.agentPath.length ? "sub-agent " : ""}python\n${ev.code}\n` : ev.text;
        patch.agentLog = `${get().agentLog}${line}`.slice(-40000);
        patch.bottom = true;
        patch.bottomTab = "output";
        const notice =
          ev.type === "code_cell"
            ? `code cell${ev.agentPath.length ? " (sub-agent)" : ""}: ${ev.code.replace(/\s+/g, " ").slice(0, 180)}`
            : `${ev.stream}: ${ev.text.replace(/\s+/g, " ").slice(0, 180)}`;
        notifyPinnedAgentTerminal(notice);
      }
      if (ev.type === "tool_call" && ev.call.toolId === "shell.run") {
        const cmd = String(ev.call.args.command ?? "").replace(/\s+/g, " ").slice(0, 200);
        notifyPinnedAgentTerminal(`shell.run: ${cmd}`);
      }
      if (ev.type === "tool_call" && ev.call.toolId === "mcp.call") {
        patch.bottom = true;
        patch.bottomTab = "mcp";
      }
      if (ev.type === "tool_result") {
        const tool = next[i]?.blocks.find((b) => b.kind === "tool" && b.call.callId === ev.callId);
        if (tool?.kind === "tool" && tool.call.toolId === "mcp.call") {
          patch.bottom = true;
          patch.bottomTab = "mcp";
        }
      }
      set(patch);
      if (ev.type === "pending_edit") {
        const t = get().tabs.find((x) => x.kind === "file" && x.path === ev.path);
        if (t && t.content === t.saved) set({ tabs: get().tabs.map((x) => (x.id === t.id ? { ...x, content: ev.after, saved: ev.after } : x)) });
        set({ treeVersion: get().treeVersion + 1 });
      }
      if (ev.type === "turn_done" || ev.type === "turn_error" || ev.type === "turn_cancelled") void get().refreshGit();
      if (ev.type === "plan_saved" || ev.type === "turn_done" || ev.type === "plan_run") void get().loadPlan(chatId);
      if (ev.type === "plan_todo") {
        // The host changed a todo's state: the plan card and an open copy of the file follow it, unsaved edits stay.
        const info = get().plans[chatId];
        if (info && info.path === ev.path) {
          set({ plans: { ...get().plans, [chatId]: { ...info, todos: info.todos.map((t) => (t.id === ev.todoId ? { ...t, status: ev.status, agentId: ev.agentId } : t)) } } });
        }
        const t = get().tabs.find((x) => x.kind === "file" && x.path === ev.path);
        if (t) set({ tabs: get().tabs.map((x) => (x.id === t.id ? { ...x, content: withTodoStatus(x.content, ev.todoId, ev.status), saved: withTodoStatus(x.saved, ev.todoId, ev.status) } : x)) });
      }
      if (ev.type === "plan_saved") {
        // The plan file changed on disk: an open copy that has no unsaved edits follows it.
        const t = get().tabs.find((x) => x.kind === "file" && x.path === ev.path);
        if (t && t.content === t.saved) void call<{ content: string }>("fs:readFile", { path: ev.path }).then((r) => set({ tabs: get().tabs.map((x) => (x.id === t.id && x.content === x.saved ? { ...x, content: r.content, saved: r.content } : x)) }));
        set({ treeVersion: get().treeVersion + 1 });
      }
      return;
    }
    if (ev.type === "turn_started" && msgs[ev.chatId]) {
      // A turn this window did not send (a scheduled wake-up, another client): show its message too.
      const list = msgs[ev.chatId]!;
      const user: UiMessage[] = list.some((m) => m.turnId === ev.turnId && m.role === "user")
        ? []
        : [{ id: `${ev.turnId}:u`, turnId: ev.turnId, role: "user", origin: ev.origin, mode: ev.mode, planBuild: ev.planBuild, text: ev.userText, status: "done", blocks: [], lastSeq: -1 }];
      const assistant = applyEvent({ id: `${ev.turnId}:a`, turnId: ev.turnId, role: "assistant", text: "", status: "running", blocks: [], lastSeq: -1, startedAt: Date.now() }, ev);
      set({ messages: { ...msgs, [ev.chatId]: [...list, ...user, assistant] } });
    }
    if (ev.type === "turn_started" && ev.origin === "wakeup" && ev.chatId !== get().chatId) {
      get().toast("A scheduled wake-up started a turn in another chat");
    }
  },

  onTaskBoard(b) {
    set({ boards: { ...get().boards, [b.chatId]: b } });
  },

  async loadBoard(chatId) {
    const b = await call<TaskBoardView | null>("task:board", { chatId }).catch((e) => {
      void import("./api").then(({ reportFailure }) => reportFailure("task board", e, { toast: false }));
      return null;
    });
    set({ boards: { ...get().boards, [chatId]: b } });
  },

  async refreshGit() {
    try {
      set({ git: await call("git:info", {}) });
    } catch {
      /* not a repo */
    }
  },
}));
