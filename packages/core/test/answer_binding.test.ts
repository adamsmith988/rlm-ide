import { describe, expect, it } from "vitest";
import type { PlanQuestion, TurnEvent } from "@rlm/contracts";
import { TurnRunner } from "../src";

describe("answers are bound to their chat", () => {
  const question: PlanQuestion = { id: "q1", text: "?", options: [], allowFreeText: true, multiple: false };

  it("refuses an answer sent for another chat and accepts the right one", async () => {
    const events: TurnEvent[] = [];
    const runner = new TurnRunner((e) => events.push(e));
    runner.begin("chat-a", "turn-a");
    runner.begin("chat-b", "turn-b");
    const waiting = runner.askQuestions("turn-a", [question], new AbortController().signal);
    const ask = events.find((e) => e.type === "plan_question") as Extract<TurnEvent, { type: "plan_question" }>;

    expect(runner.resolveQuestion(ask.questionId, [{ questionId: "q1", optionIds: [], text: "wrong" }], "chat-b")).toBe(false);
    expect(runner.resolveQuestion(ask.questionId, [{ questionId: "q1", optionIds: [], text: "right" }], "chat-a")).toBe(true);
    expect((await waiting)?.[0]?.text).toBe("right");
  });

  it("does the same for a paused Debug turn", async () => {
    const events: TurnEvent[] = [];
    const runner = new TurnRunner((e) => events.push(e));
    runner.begin("chat-a", "turn-a");
    const waiting = runner.waitForUser("turn-a", "reproduce", new AbortController().signal);
    const wait = events.find((e) => e.type === "debug_wait") as Extract<TurnEvent, { type: "debug_wait" }>;
    expect(runner.resolveWait(wait.waitId, "fixed", undefined, "chat-b")).toBe(false);
    expect(runner.resolveWait(wait.waitId, "fixed", "ok", "chat-a")).toBe(true);
    expect((await waiting).outcome).toBe("fixed");
  });
});
