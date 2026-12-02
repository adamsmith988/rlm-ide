import { describe, expect, it } from "vitest";
import type { UiMessage } from "../src/renderer/src/chat/model";
import { buildRunForest, filterRunTurns, findRunNode } from "../src/renderer/src/components/terminal/runTree";

function msg(partial: Partial<UiMessage> & Pick<UiMessage, "id" | "turnId" | "role">): UiMessage {
  return {
    text: "",
    status: "done",
    blocks: [],
    lastSeq: 0,
    ...partial,
  };
}

describe("buildRunForest", () => {
  it("nests sub-agent work under the sub-agent node", () => {
    const messages: UiMessage[] = [
      msg({ id: "u1", turnId: "t1", role: "user", text: "do stuff" }),
      msg({
        id: "a1",
        turnId: "t1",
        role: "assistant",
        status: "done",
        blocks: [
          { kind: "cell", cellId: "c0", code: "print(1)", output: "1", ok: true, agentPath: [] },
          { kind: "subagent", agentId: "sub1", parentPath: [], task: "research X", done: true, ok: true, result: "ok" },
          { kind: "tool", call: { callId: "tc1", toolId: "shell.run", args: { command: "ls" } }, ok: true, agentPath: ["sub1"] },
        ],
      }),
    ];
    const forest = buildRunForest(messages);
    expect(forest).toHaveLength(1);
    expect(forest[0]!.user.label).toContain("do stuff");
    const rootKids = forest[0]!.root.children;
    expect(rootKids.some((c) => c.kind === "cell")).toBe(true);
    const sub = rootKids.find((c) => c.kind === "subagent");
    expect(sub?.children).toHaveLength(1);
    expect(sub?.children[0]!.kind).toBe("tool");
  });

  it("filters to subagents only", () => {
    const messages: UiMessage[] = [
      msg({ id: "u1", turnId: "t1", role: "user", text: "hi" }),
      msg({
        id: "a1",
        turnId: "t1",
        role: "assistant",
        blocks: [
          { kind: "cell", cellId: "c0", code: "x", output: "", ok: true, agentPath: [] },
          { kind: "subagent", agentId: "s", parentPath: [], task: "sub", done: false },
        ],
      }),
    ];
    const filtered = filterRunTurns(buildRunForest(messages), "subagents");
    expect(filtered[0]!.root.children.every((c) => c.kind === "subagent")).toBe(true);
  });

  it("finds nested nodes", () => {
    const messages: UiMessage[] = [
      msg({
        id: "a1",
        turnId: "t1",
        role: "assistant",
        blocks: [{ kind: "subagent", agentId: "s", parentPath: [], task: "work", done: true, ok: false }],
      }),
    ];
    const forest = buildRunForest(messages);
    const id = forest[0]!.root.children[0]!.id;
    expect(findRunNode(forest, id)?.status).toBe("failed");
  });
});
