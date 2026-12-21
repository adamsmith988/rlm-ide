import { beforeEach, describe, expect, it, vi } from "vitest";
import { parsePlan, serializePlan } from "@rlm/contracts";

const calls: Array<{ channel: string; payload: Record<string, unknown> }> = [];
let failWrite = false;
const disk = new Map<string, string>();

vi.mock("../src/renderer/src/api", () => ({
  call: async (channel: string, payload: Record<string, unknown>) => {
    calls.push({ channel, payload });
    if (channel === "fs:writeFile") {
      if (failWrite) throw new Error("disk full");
      disk.set(String(payload.path), String(payload.content));
      return true;
    }
    if (channel === "plan:build") return { turnId: "turn-1" };
    if (channel === "chat:create") return { id: "chat-new", title: "New chat", createdAt: 1, updatedAt: 1, workspaceId: null };
    if (channel === "chat:delete") return true;
    if (channel === "chat:list") return [];
    return null;
  },
  errText: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  reportFailure: () => undefined,
}));

const { useApp } = await import("../src/renderer/src/store");

const PLAN = ".RLMcode/plans/p.plan.md";
const text = (body: string, status: "pending" | "in_progress" | "completed" = "pending") =>
  serializePlan({ name: "p", overview: "", todos: [{ id: "t1", content: "one", status }], decisions: [], body });

beforeEach(() => {
  calls.length = 0;
  disk.clear();
  failWrite = false;
  useApp.setState({ tabs: [], chatId: "c1", composerMode: "agent", composerModes: {}, plans: {}, toasts: [] });
});

describe("Build in the renderer", () => {
  it("saves a plan tab with unsaved edits before Build, so Build reads what the editor shows", async () => {
    const edited = text("EDITED-IN-TAB");
    useApp.setState({ tabs: [{ id: "tab1", path: PLAN, title: "p", kind: "file", content: edited, saved: text("ORIGINAL") }] });
    await useApp.getState().buildPlan(PLAN);
    const order = calls.map((c) => c.channel).filter((c) => c === "fs:writeFile" || c === "plan:build");
    expect(order).toEqual(["fs:writeFile", "plan:build"]);
    expect(disk.get(PLAN)).toBe(edited);
    expect(useApp.getState().tabs[0]!.saved).toBe(edited);
    expect(calls.find((c) => c.channel === "plan:build")!.payload).toMatchObject({ chatId: "c1", path: PLAN });
  });

  it("does not start Build when the unsaved plan cannot be saved", async () => {
    failWrite = true;
    useApp.setState({ tabs: [{ id: "tab1", path: PLAN, title: "p", kind: "file", content: text("EDITED"), saved: text("ORIGINAL") }] });
    await useApp.getState().buildPlan(PLAN);
    expect(calls.some((c) => c.channel === "plan:build")).toBe(false);
    expect(useApp.getState().toasts.some((t) => t.tone === "error")).toBe(true);
  });

  it("builds a clean tab without writing anything", async () => {
    const same = text("SAME");
    useApp.setState({ tabs: [{ id: "tab1", path: PLAN, title: "p", kind: "file", content: same, saved: same }] });
    await useApp.getState().buildPlan(PLAN);
    expect(calls.some((c) => c.channel === "fs:writeFile")).toBe(false);
    expect(calls.some((c) => c.channel === "plan:build")).toBe(true);
  });
});

describe("modes per chat", () => {
  it("keeps one mode for each chat and Build puts only its own chat in Agent mode", async () => {
    const s = () => useApp.getState();
    s().setComposerMode("plan");
    expect(s().composerModes).toEqual({ c1: "plan" });
    await s().selectChat("c2");
    expect(s().composerMode).toBe("agent");
    s().setComposerMode("debug");
    await s().selectChat("c1");
    expect(s().composerMode).toBe("plan");
    await s().selectChat("c2");
    expect(s().composerMode).toBe("debug");
    await s().buildPlan(PLAN);
    expect(s().composerModes).toEqual({ c1: "plan", c2: "agent" });
  });
});

describe("todo events", () => {
  it("applies a todo state from the host to the plan card and to an open tab, keeping unsaved edits", () => {
    const saved = text("BODY", "pending");
    useApp.setState({
      plans: { c1: { path: PLAN, name: "p", ready: true, todos: [{ id: "t1", content: "one", status: "pending" }], run: { id: "r1", status: "running" } } },
      tabs: [{ id: "tab1", path: PLAN, title: "p", kind: "file", content: text("BODY-EDITED", "pending"), saved }],
      messages: { c1: [{ id: "turn-1:a", turnId: "turn-1", role: "assistant", text: "", status: "running", blocks: [], lastSeq: -1 }] },
    });
    useApp.getState().onTurnEvent({ type: "plan_todo", turnId: "turn-1", seq: 1, ts: 1, path: PLAN, runId: "r1", todoId: "t1", status: "in_progress", agentId: "agent-1" });
    const st = useApp.getState();
    expect(st.plans.c1!.todos[0]).toMatchObject({ status: "in_progress", agentId: "agent-1" });
    const tab = st.tabs[0]!;
    expect(parsePlan(tab.content).todos[0]!.status).toBe("in_progress");
    expect(parsePlan(tab.content).body).toBe("BODY-EDITED");
    expect(parsePlan(tab.saved).todos[0]!.status).toBe("in_progress");
    expect(parsePlan(tab.saved).body).toBe("BODY");
    expect(tab.content).not.toBe(tab.saved);
  });

  it("askConfirm resolves via resolveConfirm and cancels any prior open prompt", async () => {
    const p1 = useApp.getState().askConfirm({ title: "First?" });
    expect(useApp.getState().confirmDialog?.title).toBe("First?");
    const p2 = useApp.getState().askConfirm({ title: "Second?", danger: true, confirm: "Delete" });
    expect(await p1).toBe(false);
    expect(useApp.getState().confirmDialog?.title).toBe("Second?");
    useApp.getState().resolveConfirm(true);
    expect(await p2).toBe(true);
    expect(useApp.getState().confirmDialog).toBeNull();
  });

  it("deleteChat clears open chat state, plans, messages and composerModes", async () => {
    useApp.setState({
      chatId: "c1",
      chats: [{ id: "c1", title: "Test", createdAt: 1, updatedAt: 1, workspaceId: null }],
      messages: { c1: [{ id: "m1", turnId: "t1", role: "user", text: "hi", status: "done", blocks: [], lastSeq: -1 }] },
      plans: { c1: { path: ".RLMcode/plans/a.plan.md", name: "A", ready: true, todos: [] } },
      composerMode: "plan",
      composerModes: { c1: "plan" },
    });
    await useApp.getState().deleteChat("c1");
    const st = useApp.getState();
    expect(st.chatId).toBeNull();
    expect(st.composerMode).toBe("agent");
    expect(st.messages["c1"]).toBeUndefined();
    expect(st.plans["c1"]).toBeUndefined();
    expect(st.composerModes["c1"]).toBeUndefined();
    expect(st.chats).toEqual([]);
  });
});
