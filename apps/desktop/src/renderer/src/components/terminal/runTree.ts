import type { AgentMode } from "@rlm/contracts";
import type { Block, UiMessage } from "../../chat/model";

export type RunFilter = "all" | "subagents" | "tools" | "code";

export type RunNodeKind = "user" | "root" | "subagent" | "cell" | "tool";

export type RunNodeStatus = "running" | "ok" | "failed" | "idle";

export type RunNode = {
  id: string;
  kind: RunNodeKind;
  label: string;
  status: RunNodeStatus;
  turnId: string;
  /** Nested work under this node. */
  children: RunNode[];
  /** Source block when kind is subagent/cell/tool. */
  block?: Block;
  userText?: string;
  /** Mode the turn ran in (shown with its mode color on user and root rows). */
  mode?: AgentMode;
  planBuild?: { path: string; name?: string };
};

export type RunTurn = {
  turnId: string;
  user: RunNode;
  root: RunNode;
};

function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`;
}

function cellStatus(b: Extract<Block, { kind: "cell" }>): RunNodeStatus {
  if (b.ok === true) return "ok";
  if (b.ok === false) return "failed";
  return "running";
}

function toolStatus(b: Extract<Block, { kind: "tool" }>): RunNodeStatus {
  if (b.ok === true) return "ok";
  if (b.ok === false) return "failed";
  return "running";
}

function subStatus(b: Extract<Block, { kind: "subagent" }>): RunNodeStatus {
  if (!b.done) return "running";
  if (b.ok) return "ok";
  return "failed";
}

function workNodes(blocks: Block[], turnId: string, agentId: string | null): RunNode[] {
  const out: RunNode[] = [];
  for (const b of blocks) {
    if (b.kind === "cell") {
      const owner = b.agentPath[b.agentPath.length - 1] ?? null;
      if (owner !== agentId) continue;
      out.push({
        id: `${turnId}:cell:${b.cellId}`,
        kind: "cell",
        label: clip(b.code, 48) || "code cell",
        status: cellStatus(b),
        turnId,
        children: [],
        block: b,
      });
    } else if (b.kind === "tool") {
      const owner = b.agentPath[b.agentPath.length - 1] ?? null;
      if (owner !== agentId) continue;
      out.push({
        id: `${turnId}:tool:${b.call.callId}`,
        kind: "tool",
        label: b.call.toolId,
        status: toolStatus(b),
        turnId,
        children: [],
        block: b,
      });
    }
  }
  return out;
}

/** Build a forest of user→root→subagents for the open chat transcript. */
export function buildRunForest(messages: UiMessage[]): RunTurn[] {
  const byTurn = new Map<string, { user?: UiMessage; assistant?: UiMessage }>();
  for (const m of messages) {
    const slot = byTurn.get(m.turnId) ?? {};
    if (m.role === "user") slot.user = m;
    else slot.assistant = m;
    byTurn.set(m.turnId, slot);
  }
  const turns: RunTurn[] = [];
  for (const [turnId, pair] of byTurn) {
    const assistant = pair.assistant;
    if (!assistant) continue;
    const userText = pair.user?.text ?? "(no user message)";
    const blocks = assistant.blocks;
    const subs = blocks.filter((b): b is Extract<Block, { kind: "subagent" }> => b.kind === "subagent");
    const rootChildren: RunNode[] = [
      ...workNodes(blocks, turnId, null),
      ...subs.map((s) => ({
        id: `${turnId}:sub:${s.agentId}`,
        kind: "subagent" as const,
        label: clip(s.task, 56),
        status: subStatus(s),
        turnId,
        children: workNodes(blocks, turnId, s.agentId),
        block: s as Block,
      })),
    ];
    const rootStatus: RunNodeStatus =
      assistant.status === "running" ? "running" : assistant.status === "error" || assistant.status === "cancelled" ? "failed" : "ok";
    const mode: AgentMode = pair.user?.mode ?? assistant.mode ?? "agent";
    const planBuild = pair.user?.planBuild;
    const userLabel = planBuild ? `Build: ${planBuild.name ?? planBuild.path}` : clip(userText, 72);
    turns.push({
      turnId,
      user: {
        id: `${turnId}:user`,
        kind: "user",
        label: userLabel,
        status: "idle",
        turnId,
        children: [],
        userText,
        mode,
        planBuild,
      },
      root: {
        id: `${turnId}:root`,
        kind: "root",
        label: planBuild ? "Plan build" : "Root agent",
        status: rootStatus,
        turnId,
        children: rootChildren,
        mode,
        planBuild,
      },
    });
  }
  return turns.reverse();
}

export function filterRunTurns(turns: RunTurn[], filter: RunFilter): RunTurn[] {
  if (filter === "all") return turns;
  return turns
    .map((t) => {
      const children = t.root.children.filter((c) => {
        if (filter === "subagents") return c.kind === "subagent";
        if (filter === "tools") return c.kind === "tool" || c.children.some((x) => x.kind === "tool");
        if (filter === "code") return c.kind === "cell" || c.children.some((x) => x.kind === "cell");
        return true;
      }).map((c) => {
        if (filter === "tools" && c.kind === "subagent") {
          return { ...c, children: c.children.filter((x) => x.kind === "tool") };
        }
        if (filter === "code" && c.kind === "subagent") {
          return { ...c, children: c.children.filter((x) => x.kind === "cell") };
        }
        return c;
      });
      return { ...t, root: { ...t.root, children } };
    })
    .filter((t) => filter === "subagents" ? t.root.children.some((c) => c.kind === "subagent") : t.root.children.length > 0 || filter === "all");
}

export function findRunNode(turns: RunTurn[], id: string | null): RunNode | null {
  if (!id) return null;
  for (const t of turns) {
    if (t.user.id === id) return t.user;
    if (t.root.id === id) return t.root;
    for (const c of t.root.children) {
      if (c.id === id) return c;
      for (const g of c.children) if (g.id === id) return g;
    }
  }
  return null;
}
