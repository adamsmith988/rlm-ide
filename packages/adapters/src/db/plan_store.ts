import { randomUUID } from "node:crypto";
import type { PlanDecision, PlanTodo, PlanTodoStatus } from "@rlm/contracts";
import {
  findLeaseConflict,
  leaseCovers,
  leasesOverlap,
  normalizeLeasePath,
  type ChatPlanRef,
  type HeldLease,
  type PlanOpResult,
  type PlanRun,
  type PlanRunStatus,
  type PlanRunTodo,
  type PlanStorePort,
  type PlanTodoChange,
} from "@rlm/core";
import type { Db } from "./sqlite";

type Row = Record<string, unknown>;

const MAX_CLAIM_FILES = 200;

function json(v: unknown): string {
  return JSON.stringify(v);
}

function list(v: unknown): string[] {
  try {
    const a = JSON.parse(String(v ?? "[]")) as unknown;
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
}

function sameWorkspace(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = a ? normalizeLeasePath(a) : "";
  const nb = b ? normalizeLeasePath(b) : "";
  return na === nb;
}

function todoOf(r: Row): PlanRunTodo {
  return {
    id: String(r.todo_id),
    content: String(r.content),
    status: String(r.status) as PlanTodoStatus,
    agentId: r.agent_id === null || r.agent_id === undefined ? null : String(r.agent_id),
    files: list(r.files),
    allowed: list(r.allowed),
    note: String(r.note ?? ""),
  };
}

/** Rejects paths that leave the project; returns them cleaned (original case kept for messages). */
function cleanFiles(raw: readonly string[]): { files: string[] } | { error: string } {
  const out: string[] = [];
  for (const f of raw) {
    const s = String(f ?? "").trim().replace(/\\/g, "/");
    if (!s) continue;
    if (/^([a-zA-Z]:|\/)/.test(s) || s.split("/").includes("..")) return { error: `'${f}' is outside the project: list files relative to the project root` };
    const n = normalizeLeasePath(s);
    if (!n) return { error: "the project root itself cannot be claimed: list the files or folders you will change" };
    if (!out.some((x) => normalizeLeasePath(x) === n)) out.push(s.replace(/^(\.\/)+/, "").replace(/\/+$/, ""));
  }
  return { files: out };
}

/** Chat→plan mapping, plan runs, todo state and file leases in SQLite. Every method that decides something
 * (claim, check, start) runs in one `BEGIN IMMEDIATE` transaction, so two chats or two agents never both win a file. */
export class SqlitePlanStore implements PlanStorePort {
  private readonly listeners = new Set<(c: PlanTodoChange) => void>();

  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  onChange(listener: (change: PlanTodoChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(changes: PlanTodoChange[]): void {
    for (const c of changes) {
      for (const l of this.listeners) {
        try {
          l(c);
        } catch {
          // a listener must not break the transaction's caller
        }
      }
    }
  }

  private tx<T>(fn: () => T): T {
    const raw = this.db.raw;
    raw.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      raw.exec("COMMIT");
      return r;
    } catch (e) {
      raw.exec("ROLLBACK");
      throw e;
    }
  }

  private all(sql: string, ...p: Array<string | number | null>): Row[] {
    return this.db.raw.prepare(sql).all(...p) as Row[];
  }

  private one(sql: string, ...p: Array<string | number | null>): Row | undefined {
    return this.db.raw.prepare(sql).get(...p) as Row | undefined;
  }

  private run(sql: string, ...p: Array<string | number | null>): void {
    this.db.raw.prepare(sql).run(...p);
  }

  // ---------- chat -> plan ----------

  async getChatPlan(chatId: string): Promise<ChatPlanRef | null> {
    const r = this.one("SELECT path, ready FROM chat_plans WHERE chat_id = ?", chatId);
    return r ? { path: String(r.path), ready: Number(r.ready) === 1 } : null;
  }

  async setChatPlan(chatId: string, plan: ChatPlanRef): Promise<void> {
    this.run(
      `INSERT INTO chat_plans (chat_id, workspace_id, path, ready, updated_at)
       VALUES (?, (SELECT workspace_id FROM chats WHERE id = ?), ?, ?, ?)
       ON CONFLICT(chat_id) DO UPDATE SET path = excluded.path, ready = excluded.ready, updated_at = excluded.updated_at`,
      chatId,
      chatId,
      plan.path,
      plan.ready ? 1 : 0,
      this.now(),
    );
  }

  async dropChatPlan(chatId: string): Promise<void> {
    this.tx(() => {
      this.run("DELETE FROM chat_plans WHERE chat_id = ?", chatId);
      this.run("DELETE FROM plan_decisions_pending WHERE chat_id = ?", chatId);
    });
  }

  /** One-time import of the old `chat-plans.json` mapping. Chats that no longer exist are skipped. Returns the count imported. */
  importLegacy(map: Record<string, ChatPlanRef>): number {
    let n = 0;
    this.tx(() => {
      for (const [chatId, plan] of Object.entries(map)) {
        if (!plan || typeof plan.path !== "string" || !plan.path) continue;
        const exists = this.one("SELECT 1 AS x FROM chats WHERE id = ?", chatId);
        if (!exists) continue;
        const had = this.one("SELECT 1 AS x FROM chat_plans WHERE chat_id = ?", chatId);
        if (had) continue;
        this.run(
          "INSERT INTO chat_plans (chat_id, workspace_id, path, ready, updated_at) VALUES (?, (SELECT workspace_id FROM chats WHERE id = ?), ?, ?, ?)",
          chatId,
          chatId,
          plan.path,
          plan.ready ? 1 : 0,
          this.now(),
        );
        n++;
      }
    });
    return n;
  }

  // ---------- answers waiting for the plan file ----------

  async addDecisions(chatId: string, decisions: PlanDecision[]): Promise<void> {
    if (!decisions.length) return;
    this.tx(() => {
      for (const d of decisions) this.run("INSERT INTO plan_decisions_pending (chat_id, question, answer, created_at) VALUES (?, ?, ?, ?)", chatId, d.question, d.answer, this.now());
    });
  }

  async takeDecisions(chatId: string): Promise<PlanDecision[]> {
    return this.tx(() => {
      const rows = this.all("SELECT question, answer FROM plan_decisions_pending WHERE chat_id = ? ORDER BY id", chatId);
      this.run("DELETE FROM plan_decisions_pending WHERE chat_id = ?", chatId);
      return rows.map((r) => ({ question: String(r.question), answer: String(r.answer) }));
    });
  }

  // ---------- runs ----------

  private loadRun(runRow: Row | undefined): PlanRun | null {
    if (!runRow) return null;
    const todos = this.all("SELECT * FROM plan_run_todos WHERE run_id = ? ORDER BY position", String(runRow.id)).map(todoOf);
    return {
      id: String(runRow.id),
      chatId: String(runRow.chat_id),
      workspaceId: runRow.workspace_id === null ? null : String(runRow.workspace_id),
      path: String(runRow.path),
      fingerprint: runRow.fingerprint == null ? "" : String(runRow.fingerprint),
      status: String(runRow.status) as PlanRunStatus,
      startedAt: Number(runRow.started_at),
      endedAt: runRow.ended_at === null ? null : Number(runRow.ended_at),
      todos,
    };
  }

  async activeRun(chatId: string): Promise<PlanRun | null> {
    return this.loadRun(this.one("SELECT * FROM plan_runs WHERE chat_id = ? AND status = 'running'", chatId));
  }

  async latestRun(chatId: string): Promise<PlanRun | null> {
    return this.loadRun(this.one("SELECT * FROM plan_runs WHERE chat_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1", chatId));
  }

  private change(run: Row, todo: PlanRunTodo): PlanTodoChange {
    return { runId: String(run.id), chatId: String(run.chat_id), workspaceId: run.workspace_id === null ? null : String(run.workspace_id), path: String(run.path), todo };
  }

  /** In-progress todos of a run go back to pending, their leases are gone. */
  private resetInProgress(run: Row): PlanTodoChange[] {
    const rows = this.all("SELECT * FROM plan_run_todos WHERE run_id = ? AND status = 'in_progress'", String(run.id));
    const t = this.now();
    this.run("UPDATE plan_run_todos SET status = 'pending', agent_id = NULL, files = '[]', updated_at = ? WHERE run_id = ? AND status = 'in_progress'", t, String(run.id));
    return rows.map((r) => this.change(run, { ...todoOf(r), status: "pending", agentId: null, files: [] }));
  }

  async startRun(input: { chatId: string; workspaceId: string | null; path: string; todos: PlanTodo[]; fingerprint?: string; fresh?: boolean }): Promise<PlanRun> {
    const changes: PlanTodoChange[] = [];
    const id = `run-${randomUUID()}`;
    this.tx(() => {
      const old = this.one("SELECT * FROM plan_runs WHERE chat_id = ? AND status = 'running'", input.chatId);
      if (old) {
        changes.push(...this.resetInProgress(old));
        this.run("UPDATE plan_runs SET status = 'cancelled', ended_at = ? WHERE id = ?", this.now(), String(old.id));
      }
      const ws = input.workspaceId ?? (this.one("SELECT workspace_id AS w FROM chats WHERE id = ?", input.chatId)?.w as string | null | undefined) ?? null;
      this.run(
        "INSERT INTO plan_runs (id, chat_id, workspace_id, path, status, started_at, fingerprint) VALUES (?, ?, ?, ?, 'running', ?, ?)",
        id,
        input.chatId,
        ws,
        input.path,
        this.now(),
        input.fingerprint ?? "",
      );
      const run = this.one("SELECT * FROM plan_runs WHERE id = ?", id)!;
      input.todos.forEach((t, i) => {
        // A rebuild starts every step over. Otherwise only finished steps survive; a step that was in progress is not held by anyone now.
        const status: PlanTodoStatus = input.fresh ? "pending" : t.status === "completed" || t.status === "cancelled" ? t.status : "pending";
        this.run(
          "INSERT INTO plan_run_todos (run_id, todo_id, position, content, status, agent_id, files, allowed, note, updated_at) VALUES (?, ?, ?, ?, ?, NULL, '[]', ?, '', ?)",
          id,
          t.id,
          i,
          t.content,
          status,
          json(t.files ?? []),
          this.now(),
        );
        if (status !== t.status) changes.push(this.change(run, { id: t.id, content: t.content, status, agentId: null, files: [], allowed: t.files ?? [], note: "" }));
      });
    });
    this.emit(changes);
    return (await this.activeRun(input.chatId))!;
  }

  async finishRun(runId: string, status: Exclude<PlanRunStatus, "running">): Promise<void> {
    const changes: PlanTodoChange[] = [];
    this.tx(() => {
      const run = this.one("SELECT * FROM plan_runs WHERE id = ?", runId);
      if (!run || String(run.status) !== "running") return;
      changes.push(...this.resetInProgress(run));
      this.run("UPDATE plan_runs SET status = ?, ended_at = ? WHERE id = ?", status, this.now(), runId);
    });
    this.emit(changes);
  }

  async cancelStale(): Promise<number> {
    const changes: PlanTodoChange[] = [];
    let n = 0;
    this.tx(() => {
      for (const run of this.all("SELECT * FROM plan_runs WHERE status = 'running'")) {
        changes.push(...this.resetInProgress(run));
        this.run("UPDATE plan_runs SET status = 'cancelled', ended_at = ? WHERE id = ?", this.now(), String(run.id));
        n++;
      }
    });
    this.emit(changes);
    return n;
  }

  // ---------- claims ----------

  /** Leases held now by in-progress todos of running runs in `workspace`. */
  private heldLeases(workspace: string | null): Array<HeldLease & { chatId: string; runPath: string }> {
    const rows = this.all(
      `SELECT t.todo_id, t.agent_id, t.files, r.chat_id, r.workspace_id, r.path AS run_path
       FROM plan_run_todos t JOIN plan_runs r ON r.id = t.run_id
       WHERE r.status = 'running' AND t.status = 'in_progress'`,
    );
    return rows
      .filter((r) => sameWorkspace(r.workspace_id as string | null, workspace))
      .map((r) => ({
        owner: `${String(r.chat_id)}/${String(r.agent_id)}`,
        label: `todo '${String(r.todo_id)}' (chat ${String(r.chat_id)}, agent ${String(r.agent_id)})`,
        files: list(r.files),
        chatId: String(r.chat_id),
        runPath: String(r.run_path),
      }));
  }

  async claim(input: { chatId: string; todoId: string; agentId: string; files: string[] }): Promise<PlanOpResult> {
    const changed: PlanTodoChange[] = [];
    const res = this.tx((): PlanOpResult => {
      const run = this.one("SELECT * FROM plan_runs WHERE chat_id = ? AND status = 'running'", input.chatId);
      if (!run) return { ok: false, error: "there is no active plan run in this chat: plan.claim works only while a plan is being built" };
      const row = this.one("SELECT * FROM plan_run_todos WHERE run_id = ? AND todo_id = ?", String(run.id), input.todoId);
      if (!row) {
        const ids = this.all("SELECT todo_id FROM plan_run_todos WHERE run_id = ? ORDER BY position", String(run.id)).map((r) => String(r.todo_id));
        return { ok: false, error: `unknown todo id '${input.todoId}'. Todo ids of this plan: ${ids.join(", ") || "(none)"}` };
      }
      const todo = todoOf(row);
      if (todo.status === "completed") return { ok: false, error: `todo '${todo.id}' is already completed` };
      if (todo.status === "cancelled") return { ok: false, error: `todo '${todo.id}' is cancelled` };
      if (todo.status === "in_progress" && todo.agentId !== input.agentId) {
        return { ok: false, error: `todo '${todo.id}' is already held by agent ${todo.agentId}`, retry: false };
      }
      const cleaned = cleanFiles(input.files);
      if ("error" in cleaned) return { ok: false, error: cleaned.error };
      if (!cleaned.files.length) return { ok: false, error: "list the files or folders (a folder ends with '/') this step will change" };
      if (cleaned.files.length > MAX_CLAIM_FILES) return { ok: false, error: `claim at most ${MAX_CLAIM_FILES} entries; claim a folder instead` };
      const runPath = normalizeLeasePath(String(run.path));
      for (const f of cleaned.files) {
        if (leasesOverlap(normalizeLeasePath(f), runPath)) return { ok: false, error: `'${f}' is the plan file: the host updates it, nobody edits it during a run` };
      }
      if (todo.allowed.length) {
        const outside = cleaned.files.find((f) => !leaseCovers(todo.allowed, f));
        if (outside) return { ok: false, error: `'${outside}' is outside the files this todo may change (${todo.allowed.join(", ")}). The plan lists them; change the plan to allow more` };
      }
      const held = this.heldLeases(run.workspace_id as string | null);
      const self = `${input.chatId}/${input.agentId}`;
      const conflict = findLeaseConflict(cleaned.files, held, self);
      if (conflict) {
        return { ok: false, retry: true, error: `'${conflict.requested}' overlaps '${conflict.held}', held by ${conflict.label}. Do another todo first or retry after plan.status() shows it completed` };
      }
      this.run("UPDATE plan_run_todos SET status = 'in_progress', agent_id = ?, files = ?, updated_at = ? WHERE run_id = ? AND todo_id = ?", input.agentId, json(cleaned.files), this.now(), String(run.id), todo.id);
      const next: PlanRunTodo = { ...todo, status: "in_progress", agentId: input.agentId, files: cleaned.files };
      changed.push(this.change(run, next));
      return { ok: true, value: next };
    });
    this.emit(changed);
    return res;
  }

  async complete(input: { chatId: string; todoId: string; agentId: string; outcome: "completed" | "released"; note?: string }): Promise<PlanOpResult> {
    const changed: PlanTodoChange[] = [];
    const res = this.tx((): PlanOpResult => {
      const run = this.one("SELECT * FROM plan_runs WHERE chat_id = ? AND status = 'running'", input.chatId);
      if (!run) return { ok: false, error: "there is no active plan run in this chat" };
      const row = this.one("SELECT * FROM plan_run_todos WHERE run_id = ? AND todo_id = ?", String(run.id), input.todoId);
      if (!row) return { ok: false, error: `unknown todo id '${input.todoId}'` };
      const todo = todoOf(row);
      if (todo.status !== "in_progress") return { ok: false, error: `todo '${todo.id}' is ${todo.status}: only a todo you claimed with plan.claim can be completed or released` };
      if (todo.agentId !== input.agentId && input.agentId !== "main") return { ok: false, error: `todo '${todo.id}' is held by agent ${todo.agentId}, not by you` };
      const note = (input.note ?? "").slice(0, 2000);
      const next: PlanRunTodo =
        input.outcome === "completed" ? { ...todo, status: "completed", note } : { ...todo, status: "pending", agentId: null, files: [], note };
      this.run("UPDATE plan_run_todos SET status = ?, agent_id = ?, files = ?, note = ?, updated_at = ? WHERE run_id = ? AND todo_id = ?", next.status, next.agentId, json(next.files), note, this.now(), String(run.id), todo.id);
      changed.push(this.change(run, next));
      return { ok: true, value: next };
    });
    this.emit(changed);
    return res;
  }

  async releaseAgent(chatId: string, agentId: string): Promise<PlanRunTodo[]> {
    const changes: PlanTodoChange[] = [];
    this.tx(() => {
      const run = this.one("SELECT * FROM plan_runs WHERE chat_id = ? AND status = 'running'", chatId);
      if (!run) return;
      for (const row of this.all("SELECT * FROM plan_run_todos WHERE run_id = ? AND status = 'in_progress' AND agent_id = ?", String(run.id), agentId)) {
        const next: PlanRunTodo = { ...todoOf(row), status: "pending", agentId: null, files: [], note: "the agent ended without completing this todo" };
        this.run("UPDATE plan_run_todos SET status = 'pending', agent_id = NULL, files = '[]', note = ?, updated_at = ? WHERE run_id = ? AND todo_id = ?", next.note, this.now(), String(run.id), next.id);
        changes.push(this.change(run, next));
      }
    });
    this.emit(changes);
    return changes.map((c) => c.todo);
  }

  async checkWrite(input: { chatId: string; workspaceId: string; agentId: string; paths: string[] }): Promise<string | null> {
    const running = this.all("SELECT chat_id, workspace_id, path FROM plan_runs WHERE status = 'running'").filter((r) => sameWorkspace(r.workspace_id as string | null, input.workspaceId));
    if (!running.length) return null;
    const planFiles = running.map((r) => normalizeLeasePath(String(r.path)));
    const mine = running.some((r) => String(r.chat_id) === input.chatId);
    const held = this.heldLeases(input.workspaceId);
    const self = `${input.chatId}/${input.agentId}`;
    const own = held.filter((h) => h.owner === self).flatMap((h) => [...h.files]);
    for (const p of input.paths) {
      const n = normalizeLeasePath(p);
      if (!n) continue;
      if (planFiles.includes(n)) return `'${p}' is the plan file of a running plan: the host updates its todo states, nobody edits it. Use plan.complete to finish a todo.`;
      if (mine) {
        if (leaseCovers(own, p)) continue;
        const other = findLeaseConflict([p], held, self);
        if (other) return `'${p}' is leased to ${other.label} (${other.held}). Wait for it, or do a different todo first; plan.status() shows what is free.`;
        return `'${p}' is not leased to you. During a plan run call plan.claim(todo_id, files=[...]) for the todo that changes it before writing.`;
      }
      const other = findLeaseConflict([p], held, self);
      if (other) return `'${p}' is leased to ${other.label} (${other.held}) in another chat's plan run. Wait until that run finishes or ask the user.`;
    }
    return null;
  }
}
