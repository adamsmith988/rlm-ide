import { parsePlan, planBuildIntent, planFingerprint, planTitle, type Settings, type TurnEvent, type TurnEventBody, type ChatSummary, type StoredMessage, type AgentMode } from "@rlm/contracts";
import { parseMode, resolveToolPolicy } from "../domain/modes";
import type { PlanRun, PlanRunStatus, PlanStorePort, PlanTodoChange } from "../domain/plan_runs";
import { planWriteGuard } from "./plan_write_guard";
import { latestCheckpoint, verbatimTurns, type StoredTurn } from "../domain/conversation";
import { clipChars } from "../domain/tokens";
import { narrowLimits } from "../domain/budget";
import type {
  ClockPort,
  ConversationRepo,
  EditJournal,
  KernelFactory,
  LoggerPort,
  MemoryVectorStore,
  ModelCatalogPort,
  ModelRouterPort,
  PinnedFactsRepo,
  PromptsPort,
  SettingsPort,
  StatusPort,
  ToolRegistryPort,
  TranscriptSnapshotStore,
  WorkspacePort,
} from "../ports";
import { render } from "../ports";
import { MemoryService, newId, type MemoryScope } from "./memory_service";
import { RlmEngine } from "./rlm/engine";
import { SessionCompactor } from "./session_compactor";
import type { TaskBoards } from "./task_boards";
import type { TaskBoard } from "../domain/task_board";
import { ToolExecutor } from "./tool_executor";
import { TurnRunner } from "./turn_runner";

export interface EditorContextInput {
  activeFile?: string;
  selection?: string;
  openFiles?: string[];
  mentions?: string[];
}

export interface OrchestratorDeps {
  settings: SettingsPort;
  updateSettings: (patch: Partial<Settings>) => void;
  router: ModelRouterPort;
  catalog: ModelCatalogPort;
  conversations: ConversationRepo;
  memoryStore: MemoryVectorStore;
  pinned: PinnedFactsRepo;
  snapshots: TranscriptSnapshotStore;
  edits: EditJournal;
  kernels: KernelFactory;
  tools: ToolRegistryPort;
  prompts: PromptsPort;
  workspace: WorkspacePort;
  clock: ClockPort;
  log: LoggerPort;
  status: StatusPort;
  broadcast: (ev: TurnEvent) => void;
  /** Reads a workspace file for @mentions (confined to the workspace). */
  readMention: (path: string) => Promise<string>;
  /** Per-chat task boards and wake-ups; without it the agent has no board and cannot schedule itself. */
  boards?: TaskBoards;
  /** Catalog of enabled skills, plus the bodies of skills the user attached to this turn. */
  skillsBlock?: (opts: { shell: boolean; names: string[] }) => string;
  /** The plan file each chat works on (Plan mode revises it; Build implements it). */
  plans?: ChatPlanPort;
  /** Database side of plans: runs, todo state and file leases for Build. Without it Build is a plain Agent turn. */
  planRuns?: PlanStorePort;
  /** Writes todo states into the plan file header (one writer per file, atomic). */
  planFiles?: { setStatuses(root: string, path: string, todos: Array<{ id: string; status: string }>): Promise<void> };
}

export interface ChatPlanPort {
  get(chatId: string): Promise<{ path: string; ready: boolean } | null>;
}

/** Application facade: every use case the driving adapters (IPC, tests, evals) call. */
export class Orchestrator {
  readonly runner: TurnRunner;
  readonly executor: ToolExecutor;
  readonly engine: RlmEngine;
  readonly memory: MemoryService;
  readonly compactor: SessionCompactor;

  constructor(private readonly d: OrchestratorDeps) {
    this.runner = new TurnRunner(d.broadcast);
    const summarizer = () => d.router.chat("summarizer");
    this.executor = new ToolExecutor({
      registry: d.tools,
      approvals: this.runner,
      settings: () => d.settings.get().tools,
      persistWorkspaceAllow: (toolId) => {
        const s = d.settings.get();
        if (!s.tools.workspaceAllow.includes(toolId)) d.updateSettings({ tools: { ...s.tools, workspaceAllow: [...s.tools.workspaceAllow, toolId] } });
      },
      prompts: d.prompts,
      checker: summarizer,
      writeGuard: d.planRuns ? planWriteGuard(d.planRuns) : undefined,
    });
    d.planRuns?.onChange((c) => this.planChanged(c));
    this.memory = new MemoryService({
      store: d.memoryStore,
      embedder: () => d.router.embedder(),
      chat: summarizer,
      prompts: d.prompts,
      clock: d.clock,
      log: d.log,
      status: d.status,
    });
    this.compactor = new SessionCompactor({ prompts: d.prompts, summarizer });
    this.engine = new RlmEngine({
      prompts: d.prompts,
      kernels: d.kernels,
      executor: this.executor,
      tools: () => d.tools.list(),
      agentModel: () => d.router.chat("agent"),
      summarizer,
      snapshots: d.snapshots,
      log: d.log,
      status: d.status,
    });
  }

  scope(chatId: string): MemoryScope {
    return { userId: this.d.settings.get().userId, sessionId: chatId, workspaceId: this.d.workspace.root() };
  }

  // ---------- chats ----------

  /** Chats of the open project folder only. */
  listChats(): Promise<ChatSummary[]> {
    return this.d.conversations.listChats(this.d.workspace.root());
  }

  createChat(title: string): Promise<ChatSummary> {
    return this.d.conversations.createChat(title, this.d.workspace.root());
  }

  /** Kernels of chats that are not running keep the old project's files and variables; a folder switch ends them. */
  async workspaceChanged(): Promise<void> {
    await this.engine.shutdownIdleKernels((chatId) => this.runner.isActive(chatId));
  }

  /** Refuses a chat that belongs to a different project folder. */
  private async requireChat(chatId: string): Promise<ChatSummary> {
    const chat = await this.d.conversations.getChat(chatId);
    if (!chat) throw new Error("chat not found");
    const root = this.d.workspace.root();
    if (chat.workspaceId && root && chat.workspaceId !== root) throw new Error(`That chat belongs to another project (${chat.workspaceId}). Open that folder to use it.`);
    return chat;
  }

  async renameChat(chatId: string, title: string): Promise<void> {
    await this.requireChat(chatId);
    await this.d.conversations.renameChat(chatId, title);
  }

  async deleteChat(chatId: string): Promise<void> {
    await this.requireChat(chatId);
    const active = this.runner.activeTurn(chatId);
    if (active) this.runner.stop(active);
    const pending = this.runningTurns.get(chatId);
    if (pending) await Promise.race([pending.catch(() => undefined), new Promise<void>((r) => setTimeout(r, 3000))]);
    this.disarm(chatId);
    await this.d.boards?.drop(chatId);
    if (this.d.planRuns) {
      const run = await this.d.planRuns.activeRun(chatId);
      if (run) await this.d.planRuns.finishRun(run.id, "cancelled");
      await this.d.planRuns.dropChatPlan(chatId);
    }
    await this.engine.dropChat(chatId);
    await this.d.memoryStore.deleteAll({ user_id: this.d.settings.get().userId, memory_type: "short_term", session_id: chatId });
    await this.d.conversations.deleteChat(chatId);
  }

  async messages(chatId: string): Promise<StoredMessage[]> {
    await this.requireChat(chatId);
    const turns = await this.d.conversations.getTurns(chatId);
    const out: StoredMessage[] = [];
    for (const t of turns) {
      out.push({ id: `${t.id}:u`, chatId, turnId: t.id, role: "user", text: t.userText, createdAt: t.createdAt, status: "done", origin: t.meta.origin ?? "user", mode: t.meta.mode, planBuild: t.meta.planBuild });
      // Finished turns: text only. Replaying stored tool/edit/cell events (often multi‑MB file
      // diffs) has OOMed the Electron renderer the moment the user clicks a chat.
      let events: TurnEvent[] = [];
      if (t.status === "running") {
        const raw = this.runner.bufferedEvents(t.id);
        events = raw.length > 200 ? raw.slice(-200) : raw;
      }
      out.push({ id: `${t.id}:a`, chatId, turnId: t.id, role: "assistant", text: t.assistantText, createdAt: t.createdAt, status: t.status, events, feedback: t.meta.feedback ?? null, mode: t.meta.mode });
    }
    return out;
  }

  /** A markdown transcript and a JSON backup. Both stay inside the open project. */
  async exportChat(chatId: string): Promise<{ title: string; markdown: string; backup: string }> {
    const chat = await this.requireChat(chatId);
    const msgs = await this.messages(chatId);
    const lines = [`# ${chat.title}`, "", `Project: ${chat.workspaceId ?? "(no folder)"}`, ""];
    for (const m of msgs) {
      lines.push(`## ${m.role === "user" ? "You" : "Agent"}`, "", m.text || "(no text)", "");
    }
    const backup = {
      id: chat.id,
      title: chat.title,
      workspaceId: chat.workspaceId,
      exportedAt: this.d.clock.now(),
      messages: msgs.map((m) => ({ role: m.role, text: m.text, status: m.status, createdAt: m.createdAt })),
    };
    return { title: chat.title, markdown: lines.join("\n"), backup: JSON.stringify(backup, null, 2) };
  }

  async checkpoint(chatId: string): Promise<{ summary: string; throughIdx: number } | null> {
    return latestCheckpoint(await this.d.conversations.getTurns(chatId));
  }

  // ---------- turns ----------

  async send(args: { chatId: string; text: string; editorContext: EditorContextInput; toolGroups?: string[]; origin?: "user" | "wakeup"; mode?: AgentMode; planBuild?: { path: string; name?: string }; skills?: string[] }): Promise<{ turnId: string }> {
    if (this.runner.isActive(args.chatId)) throw new Error("A turn is already running in this chat. Stop it first.");
    const chat = await this.d.conversations.getChat(args.chatId);
    if (!chat) throw new Error("This chat no longer exists.");
    const root = this.d.workspace.root();
    if (chat.workspaceId && chat.workspaceId !== root) throw new Error(`This chat belongs to the project ${chat.workspaceId}. Open that folder to continue it.`);
    if (!chat.workspaceId && root) await this.d.conversations.setChatWorkspace(chat.id, root);
    const prior = await this.d.conversations.getTurns(args.chatId);
    const turn = await this.d.conversations.appendTurn({
      id: newId("turn"),
      chatId: args.chatId,
      userText: args.text,
      assistantText: "",
      status: "running",
      createdAt: this.d.clock.now(),
      meta: { mode: parseMode(args.mode), ...(args.origin === "wakeup" ? { origin: "wakeup" as const } : {}), ...(args.planBuild ? { planBuild: args.planBuild } : {}) },
    });
    const { signal, emit } = this.runner.begin(args.chatId, turn.id);
    const runPromise = this.runTurn(turn, prior, args, signal, emit)
      .catch((e) => this.d.log.error("turn crashed", e instanceof Error ? e.message : String(e)))
      .finally(() => {
        if (this.runningTurns.get(args.chatId) === runPromise) this.runningTurns.delete(args.chatId);
      });
    this.runningTurns.set(args.chatId, runPromise);
    if (prior.length === 0) void this.d.conversations.renameChat(args.chatId, clipChars(args.text.split("\n")[0] ?? "New chat", 60).replace(/\n\[truncated.*$/, "…"));
    return { turnId: turn.id };
  }

  stop(turnId: string): boolean {
    return this.runner.stop(turnId);
  }

  // ---------- scheduled wake-ups ----------

  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private schedulerOn = false;

  /** Arms a timer for every pending wake-up, including ones that fell due while the IDE was closed. */
  async startScheduler(): Promise<void> {
    const boards = this.d.boards;
    if (!boards || this.schedulerOn) return;
    this.schedulerOn = true;
    boards.onChange((b) => this.arm(b));
    for (const b of await boards.pending()) this.arm(b);
  }

  stopScheduler(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.schedulerOn = false;
  }

  async board(chatId: string): Promise<TaskBoard | null> {
    return this.d.boards ? this.d.boards.get(chatId) : null;
  }

  async cancelWakeup(chatId: string): Promise<void> {
    await this.d.boards?.cancelWakeup(chatId);
  }

  private disarm(chatId: string): void {
    const t = this.timers.get(chatId);
    if (t) clearTimeout(t);
    this.timers.delete(chatId);
  }

  private arm(b: TaskBoard, delayMs?: number): void {
    this.disarm(b.chatId);
    if (!this.schedulerOn || !b.wakeup) return;
    const ms = delayMs ?? Math.max(0, b.wakeup.at - this.d.clock.now());
    const t = setTimeout(() => void this.fire(b.chatId).catch((e) => this.d.log.error("wake-up failed", String(e))), Math.min(ms, 2 ** 31 - 1));
    this.timers.set(b.chatId, t);
  }

  private async fire(chatId: string): Promise<void> {
    this.timers.delete(chatId);
    const boards = this.d.boards!;
    const b = await boards.get(chatId);
    const now = this.d.clock.now();
    if (!b.wakeup) return;
    if (b.wakeup.at > now + 1000) return this.arm(b);
    if (this.runner.isActive(chatId)) return this.arm(b, 15000);
    const chat = await this.d.conversations.getChat(chatId);
    if (!chat) {
      await boards.drop(chatId);
      return;
    }
    const root = this.d.workspace.root();
    const wanted = chat.workspaceId ?? b.wakeup.workspace;
    if (!root || (wanted && root !== wanted)) {
      this.d.log.info(`wake-up for chat ${chatId} waits for workspace ${wanted ?? "(any)"}`);
      return this.arm(b, root ? 60000 : 10000);
    }
    const limit = this.d.settings.get().rlm.maxAutoWakeups;
    if (b.autoWakeups >= limit) {
      await boards.cancelWakeup(chatId);
      await boards.log(chatId, `wake-up not started: ${limit} wake-ups in a row without a message from the user`);
      return;
    }
    const { board, fired } = await boards.takeWakeup(chatId);
    if (!fired) return;
    const lateMin = Math.round((now - fired.at) / 60000);
    const text = render(this.d.prompts.get("rlm/wakeup.md"), {
      reason: fired.reason,
      scheduled: new Date(fired.scheduledAt).toString(),
      now: new Date(now).toString(),
      timing: lateMin >= 2 ? `${lateMin} minutes later than planned (the IDE was closed or busy)` : "on time",
      count: String(board.autoWakeups),
    }).trim();
    try {
      await this.send({ chatId, text, editorContext: {}, origin: "wakeup" });
    } catch (e) {
      await boards.log(chatId, `wake-up could not start a turn: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Schedules a wake-up when the board still has open steps and none is pending; returns its delay in seconds.
   * A turn that ran out of steps without any board is unfinished by definition, so the request becomes the open step. */
  private async continueAfterStepLimit(chatId: string, maxSteps: number, request: string, lastText: string): Promise<number | null> {
    const boards = this.d.boards!;
    let b = await boards.get(chatId);
    if (b.wakeup || b.autoWakeups >= this.d.settings.get().rlm.maxAutoWakeups) return null;
    if (!b.steps.length) {
      b = await boards.plan(chatId, clipChars(request.trim(), 300) || "Finish the request", ["Finish the request (replace this placeholder with a real plan via task.plan)"]);
      if (lastText.trim()) b = await boards.log(chatId, `last status before the step limit: ${clipChars(lastText.trim(), 400)}`);
    }
    const open = b.steps.filter((x) => x.status === "todo" || x.status === "doing");
    if (!open.length || b.wakeup) return null;
    const delay = this.d.settings.get().rlm.wakeupMinSec;
    const next = b.steps.findIndex((x) => x.status === "todo" || x.status === "doing");
    await boards.scheduleWakeup(chatId, delay, `The previous turn used its whole budget of ${maxSteps} steps before the plan was finished. Check running processes and their logs, update the board, then continue with step ${next}: ${open[0]!.text}`);
    await boards.log(chatId, `turn stopped at the ${maxSteps}-step limit with ${open.length} open steps; continuation scheduled`);
    return delay;
  }

  private async runTurn(
    turn: StoredTurn,
    prior: StoredTurn[],
    args: { chatId: string; text: string; editorContext: EditorContextInput; toolGroups?: string[]; origin?: "user" | "wakeup"; mode?: AgentMode; planBuild?: { path: string; name?: string }; skills?: string[] },
    signal: AbortSignal,
    emit: (e: TurnEventBody) => void,
  ): Promise<void> {
    const s = this.d.settings.get();
    const modelId = this.d.router.modelIdFor("agent");
    const wakeup = args.origin === "wakeup";
    const mode = parseMode(args.mode);
    const meta: StoredTurn["meta"] = { model: modelId, mode, ...(wakeup ? { origin: "wakeup" as const } : {}), ...(args.planBuild ? { planBuild: args.planBuild } : {}) };
    let partial = "";
    const capture = (e: TurnEventBody) => {
      if (e.type === "text_delta") partial += e.text;
      // A sub-agent that ended hands back whatever it still holds (todo claims and file leases).
      if (e.type === "subagent_done" && this.d.planRuns) void this.d.planRuns.releaseAgent(args.chatId, e.agentId).catch((err) => this.d.log.warn("release failed", String(err)));
      emit(e);
    };
    let endState: Exclude<PlanRunStatus, "running"> = "done";
    this.executor.beginToolTurn(turn.id);
    try {
      emit({ type: "turn_started", chatId: args.chatId, userText: args.text, model: modelId, origin: wakeup ? "wakeup" : "user", mode, ...(args.planBuild ? { planBuild: args.planBuild } : {}) });
      const root = this.d.workspace.root();
      if (!root) throw new Error("Open a folder first: the agent works inside a workspace.");
      const boards = this.d.boards;
      if (boards) {
        boards.setTurnContext(args.chatId, { request: wakeup ? null : args.text, workspace: root });
        if (!wakeup) await boards.noteUserTurn(args.chatId);
      }

      // 1. model limits
      const limits = await this.d.catalog.limits(modelId);
      if (!limits.contextLength) throw new Error(`The context length of model '${modelId}' is unknown. Set it in Settings → Models before sending.`);
      const agent = await this.d.router.chat("agent");
      const modelLimits = narrowLimits({ contextLength: limits.contextLength, maxOutputTokens: limits.maxOutputTokens ?? Math.floor(limits.contextLength / 4) }, agent.activeLimits?.());

      // 2. session workspace + session compaction
      const cp0 = latestCheckpoint(prior);
      const verbatim = verbatimTurns(prior, cp0);
      emit({ type: "status", text: "Preparing context" });
      const userText = await this.expandMentions(args.text, args.editorContext.mentions ?? []);
      const comp = await this.compactor.maybeCompact({ limits: modelLimits, settings: s.compact, checkpoint: cp0, verbatim, newUserText: userText, signal });
      if (comp.compacted && comp.checkpoint) {
        meta.selfCompact = { summary: comp.checkpoint.summary, compactedBy: "session", throughIdx: comp.checkpoint.throughIdx };
        await this.d.conversations.updateTurn(turn.id, { meta });
        emit({ type: "compaction", checkpoint: { summary: comp.checkpoint.summary, foldedTurns: comp.foldedTurns, keptTurns: comp.kept.length, compactedBy: "session" } });
      }
      // 3. preflight blocks
      const scope = this.scope(args.chatId);
      const recall = await this.memory.recall(userText, scope, s.memory);
      emit({ type: "memory_recalled", items: recall.items, offline: recall.offline });
      const pinned = await this.pinnedBlock(args.chatId, args.text, prior.length === 0);
      const editor = await this.editorBlock(args.editorContext);

      // 4. tool selection
      const run = mode === "agent" ? await this.d.planRuns?.activeRun(args.chatId).catch(() => null) : null;
      const policy = resolveToolPolicy(mode, this.d.tools.list(), args.toolGroups, { planRun: !!run });
      const { toolIds, subagentToolIds } = policy;
      const modeText = await this.modeBlock(mode, args.chatId, run ?? null, args.planBuild);

      // 5. engine
      const conversationText = () => [...verbatim.map((t) => `User: ${t.userText}\nAssistant: ${t.assistantText}`), `User: ${args.text}`].join("\n\n");
      const out = await this.engine.runTurn({
        chatId: args.chatId,
        turnId: turn.id,
        turnIdx: turn.idx,
        userText,
        verbatim: comp.kept,
        checkpoint: comp.checkpoint,
        blocks: {
          memory: recall.block,
          pinned,
          editor,
          clock: new Date(this.d.clock.now()).toString(),
          mode: modeText,
          persona: s.persona,
          skills: this.d.skillsBlock?.({ shell: toolIds.has("shell.run"), names: (args.skills ?? []).slice(0, 8) })
            ?? s.skills
              .filter((sk) => sk.enabled && sk.body.trim())
              .map((sk) => `### /${sk.name}\n${sk.description}\n${sk.body}`)
              .join("\n\n"),
        },
        limits: modelLimits,
        rlm: s.rlm,
        compact: s.compact,
        toolIds,
        subagentToolIds,
        allowSpawn: policy.spawn,
        workspaceRoot: root,
        signal,
        emit: capture,
        taskBlock: boards && toolIds.has("task.plan") ? () => boards.render(args.chatId) : undefined,
        toolScope: (agentPath) => ({
          turnId: turn.id,
          chatId: args.chatId,
          mode: agentPath.length ? "agent" : mode,
          ctx: { workspaceRoot: root, turnId: turn.id, chatId: args.chatId, agentId: agentPath[agentPath.length - 1] ?? "main", signal },
          conversation: conversationText,
          onCall: (call) => emit({ type: "tool_call", call, agentPath }),
          onResult: (callId, r) => emit({ type: "tool_result", callId, ok: r.ok, result: r.ok ? clipResult(r.result) : r.error, durationMs: r.durationMs, deduped: r.deduped }),
          onEditApplied: (edit) => {
            void this.d.edits.record({ ...edit, turnId: turn.id, createdAt: this.d.clock.now() });
            emit({ type: "pending_edit", editId: edit.editId, path: edit.path, before: edit.before, after: edit.after });
          },
        }),
      });

      // 6. a planned job that ran out of steps carries on by itself instead of waiting for "continue"
      // Only an Agent turn continues by itself: a wake-up always starts in Agent mode with every tool.
      if (boards && mode === "agent" && out.stoppedAtLimit && !signal.aborted) {
        const delay = await this.continueAfterStepLimit(args.chatId, s.rlm.maxSteps, args.text, out.stoppedAtLimit.lastText);
        if (delay !== null)
          out.finalText = `${out.stoppedAtLimit.lastText}\n\n(Stopped after ${s.rlm.maxSteps} steps with open steps on the task board; the IDE continues in ${delay} s. Cancel the wake-up on the task card to stop.)`.trim();
      }

      // 7. persist. A plan run outlives the turn only while a wake-up is pending to continue it.
      await this.endRun(args.chatId, signal.aborted ? "cancelled" : "done", emit);
      meta.workLog = out.workLog;
      await this.d.conversations.updateTurn(turn.id, { assistantText: out.finalText, status: "done", meta, events: this.runner.bufferedEvents(turn.id) }).catch(() => undefined);
      emit({ type: "turn_done", finalText: out.finalText, usage: out.usage });
      // Facts are learned only from what the user wrote, never from the IDE's own wake-up messages.
      void this.memory
        .saveTurn(scope, s.memory, args.text, out.finalText)
        .then(() => (wakeup ? undefined : this.memory.learnFacts(scope, s.memory, args.text, out.finalText)))
        .catch(() => undefined);
    } catch (e) {
      const aborted = signal.aborted || (e instanceof Error && e.name === "AbortError");
      endState = aborted ? "cancelled" : "error";
      await this.endRun(args.chatId, endState, emit).catch(() => undefined);
      if (aborted) {
        emit({ type: "turn_cancelled", partialText: partial });
        await this.d.conversations.updateTurn(turn.id, { assistantText: partial, status: "cancelled", meta, events: this.runner.bufferedEvents(turn.id) }).catch(() => undefined);
      } else {
        const message = e instanceof Error ? e.message : String(e);
        this.d.log.error("turn failed", message);
        emit({ type: "turn_error", message });
        await this.d.conversations.updateTurn(turn.id, { assistantText: partial, status: "error", meta, events: this.runner.bufferedEvents(turn.id) }).catch(() => undefined);
      }
    } finally {
      this.executor.endToolTurn(turn.id);
      this.d.status.kernel("idle");
    }
  }

  /** Ends the chat's plan run unless a wake-up is pending to continue it. Safe to call when no run exists. */
  private async endRun(chatId: string, status: Exclude<PlanRunStatus, "running">, emit: (e: TurnEventBody) => void): Promise<void> {
    const store = this.d.planRuns;
    if (!store) return;
    const run = await store.activeRun(chatId);
    if (!run) return;
    if (status === "done" && (await this.d.boards?.get(chatId).catch(() => null))?.wakeup) return;
    await store.finishRun(run.id, status);
    emit({ type: "plan_run", path: run.path, runId: run.id, status });
  }

  /** A todo changed in the database: the plan file header follows and the UI hears about it. */
  private planChanged(c: PlanTodoChange): void {
    const turnId = this.runner.activeTurn(c.chatId);
    if (turnId) this.runner.emit(turnId, { type: "plan_todo", path: c.path, runId: c.runId, todoId: c.todo.id, status: c.todo.status, agentId: c.todo.agentId });
    const root = c.workspaceId ?? this.d.workspace.root();
    if (root) void this.d.planFiles?.setStatuses(root, c.path, [{ id: c.todo.id, status: c.todo.status }]).catch((e) => this.d.log.warn("plan header update failed", String(e)));
  }

  /** Instructions of the mode, rendered into the system prompt of every model call of the turn. */
  private async modeBlock(mode: AgentMode, chatId: string, run: PlanRun | null = null, planBuild?: { path: string; name?: string }): Promise<string> {
    if (mode === "agent" && run) {
      const rows = run.todos.map((t) => `- [${t.status}] ${t.id}: ${t.content}${t.agentId && t.status === "in_progress" ? ` (held by ${t.agentId})` : ""}`).join("\n");
      return render(this.d.prompts.get("modes/build_run.md"), { plan_path: run.path, todos: rows || "(no todos)" }).trim();
    }
    if (mode === "agent" && planBuild) {
      return render(this.d.prompts.get("modes/build_plain.md"), { plan_path: planBuild.path }).trim();
    }
    if (mode === "agent") return "";
    if (mode === "plan") {
      const plan = await this.d.plans?.get(chatId).catch(() => null);
      return render(this.d.prompts.get(plan ? "modes/plan_revise.md" : "modes/plan.md"), { plan_path: plan?.path ?? "" }).trim();
    }
    return render(this.d.prompts.get(`modes/${mode}.md`), { debug_log: `.RLMcode/debug/${chatId}.log` }).trim();
  }

  /** Build: an Agent turn that implements the chat's plan. The file is read from disk when the turn starts, so edits the user made in the editor count. */
  async buildPlan(chatId: string, planPath?: string): Promise<{ turnId: string }> {
    const plan = await this.d.plans?.get(chatId).catch(() => null);
    const path = planPath ?? plan?.path;
    if (!path) throw new Error("This chat has no plan yet. Ask in Plan mode first.");
    const store = this.d.planRuns;
    const raw = await this.d.readMention(path);
    const doc = parsePlan(raw);
    const name = planTitle(doc, path);
    const previous = store ? await store.latestRun(chatId) : null;
    const intent = planBuildIntent({
      name,
      path,
      doc,
      previous: previous ? { path: previous.path, status: previous.status, fingerprint: previous.fingerprint } : null,
    });
    const planBuild = { path, name };
    if (!store) return this.send({ chatId, text: intent.text, editorContext: { mentions: [path] }, mode: "agent", planBuild });
    if (this.building.has(chatId) || this.runner.isActive(chatId)) throw new Error("A turn is already running in this chat. Stop it first.");
    this.building.add(chatId);
    let started: PlanRun | null = null;
    try {
      // The file on disk is the source of truth. Continue keeps finished steps; a changed plan starts them over.
      if (doc.todos.length) {
        started = await store.startRun({
          chatId,
          workspaceId: this.d.workspace.root(),
          path,
          todos: doc.todos,
          fingerprint: planFingerprint(doc),
          fresh: intent.fresh,
        });
      }
      return await this.send({ chatId, text: intent.text, editorContext: { mentions: [path] }, mode: "agent", planBuild });
    } catch (e) {
      if (started) await store.finishRun(started.id, "error").catch(() => undefined);
      throw e;
    } finally {
      this.building.delete(chatId);
    }
  }

  private readonly building = new Set<string>();
  private readonly runningTurns = new Map<string, Promise<void>>();

  private async expandMentions(text: string, mentions: string[]): Promise<string> {
    if (!mentions.length) return text;
    const parts: string[] = [text];
    for (const m of mentions.slice(0, 8)) {
      try {
        const body = await this.d.readMention(m);
        parts.push(`\n[attached file: ${m}]\n\`\`\`\n${clipChars(body, 20000)}\n\`\`\``);
      } catch (e) {
        parts.push(`\n[attached file: ${m} could not be read: ${String(e)}]`);
      }
    }
    return parts.join("\n");
  }

  /** Pinned facts are deterministic: the first message of a chat seeds the goal; users edit the rest. */
  private async pinnedBlock(chatId: string, text: string, firstTurn: boolean): Promise<string> {
    let facts = await this.d.pinned.list(chatId);
    if (firstTurn && !facts.some((f) => f.kind === "goal")) {
      await this.d.pinned.upsert({ chatId, kind: "goal", text: clipChars(text.trim(), 400) });
      facts = await this.d.pinned.list(chatId);
    }
    if (!facts.length) return "";
    const label = { goal: "Goal", constraint: "Constraint", decision: "Decision" } as const;
    return facts.map((f) => `- ${label[f.kind]}: ${f.text}`).join("\n");
  }

  private async editorBlock(ctx: EditorContextInput): Promise<string> {
    const git = await this.d.workspace.gitSummary().catch(() => "");
    return render(this.d.prompts.get("editor_context.md"), {
      workspace: this.d.workspace.root() ?? "(none)",
      active_file: ctx.activeFile ?? "(none)",
      open_files: (ctx.openFiles ?? []).slice(0, 12).join(", ") || "(none)",
      selection: ctx.selection ? clipChars(ctx.selection, 4000) : "(none)",
      git: git || "(not a git repository)",
    }).trim();
  }
}

function clipResult(r: unknown): unknown {
  const s = typeof r === "string" ? r : JSON.stringify(r);
  if (s && s.length > 4000) return clipChars(s, 4000);
  return r;
}
