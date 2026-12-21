import { TERMINAL_EVENT_TYPES, type DebugWaitOutcome, type PlanAnswer, type PlanQuestion, type TurnEvent, type TurnEventBody, type ToolCallInfo } from "@rlm/contracts";
import type { ApprovalRequester } from "./tool_executor";
import { newId } from "./memory_service";

/** Upper bound on buffered events per turn. Deltas are coalesced, so this is rarely reached. */
const MAX_BUFFERED_EVENTS = 5000;
/** How long a finished turn's buffer stays available for late resubscribes. */
const FINISHED_RETENTION_MS = 10 * 60 * 1000;

interface TurnState {
  turnId: string;
  chatId: string;
  seq: number;
  events: TurnEvent[];
  done: boolean;
  abort: AbortController;
}

interface PendingApproval {
  turnId: string;
  resolve: (d: { approved: boolean; remember: "once" | "session" | "workspace" }) => void;
}

interface PendingQuestion {
  turnId: string;
  resolve: (answers: PlanAnswer[] | null) => void;
}

interface PendingWait {
  turnId: string;
  resolve: (r: { outcome: DebugWaitOutcome; note?: string }) => void;
}

/** Turns run as background tasks that outlive any UI subscription. Only `stop` cancels. */
export class TurnRunner implements ApprovalRequester {
  private readonly turns = new Map<string, TurnState>();
  private readonly activeByChat = new Map<string, string>();
  private readonly approvals = new Map<string, PendingApproval>();
  private readonly questions = new Map<string, PendingQuestion>();
  private readonly waits = new Map<string, PendingWait>();

  constructor(private readonly broadcast: (ev: TurnEvent) => void) {}

  begin(chatId: string, turnId: string): { signal: AbortSignal; emit: (e: TurnEventBody) => void } {
    const st: TurnState = { turnId, chatId, seq: -1, events: [], done: false, abort: new AbortController() };
    this.turns.set(turnId, st);
    this.activeByChat.set(chatId, turnId);
    return { signal: st.abort.signal, emit: (e) => this.emit(turnId, e) };
  }

  isActive(chatId: string): boolean {
    const id = this.activeByChat.get(chatId);
    return !!id && !this.turns.get(id)?.done;
  }

  emit(turnId: string, body: TurnEventBody): void {
    const st = this.turns.get(turnId);
    if (!st || st.done) return;
    st.seq++;
    const ev = { ...body, turnId, seq: st.seq, ts: Date.now() } as TurnEvent;
    this.buffer(st, ev);
    this.broadcast(ev);
    if (TERMINAL_EVENT_TYPES.has(body.type)) this.finish(st);
  }

  private buffer(st: TurnState, ev: TurnEvent): void {
    if (ev.type === "generation" || ev.type === "cell_draft") {
      // Progress snapshots: only the latest matters for replay.
      const i = st.events.findLastIndex((e) => e.type === ev.type);
      if (i >= 0) st.events.splice(i, 1);
      st.events.push(ev);
      return;
    }
    const last = st.events[st.events.length - 1];
    if (last && last.type === ev.type) {
      if ((ev.type === "text_delta" || ev.type === "thinking_delta") && (last.type === "text_delta" || last.type === "thinking_delta")) {
        st.events[st.events.length - 1] = { ...last, text: last.text + ev.text, seq: ev.seq, ts: ev.ts };
        return;
      }
      if (ev.type === "cell_output" && last.type === "cell_output" && last.cellId === ev.cellId && last.stream === ev.stream) {
        st.events[st.events.length - 1] = { ...last, text: last.text + ev.text, seq: ev.seq, ts: ev.ts };
        return;
      }
    }
    st.events.push(ev);
    if (st.events.length > MAX_BUFFERED_EVENTS) {
      const firstDelta = st.events.findIndex((e) => e.type === "cell_output" || e.type === "thinking_delta");
      st.events.splice(firstDelta >= 0 ? firstDelta : 1, 1);
    }
  }

  private finish(st: TurnState): void {
    st.done = true;
    if (this.activeByChat.get(st.chatId) === st.turnId) this.activeByChat.delete(st.chatId);
    for (const [id, p] of this.approvals) {
      if (p.turnId === st.turnId) {
        p.resolve({ approved: false, remember: "once" });
        this.approvals.delete(id);
      }
    }
    for (const [id, p] of this.questions) {
      if (p.turnId === st.turnId) {
        p.resolve(null);
        this.questions.delete(id);
      }
    }
    for (const [id, p] of this.waits) {
      if (p.turnId === st.turnId) {
        p.resolve({ outcome: "skipped" });
        this.waits.delete(id);
      }
    }
    setTimeout(() => this.turns.delete(st.turnId), FINISHED_RETENTION_MS).unref?.();
  }

  /** Events after `lastSeq` for a resubscribing renderer. */
  replay(turnId: string, lastSeq: number): TurnEvent[] {
    const st = this.turns.get(turnId);
    if (!st) return [];
    return st.events.filter((e) => e.seq > lastSeq);
  }

  bufferedEvents(turnId: string): TurnEvent[] {
    return this.turns.get(turnId)?.events ?? [];
  }

  activeTurn(chatId: string): string | null {
    const id = this.activeByChat.get(chatId);
    return id && !this.turns.get(id)?.done ? id : null;
  }

  stop(turnId: string): boolean {
    const st = this.turns.get(turnId);
    if (!st || st.done) return false;
    st.abort.abort();
    return true;
  }

  request(turnId: string, call: ToolCallInfo, preview: string | undefined, signal: AbortSignal) {
    const approvalId = newId("appr");
    return new Promise<{ approved: boolean; remember: "once" | "session" | "workspace" }>((resolve) => {
      const onAbort = () => {
        if (!this.approvals.has(approvalId)) return;
        this.approvals.delete(approvalId);
        this.emit(turnId, { type: "approval_resolved", approvalId, approved: false, skipped: true });
        resolve({ approved: false, remember: "once" });
      };
      if (signal.aborted) return onAbort();
      signal.addEventListener("abort", onAbort, { once: true });
      this.approvals.set(approvalId, {
        turnId,
        resolve: (d) => {
          signal.removeEventListener("abort", onAbort);
          this.emit(turnId, { type: "approval_resolved", approvalId, approved: d.approved });
          resolve(d);
        },
      });
      this.emit(turnId, { type: "approval_request", approvalId, call, preview });
    });
  }

  resolveApproval(approvalId: string, approved: boolean, remember: "once" | "session" | "workspace"): boolean {
    const p = this.approvals.get(approvalId);
    if (!p) return false;
    this.approvals.delete(approvalId);
    p.resolve({ approved, remember });
    return true;
  }

  /** Plan mode: shows a question card and waits for the user. Resolves with null when the turn stops first. */
  askQuestions(turnId: string, questions: PlanQuestion[], signal: AbortSignal): Promise<PlanAnswer[] | null> {
    const questionId = newId("pq");
    return new Promise((resolve) => {
      const onAbort = () => {
        if (!this.questions.delete(questionId)) return;
        this.emit(turnId, { type: "plan_answered", questionId, answers: [], skipped: true });
        resolve(null);
      };
      if (signal.aborted) return onAbort();
      signal.addEventListener("abort", onAbort, { once: true });
      this.questions.set(questionId, {
        turnId,
        resolve: (answers) => {
          signal.removeEventListener("abort", onAbort);
          if (answers) this.emit(turnId, { type: "plan_answered", questionId, answers });
          resolve(answers);
        },
      });
      this.emit(turnId, { type: "plan_question", questionId, questions });
    });
  }

  /** True when the pending item belongs to a turn of `chatId` (or no chat is named, as in tests). */
  private ownedBy(turnId: string, chatId?: string): boolean {
    return chatId === undefined || this.turns.get(turnId)?.chatId === chatId;
  }

  /** `chatId` binds the answer to the chat that asked: an id from another chat is refused, so two chats with open questions never mix. */
  resolveQuestion(questionId: string, answers: PlanAnswer[], chatId?: string): boolean {
    const p = this.questions.get(questionId);
    if (!p || !this.ownedBy(p.turnId, chatId)) return false;
    this.questions.delete(questionId);
    p.resolve(answers);
    return true;
  }

  /** Debug mode: pauses the turn until the user reproduced the problem (or confirmed the fix). */
  waitForUser(turnId: string, message: string, signal: AbortSignal): Promise<{ outcome: DebugWaitOutcome; note?: string }> {
    const waitId = newId("dw");
    return new Promise((resolve) => {
      const onAbort = () => {
        if (!this.waits.delete(waitId)) return;
        this.emit(turnId, { type: "debug_resumed", waitId, outcome: "skipped" });
        resolve({ outcome: "skipped" });
      };
      if (signal.aborted) return onAbort();
      signal.addEventListener("abort", onAbort, { once: true });
      this.waits.set(waitId, {
        turnId,
        resolve: (r) => {
          signal.removeEventListener("abort", onAbort);
          this.emit(turnId, { type: "debug_resumed", waitId, outcome: r.outcome, note: r.note });
          resolve(r);
        },
      });
      this.emit(turnId, { type: "debug_wait", waitId, message });
    });
  }

  resolveWait(waitId: string, outcome: DebugWaitOutcome, note?: string, chatId?: string): boolean {
    const p = this.waits.get(waitId);
    if (!p || !this.ownedBy(p.turnId, chatId)) return false;
    this.waits.delete(waitId);
    p.resolve({ outcome, note });
    return true;
  }
}
