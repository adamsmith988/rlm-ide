import { AGENT_MODE_IDS, type AgentMode } from "@rlm/contracts";
import type { ToolDescriptor } from "./tools";

export type { AgentMode };

export function parseMode(v: unknown): AgentMode {
  return AGENT_MODE_IDS.includes(v as AgentMode) ? (v as AgentMode) : "agent";
}

/** Tools that only look: read files, search, read-only git, the page the user has open, skills text. */
export const READ_TOOL_IDS: ReadonlySet<string> = new Set([
  "fs.read_file",
  "fs.list_dir",
  "fs.glob",
  "search.grep",
  "git.status",
  "git.diff",
  "git.log",
  "editor.get_context",
  "diagnostics.get",
  "session.read",
  "skills.list",
  "skills.read",
  "skills.read_file",
  "browser.snapshot",
  "browser.console",
  "browser.screenshot",
  "web.check",
  "mcp.list",
]);

/** Tools that change the project or run commands; a kernel without any of them runs read-only. */
export const WRITE_TOOL_IDS: ReadonlySet<string> = new Set(["fs.write_file", "fs.edit_file", "fs.delete", "fs.move", "shell.run", "git.commit", "git.checkout", "mcp.call"]);

const PLAN_GROUP = "plan";
const DEBUG_GROUP = "debug";
/** `plan.claim` / `plan.complete`: exist only while a plan run is active (Build). */
export const PLAN_RUN_GROUP = "planrun";

export interface ToolPolicy {
  mode: AgentMode;
  /** What the main agent may call. */
  toolIds: Set<string>;
  /** What a sub-agent may call. */
  subagentToolIds: Set<string>;
  /** `spawn_agents` exists in the main agent's kernel. */
  spawn: boolean;
}

/** The host decides what each mode may call; the prompt only explains it. Pure, so every rule is unit-tested.
 * `groups` is the user's per-chat group filter and narrows the full tool set only (Agent, Debug, sub-agents). */
export function resolveToolPolicy(mode: AgentMode, all: readonly ToolDescriptor[], groups?: readonly string[] | null, opts?: { planRun?: boolean }): ToolPolicy {
  const allowedGroup = (t: ToolDescriptor) => !groups || groups.length === 0 || groups.includes(t.group);
  const ids = (pick: (t: ToolDescriptor) => boolean) => new Set(all.filter(pick).map((t) => t.id));
  const reads = ids((t) => READ_TOOL_IDS.has(t.id) && !t.sideEffects);
  const hidden = (t: ToolDescriptor) => t.group === PLAN_GROUP || t.group === DEBUG_GROUP || t.group === PLAN_RUN_GROUP;
  const runTools = opts?.planRun ? ids((t) => t.group === PLAN_RUN_GROUP) : new Set<string>();
  const full = ids((t) => !hidden(t) && allowedGroup(t));
  // Sub-agents never get the task board (it is the main agent's memory) nor the mode-only tools.
  const worker = ids((t) => t.group !== "task" && !hidden(t) && allowedGroup(t));
  switch (mode) {
    case "ask":
      return { mode, toolIds: reads, subagentToolIds: new Set(), spawn: false };
    case "plan":
      return { mode, toolIds: new Set([...reads, ...ids((t) => t.group === PLAN_GROUP)]), subagentToolIds: new Set(), spawn: false };
    case "debug":
      return { mode, toolIds: new Set([...full, ...ids((t) => t.group === DEBUG_GROUP)]), subagentToolIds: new Set(), spawn: false };
    case "multitask":
      return { mode, toolIds: new Set([...reads, ...ids((t) => t.group === "task")]), subagentToolIds: worker, spawn: true };
    default:
      return { mode: "agent", toolIds: new Set([...full, ...runTools]), subagentToolIds: new Set([...worker, ...runTools]), spawn: true };
  }
}

/** True when no tool in the set can change the project or run a command. */
export function isReadOnlySurface(toolIds: ReadonlySet<string>): boolean {
  for (const id of toolIds) if (WRITE_TOOL_IDS.has(id)) return false;
  return true;
}

const MODE_LABEL: Record<AgentMode, string> = { agent: "Agent", plan: "Plan", ask: "Ask", debug: "Debug", multitask: "Multitask" };

export function modeLabel(mode: AgentMode): string {
  return MODE_LABEL[mode];
}

/** Message returned to the model when it calls a tool its mode does not include. */
export function modeRefusal(mode: AgentMode, toolId: string): string {
  switch (mode) {
    case "ask":
      return `'${toolId}' is not available: Ask mode is read-only (read files, search, read-only git). Answer from what you can read, or tell the user to switch to Agent mode for changes.`;
    case "plan":
      return `'${toolId}' is not available: Plan mode is read-only apart from the plan file. Research with the read tools, write the plan with plan.write, and leave the changes to the Build step.`;
    case "multitask":
      return `'${toolId}' is not available to the coordinator: in Multitask mode you only read and delegate. Hand the work to sub-agents with spawn_agents(tasks=[...]); each task must be a complete, self-contained instruction, and each sub-agent has the full tool set.`;
    case "debug":
    case "agent":
      return `tool '${toolId}' is not available in this session`;
  }
}
