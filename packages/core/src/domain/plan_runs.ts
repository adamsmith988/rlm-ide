import type { PlanDecision, PlanTodo, PlanTodoStatus } from "@rlm/contracts";

/** A chat's plan file: workspace-relative path with forward slashes, and whether the agent called `plan.ready`. */
export interface ChatPlanRef {
  path: string;
  ready: boolean;
}

export type PlanRunStatus = "running" | "done" | "error" | "cancelled";

export interface PlanRunTodo {
  id: string;
  content: string;
  status: PlanTodoStatus;
  /** The agent that holds the todo while it is in progress. */
  agentId: string | null;
  /** Files this agent leased while the todo is in progress (kept after completion for the record). */
  files: string[];
  /** The plan's own list of files this step may change; empty means unrestricted. */
  allowed: string[];
  note: string;
}

export interface PlanRun {
  id: string;
  chatId: string;
  workspaceId: string | null;
  path: string;
  /** Plan text at the start of the run, ignoring todo status. Empty on runs created before this was stored. */
  fingerprint: string;
  status: PlanRunStatus;
  startedAt: number;
  endedAt: number | null;
  todos: PlanRunTodo[];
}

export type PlanOpResult<T = PlanRunTodo> = { ok: true; value: T } | { ok: false; error: string; /** The caller may try again later (a lease is busy). */ retry?: boolean };

export interface PlanTodoChange {
  runId: string;
  chatId: string;
  workspaceId: string | null;
  path: string;
  todo: PlanRunTodo;
}

/** The database side of plans: chat→plan mapping, runs with their todos, leases, and answers waiting for the plan file. */
export interface PlanStorePort {
  getChatPlan(chatId: string): Promise<ChatPlanRef | null>;
  setChatPlan(chatId: string, plan: ChatPlanRef): Promise<void>;
  dropChatPlan(chatId: string): Promise<void>;

  /** Answers collected before the plan file exists. */
  addDecisions(chatId: string, decisions: PlanDecision[]): Promise<void>;
  takeDecisions(chatId: string): Promise<PlanDecision[]>;

  /** Starts a run for the chat (a running one is cancelled first). Completed and cancelled todos stay, unless `fresh` starts every todo over. */
  startRun(input: { chatId: string; workspaceId: string | null; path: string; todos: PlanTodo[]; fingerprint?: string; fresh?: boolean }): Promise<PlanRun>;
  activeRun(chatId: string): Promise<PlanRun | null>;
  latestRun(chatId: string): Promise<PlanRun | null>;
  /** Ends the run: its leases are released and todos still in progress go back to pending. */
  finishRun(runId: string, status: Exclude<PlanRunStatus, "running">): Promise<void>;

  /** Takes a todo and leases the files it will change, in one transaction. */
  claim(input: { chatId: string; todoId: string; agentId: string; files: string[] }): Promise<PlanOpResult>;
  /** Ends a claim: `completed` keeps the result, `released` returns the todo to pending. */
  complete(input: { chatId: string; todoId: string; agentId: string; outcome: "completed" | "released"; note?: string }): Promise<PlanOpResult>;
  /** An agent ended: whatever it still holds is released. Returns the todos that changed. */
  releaseAgent(chatId: string, agentId: string): Promise<PlanRunTodo[]>;
  /** Null when `agentId` may write all `paths` (workspace-relative); otherwise the reason it may not. */
  checkWrite(input: { chatId: string; workspaceId: string; agentId: string; paths: string[] }): Promise<string | null>;
  /** Runs left `running` by a crash or restart are cancelled. */
  cancelStale(): Promise<number>;
  /** Called after a todo's state was committed (claim, completion, release, run end). */
  onChange(listener: (change: PlanTodoChange) => void): () => void;
}
