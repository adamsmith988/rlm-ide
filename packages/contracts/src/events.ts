/** Stream events emitted by a turn. Every event carries a monotonically increasing `seq`
 * within its turn so a subscriber can resume after a renderer reload. */

export type TurnStatus = "running" | "done" | "error" | "cancelled";

export interface ToolCallInfo {
  callId: string;
  toolId: string;
  args: Record<string, unknown>;
}

export interface CheckpointInfo {
  summary: string;
  foldedTurns: number;
  keptTurns: number;
  compactedBy: "session" | "rlm" | "in_turn";
}

export interface RecalledMemory {
  id: string;
  text: string;
  memoryType: "short_term" | "long_term";
  score: number;
  /** Long-term facts: about the user (every project) or about the open project. */
  about?: "user" | "project";
}

/** How the agent works in a turn: `agent` does everything, the others narrow its tools and its instructions. */
export type AgentMode = "agent" | "plan" | "ask" | "debug" | "multitask";
export const AGENT_MODE_IDS: readonly AgentMode[] = ["agent", "plan", "ask", "debug", "multitask"];

/** One question of `plan.ask`: pick options, or write free text when `allowFreeText`. */
export interface PlanQuestion {
  id: string;
  text: string;
  options: Array<{ id: string; label: string }>;
  allowFreeText: boolean;
  /** More than one option may be picked. */
  multiple?: boolean;
}

export interface PlanAnswer {
  questionId: string;
  optionIds: string[];
  text?: string;
}

export type DebugWaitOutcome = "reproduced" | "fixed" | "skipped";

export type TurnEventBody =
  | { type: "turn_started"; chatId: string; userText: string; model: string; origin?: "user" | "wakeup"; mode?: AgentMode; planBuild?: { path: string; name?: string } }
  | { type: "status"; text: string }
  /** The agent's failover chain moved to another model mid-turn; the turn keeps going. */
  | { type: "model_switch"; from: string; to: string; reason: string; resumed: boolean }
  | { type: "thinking_delta"; text: string }
  | { type: "text_delta"; text: string }
  /** The code cell the model is still writing: last lines only, throttled. Replaced by `code_cell` when complete. */
  | { type: "cell_draft"; lines: number; chars: number; tail: string; agentPath: string[] }
  /** Live generation progress for one model call, throttled. */
  | { type: "generation"; phase: "waiting" | "thinking" | "writing" | "writing_code"; outputTokens: number; tokPerSec: number; step: number }
  | { type: "code_cell"; cellId: string; code: string; agentPath: string[] }
  | { type: "cell_output"; cellId: string; stream: "stdout" | "stderr" | "result"; text: string }
  | { type: "cell_done"; cellId: string; ok: boolean; error?: string; durationMs: number }
  | { type: "tool_call"; call: ToolCallInfo; agentPath: string[] }
  | { type: "tool_result"; callId: string; ok: boolean; result: unknown; durationMs: number; deduped?: boolean }
  | { type: "approval_request"; approvalId: string; call: ToolCallInfo; preview?: string }
  | { type: "approval_resolved"; approvalId: string; approved: boolean; skipped?: boolean }
  /** Plan mode: the agent waits for the user's answers (like an approval). `answers` is set when resolved. */
  | { type: "plan_question"; questionId: string; questions: PlanQuestion[] }
  | { type: "plan_answered"; questionId: string; answers: PlanAnswer[]; skipped?: boolean }
  /** The plan file was written or marked ready; the card offers Open and Build. */
  | { type: "plan_saved"; path: string; name: string; ready: boolean }
  /** Build: a todo changed state in the database (claimed by a sub-agent, completed, released). */
  | { type: "plan_todo"; path: string; runId: string; todoId: string; status: "pending" | "in_progress" | "completed" | "cancelled"; agentId: string | null }
  /** Build: the plan run started or ended. */
  | { type: "plan_run"; path: string; runId: string; status: "running" | "done" | "error" | "cancelled" }
  /** Debug mode: the agent paused so the user can reproduce the problem (or confirm the fix). */
  | { type: "debug_wait"; waitId: string; message: string }
  | { type: "debug_resumed"; waitId: string; outcome: DebugWaitOutcome; note?: string }
  | { type: "compaction"; checkpoint: CheckpointInfo }
  | { type: "memory_recalled"; items: RecalledMemory[]; offline: boolean }
  | { type: "subagent_started"; agentId: string; parentPath: string[]; task: string }
  | { type: "subagent_delta"; agentId: string; text: string }
  | { type: "subagent_done"; agentId: string; ok: boolean; result: string }
  /** All in prompt tokens of the next model call: the whole prompt, where compaction fires, the largest prompt that still leaves room to answer, and the window. */
  | { type: "context_usage"; usedTokens: number; triggerTokens: number; inputLimit: number; contextLength: number }
  | { type: "pending_edit"; editId: string; path: string; before: string; after: string }
  | { type: "turn_done"; finalText: string; usage?: { inputTokens: number; outputTokens: number } }
  | { type: "turn_error"; message: string }
  | { type: "turn_cancelled"; partialText: string };

export type TurnEvent = TurnEventBody & { turnId: string; seq: number; ts: number };

export type TurnEventType = TurnEventBody["type"];

export const TERMINAL_EVENT_TYPES: ReadonlySet<TurnEventType> = new Set([
  "turn_done",
  "turn_error",
  "turn_cancelled",
]);
