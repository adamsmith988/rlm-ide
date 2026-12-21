import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parsePlan, planFingerprint, serializePlan, type PlanTodo, type TurnEvent } from "@rlm/contracts";
import { ScriptedModel } from "../../core/test/fakes";
import { createPlanFileSync, openDb, SqlitePlanStore, withFileQueue } from "../src";
import { asText, harness, outputOf } from "./mode_harness";

const PLAN = ".RLMcode/plans/work.plan.md";

function todos(...ids: string[]): PlanTodo[] {
  return ids.map((id) => ({ id, content: `do ${id}`, status: "pending" as const }));
}

/** A chat with a plan file on disk and a running run. */
async function chatWithRun(h: ReturnType<typeof harness>, name: string, ids: string[], opts: { plan?: string; files?: Record<string, string[]> } = {}) {
  const chat = await h.orch.createChat(name);
  const rel = opts.plan ?? PLAN;
  const list = todos(...ids).map((t) => ({ ...t, ...(opts.files?.[t.id] ? { files: opts.files[t.id] } : {}) }));
  const abs = path.join(h.ws, rel);
  const { mkdirSync } = await import("node:fs");
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, serializePlan({ name, overview: "o", todos: list, decisions: [], body: "# body\n\ntext" }));
  await h.plans.setChatPlan(chat.id, { path: rel, ready: true });
  const run = await h.plans.startRun({ chatId: chat.id, workspaceId: h.ws, path: rel, todos: list });
  return { chat, run, rel, abs };
}

describe("plan runs: leases between chats and agents", () => {
  const h = harness();
  afterAll(async () => h.orch.engine.shutdownAll());

  it("refuses overlapping claims of two chats, grants free files, and frees them on completion", async () => {
    const a = await chatWithRun(h, "A", ["a1"], { plan: ".RLMcode/plans/a.plan.md" });
    const b = await chatWithRun(h, "B", ["b1", "b2"], { plan: ".RLMcode/plans/b.plan.md" });

    expect((await h.plans.claim({ chatId: a.chat.id, todoId: "a1", agentId: "agent-1", files: ["src/app.ts"] })).ok).toBe(true);
    const clash = await h.plans.claim({ chatId: b.chat.id, todoId: "b1", agentId: "agent-9", files: ["src/app.ts"] });
    expect(clash).toMatchObject({ ok: false, retry: true });
    expect((clash as { error: string }).error).toContain("src/app.ts");
    // A paired test file and a parent folder belong to the same unit of work.
    expect(await h.plans.claim({ chatId: b.chat.id, todoId: "b1", agentId: "agent-9", files: ["src/app.test.ts"] })).toMatchObject({ ok: false, retry: true });
    expect(await h.plans.claim({ chatId: b.chat.id, todoId: "b1", agentId: "agent-9", files: ["src/"] })).toMatchObject({ ok: false, retry: true });
    // Unrelated files are free, also in the same folder.
    expect((await h.plans.claim({ chatId: b.chat.id, todoId: "b1", agentId: "agent-9", files: ["src/other.ts", "docs/"] })).ok).toBe(true);

    expect((await h.plans.complete({ chatId: a.chat.id, todoId: "a1", agentId: "agent-1", outcome: "completed", note: "done" })).ok).toBe(true);
    expect((await h.plans.claim({ chatId: b.chat.id, todoId: "b2", agentId: "agent-3", files: ["src/app.ts"] })).ok).toBe(true);
  });

  it("keeps a todo with one holder and rejects completion by someone else", async () => {
    const a = await chatWithRun(h, "holder", ["t1"], { plan: ".RLMcode/plans/holder.plan.md" });
    expect((await h.plans.claim({ chatId: a.chat.id, todoId: "t1", agentId: "agent-1", files: ["x/one.ts"] })).ok).toBe(true);
    expect(await h.plans.claim({ chatId: a.chat.id, todoId: "t1", agentId: "agent-2", files: ["x/two.ts"] })).toMatchObject({ ok: false });
    expect(await h.plans.complete({ chatId: a.chat.id, todoId: "t1", agentId: "agent-2", outcome: "completed" })).toMatchObject({ ok: false });
    expect(await h.plans.claim({ chatId: a.chat.id, todoId: "nope", agentId: "agent-1", files: ["x"] })).toMatchObject({ ok: false });
    expect((await h.plans.complete({ chatId: a.chat.id, todoId: "t1", agentId: "agent-1", outcome: "completed" })).ok).toBe(true);
    expect(await h.plans.claim({ chatId: a.chat.id, todoId: "t1", agentId: "agent-1", files: ["x/one.ts"] })).toMatchObject({ ok: false });
  });

  it("limits a claim to the files the plan allows for that todo", async () => {
    const a = await chatWithRun(h, "allowed", ["t1"], { plan: ".RLMcode/plans/allowed.plan.md", files: { t1: ["lib/"] } });
    expect(await h.plans.claim({ chatId: a.chat.id, todoId: "t1", agentId: "m", files: ["app/main.ts"] })).toMatchObject({ ok: false });
    expect((await h.plans.claim({ chatId: a.chat.id, todoId: "t1", agentId: "m", files: ["lib/util.ts", "lib/util.test.ts"] })).ok).toBe(true);
  });

  it("rejects claims outside the project and of the plan file", async () => {
    const a = await chatWithRun(h, "paths", ["t1"], { plan: ".RLMcode/plans/paths.plan.md" });
    for (const f of ["../secret.txt", "/etc/passwd", "C:/Windows/x", ".RLMcode/plans/paths.plan.md"]) {
      expect(await h.plans.claim({ chatId: a.chat.id, todoId: "t1", agentId: "m", files: [f] })).toMatchObject({ ok: false });
    }
  });

  it("checks writes: leased files pass, others are refused, other chats and the plan file are protected", async () => {
    const a = await chatWithRun(h, "w-a", ["a1"], { plan: ".RLMcode/plans/wa.plan.md" });
    const plain = await h.orch.createChat("plain");
    await h.plans.claim({ chatId: a.chat.id, todoId: "a1", agentId: "agent-1", files: ["w/mine.ts"] });
    const check = (chatId: string, agentId: string, ...paths: string[]) => h.plans.checkWrite({ chatId, workspaceId: h.ws, agentId, paths });

    expect(await check(a.chat.id, "agent-1", "w/mine.ts", "w/mine.test.ts")).toBeNull();
    expect(await check(a.chat.id, "agent-1", "w/other.ts")).toContain("plan.claim");
    expect(await check(a.chat.id, "agent-2", "w/mine.ts")).toContain("leased");
    expect(await check(a.chat.id, "main", ".RLMcode/plans/wa.plan.md")).toContain("plan file");
    // A chat without a run may not write into files another chat leased, and may write everywhere else.
    expect(await check(plain.id, "main", "w/mine.ts")).toContain("another chat");
    expect(await check(plain.id, "main", "w/free.ts")).toBeNull();
    // Another project is unaffected.
    expect(await h.plans.checkWrite({ chatId: plain.id, workspaceId: path.join(h.ws, "elsewhere"), agentId: "main", paths: ["w/mine.ts"] })).toBeNull();
  });

  it("keeps the plan header intact when many statuses and a rewrite arrive at once", async () => {
    const ids = Array.from({ length: 14 }, (_, i) => `t${i + 1}`);
    const a = await chatWithRun(h, "header", ids, { plan: ".RLMcode/plans/header.plan.md" });
    const sync = createPlanFileSync();
    const jobs: Promise<unknown>[] = ids.map((id, i) => sync.setStatuses(h.ws, a.rel, [{ id, status: i % 2 ? "completed" : "in_progress" }]));
    // The agent's own writes (decisions) go through the same queue.
    jobs.push(
      withFileQueue(a.abs, async () => {
        const doc = parsePlan(readFileSync(a.abs, "utf8"));
        doc.decisions.push({ question: "Q", answer: "A" });
        writeFileSync(a.abs, serializePlan(doc));
      }),
    );
    await Promise.all(jobs);
    const doc = parsePlan(readFileSync(a.abs, "utf8"));
    expect(doc.todos.map((t) => t.status)).toEqual(ids.map((_, i) => (i % 2 ? "completed" : "in_progress")));
    expect(doc.decisions).toEqual([{ question: "Q", answer: "A" }]);
    expect(doc.body).toBe("# body\n\ntext");
    expect(doc.name).toBe("header");
    expect(readdirSync(path.dirname(a.abs)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("restart: a new session cancels runs left running, frees their leases and keeps the chat→plan mapping", async () => {
    const a = await chatWithRun(h, "restart", ["t1", "t2"], { plan: ".RLMcode/plans/restart.plan.md" });
    await h.plans.claim({ chatId: a.chat.id, todoId: "t1", agentId: "agent-1", files: ["r/one.ts"] });
    await h.plans.complete({ chatId: a.chat.id, todoId: "t1", agentId: "agent-1", outcome: "completed" });
    await h.plans.claim({ chatId: a.chat.id, todoId: "t2", agentId: "agent-2", files: ["r/two.ts"] });

    const db2 = openDb(path.join(h.data, "app.db"), null);
    const store2 = new SqlitePlanStore(db2);
    const changes: string[] = [];
    store2.onChange((c) => changes.push(`${c.todo.id}:${c.todo.status}`));
    expect(await store2.cancelStale()).toBeGreaterThanOrEqual(1);
    expect(changes).toContain("t2:pending");

    expect(await store2.getChatPlan(a.chat.id)).toEqual({ path: ".RLMcode/plans/restart.plan.md", ready: true });
    expect(await store2.activeRun(a.chat.id)).toBeNull();
    const last = (await store2.latestRun(a.chat.id))!;
    expect(last.status).toBe("cancelled");
    expect(last.todos.map((t) => [t.id, t.status])).toEqual([
      ["t1", "completed"],
      ["t2", "pending"],
    ]);
    expect(await store2.checkWrite({ chatId: "other", workspaceId: h.ws, agentId: "main", paths: ["r/two.ts"] })).toBeNull();
  });

  it("deleting a chat removes its plan, run and leases", async () => {
    const a = await chatWithRun(h, "doomed", ["t1"], { plan: ".RLMcode/plans/doomed.plan.md" });
    const other = await chatWithRun(h, "survivor", ["s1"], { plan: ".RLMcode/plans/survivor.plan.md" });
    await h.plans.claim({ chatId: a.chat.id, todoId: "t1", agentId: "agent-1", files: ["d/shared.ts"] });
    expect(await h.plans.claim({ chatId: other.chat.id, todoId: "s1", agentId: "agent-5", files: ["d/shared.ts"] })).toMatchObject({ ok: false, retry: true });

    await h.plans.addDecisions(a.chat.id, [{ question: "q", answer: "a" }]);
    await h.orch.deleteChat(a.chat.id);
    expect(await h.plans.getChatPlan(a.chat.id)).toBeNull();
    expect(await h.plans.latestRun(a.chat.id)).toBeNull();
    expect(await h.plans.takeDecisions(a.chat.id)).toEqual([]);
    expect((await h.plans.claim({ chatId: other.chat.id, todoId: "s1", agentId: "agent-5", files: ["d/shared.ts"] })).ok).toBe(true);
    expect(await h.plans.getChatPlan(other.chat.id)).not.toBeNull();
  });

  it("keeps answers collected before the plan file exists until the file is written", async () => {
    const chat = await h.orch.createChat("decisions");
    await h.plans.addDecisions(chat.id, [{ question: "Q1", answer: "A1" }]);
    await h.plans.addDecisions(chat.id, [{ question: "Q2", answer: "A2" }]);
    expect(await h.plans.takeDecisions(chat.id)).toEqual([
      { question: "Q1", answer: "A1" },
      { question: "Q2", answer: "A2" },
    ]);
    expect(await h.plans.takeDecisions(chat.id)).toEqual([]);
  });
});

describe("plan runs: Build", () => {
  const h = harness();
  afterAll(async () => h.orch.engine.shutdownAll());

  it("Build after an edit saved to disk starts the run from the file: new todo text counts, finished steps stay finished", async () => {
    const chat = await h.orch.createChat("edited");
    const rel = ".RLMcode/plans/edited.plan.md";
    const abs = path.join(h.ws, rel);
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, serializePlan({ name: "edited", overview: "", todos: [{ id: "t1", content: "first", status: "pending" }, { id: "t2", content: "second", status: "pending" }], decisions: [], body: "b" }));
    await h.plans.setChatPlan(chat.id, { path: rel, ready: true });
    // The user edits and saves: t1 is already done, t2 got new wording, t3 is new, and an old "in_progress" is not held by anyone.
    writeFileSync(
      abs,
      serializePlan({
        name: "edited",
        overview: "",
        todos: [
          { id: "t1", content: "first", status: "completed" },
          { id: "t2", content: "second, reworded", status: "in_progress" },
          { id: "t3", content: "third", status: "pending" },
        ],
        decisions: [],
        body: "b",
      }),
    );
    h.agent.model = new ScriptedModel("agent", () => "waiting");
    const { turnId } = await h.orch.buildPlan(chat.id);
    const run = (await h.plans.latestRun(chat.id))!;
    expect(run.status).toBe("running");
    expect(run.todos.map((t) => [t.id, t.content, t.status])).toEqual([
      ["t1", "first", "completed"],
      ["t2", "second, reworded", "pending"],
      ["t3", "third", "pending"],
    ]);
    const evs = await h.finish(turnId);
    expect(evs.some((e) => e.type === "plan_run" && (e as { status: string }).status === "done")).toBe(true);
    expect((await h.plans.latestRun(chat.id))!.status).toBe("done");
    expect(await h.plans.activeRun(chat.id)).toBeNull();
    // The header followed the database: the stale in_progress line is pending again.
    expect(parsePlan(readFileSync(abs, "utf8")).todos.map((t) => t.status)).toEqual(["completed", "pending", "pending"]);
  });

  it("continues from the first unfinished todo and rebuilds when the plan text changes", async () => {
    const chat = await h.orch.createChat("resume");
    const rel = ".RLMcode/plans/resume.plan.md";
    const abs = path.join(h.ws, rel);
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path.dirname(abs), { recursive: true });
    const original = { name: "resume", overview: "", todos: [{ id: "t1", content: "first", status: "pending" as const }, { id: "t2", content: "second", status: "pending" as const }], decisions: [], body: "body" };
    writeFileSync(abs, serializePlan(original));
    await h.plans.setChatPlan(chat.id, { path: rel, ready: true });
    h.agent.model = new ScriptedModel("agent", () => "waiting");
    const first = await h.orch.buildPlan(chat.id);
    await h.finish(first.turnId);
    writeFileSync(abs, serializePlan({ ...original, todos: [{ id: "t1", content: "first", status: "completed" }, { id: "t2", content: "second", status: "pending" }] }));
    const model = new ScriptedModel("agent", () => "waiting");
    h.agent.model = model;
    const next = await h.orch.buildPlan(chat.id);
    const run = (await h.plans.latestRun(chat.id))!;
    expect(run.todos.map((t) => [t.id, t.status])).toEqual([["t1", "completed"], ["t2", "pending"]]);
    expect(run.fingerprint).toBe(planFingerprint(parsePlan(readFileSync(abs, "utf8"))));
    await h.finish(next.turnId);
    const asked = JSON.stringify(model.calls.at(-1)?.messages ?? []);
    expect(asked).toContain("Continue plan:");
    expect(asked).toContain("unfinished todo t2");

    writeFileSync(abs, serializePlan({ ...original, body: "rewritten", todos: [{ id: "t1", content: "first", status: "completed" }, { id: "t2", content: "second", status: "pending" }] }));
    h.agent.model = new ScriptedModel("agent", () => "waiting");
    const rebuilt = await h.orch.buildPlan(chat.id);
    expect((await h.plans.latestRun(chat.id))!.todos.map((t) => t.status)).toEqual(["pending", "pending"]);
    await h.finish(rebuilt.turnId);
  });

  it("builds in parallel: sub-agents claim, a busy file makes one wait, an unclaimed write is refused, states reach the plan file", async () => {
    const chat = await h.orch.createChat("parallel");
    const rel = ".RLMcode/plans/parallel.plan.md";
    const abs = path.join(h.ws, rel);
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, serializePlan({ name: "parallel", overview: "", todos: todos("t1", "t2", "t3"), decisions: [], body: "BODY-KEEP" }));
    await h.plans.setChatPlan(chat.id, { path: rel, ready: true });

    const firstUser = (req: Parameters<ConstructorParameters<typeof ScriptedModel>[1]>[0]) => String(req.messages.find((m) => m.role === "user")?.content ?? "");
    const assistantTurns = (req: Parameters<ConstructorParameters<typeof ScriptedModel>[1]>[0]) => req.messages.filter((m) => m.role === "assistant").length;
    h.agent.model = new ScriptedModel("agent", (req) => {
      const task = firstUser(req);
      const step = assistantTurns(req);
      if (task.includes("CHILD-T1")) {
        if (step > 0) return "t1 finished";
        return ["```repl", "import time", "plan.claim(todo_id='t1', files=['a.txt'])", "print('T1-CLAIMED')", "time.sleep(1.5)", "fs.write_file(path='a.txt', content='from-t1')", "plan.complete(todo_id='t1', note='wrote a')", "print('T1-DONE')", "```"].join("\n");
      }
      if (task.includes("CHILD-T2")) {
        if (step > 0) return "t2 finished";
        return [
          "```repl",
          "import time",
          "busy = 0",
          "for _ in range(300):",
          "    try:",
          "        plan.claim(todo_id='t2', files=['a.test.txt'])",
          "        break",
          "    except Exception as e:",
          "        if 'busy' not in str(e): raise",
          "        busy += 1",
          "        time.sleep(0.1)",
          "print('T2-BUSY', busy)",
          "fs.write_file(path='a.test.txt', content='from-t2')",
          "plan.complete(todo_id='t2', note='wrote the test file')",
          "```",
        ].join("\n");
      }
      if (task.includes("CHILD-T3")) {
        if (step > 0) return "t3 finished";
        return [
          "```repl",
          "try:",
          "    fs.write_file(path='c.txt', content='no claim')",
          "    print('T3-WROTE')",
          "except Exception as e:",
          "    print('T3-REFUSED', str(e)[:100])",
          "plan.claim(todo_id='t3', files=['c.txt'])",
          "fs.write_file(path='c.txt', content='claimed')",
          "plan.complete(todo_id='t3')",
          "print('T3-DONE')",
          "```",
        ].join("\n");
      }
      if (step === 0) {
        return ["```repl", "res = spawn_agents(tasks=['CHILD-T1 Plan todo id: t1', 'CHILD-T2 Plan todo id: t2', 'CHILD-T3 Plan todo id: t3'])", "print('STATUS', plan.status())", "```"].join("\n");
      }
      return "All three todos are done.";
    });

    const { turnId } = await h.orch.buildPlan(chat.id);
    const evs = await h.finish(turnId);
    const out = outputOf(evs);

    const todoEvents = evs.filter((e): e is Extract<TurnEvent, { type: "plan_todo" }> => e.type === "plan_todo");
    const at = (id: string, status: string) => todoEvents.findIndex((e) => e.todoId === id && e.status === status);
    expect(at("t1", "in_progress")).toBeGreaterThanOrEqual(0);
    expect(at("t1", "completed")).toBeGreaterThan(at("t1", "in_progress"));
    // t2's claim on the paired file succeeded only after t1 released a.txt.
    expect(at("t2", "in_progress")).toBeGreaterThan(at("t1", "completed"));
    expect(at("t3", "completed")).toBeGreaterThanOrEqual(0);
    expect(todoEvents.find((e) => e.todoId === "t1" && e.status === "in_progress")?.agentId).toMatch(/^agent/);

    expect(readFileSync(path.join(h.ws, "a.txt"), "utf8")).toBe("from-t1");
    expect(readFileSync(path.join(h.ws, "a.test.txt"), "utf8")).toBe("from-t2");
    expect(readFileSync(path.join(h.ws, "c.txt"), "utf8")).toBe("claimed");
    expect(out).not.toContain("T3-WROTE");
    expect(out).toContain("T3-REFUSED");
    expect(Number(/T2-BUSY (\d+)/.exec(out)?.[1] ?? "0")).toBeGreaterThanOrEqual(1);

    const run = (await h.plans.latestRun(chat.id))!;
    expect(run.status).toBe("done");
    expect(run.todos.map((t) => t.status)).toEqual(["completed", "completed", "completed"]);
    expect(run.todos.every((t) => t.agentId?.startsWith("agent"))).toBe(true);
    await new Promise((r) => setTimeout(r, 100));
    const doc = parsePlan(readFileSync(abs, "utf8"));
    expect(doc.todos.map((t) => t.status)).toEqual(["completed", "completed", "completed"]);
    expect(doc.body).toBe("BODY-KEEP");
    expect(evs.filter((e) => e.type === "subagent_done" && (e as { ok: boolean }).ok)).toHaveLength(3);
  });

  it("two chats build at the same time in one project: the shared file is written by one at a time", async () => {
    const mk = async (name: string) => {
      const chat = await h.orch.createChat(name);
      const rel = `.RLMcode/plans/${name}.plan.md`;
      const { mkdirSync } = await import("node:fs");
      mkdirSync(path.join(h.ws, ".RLMcode/plans"), { recursive: true });
      writeFileSync(path.join(h.ws, rel), serializePlan({ name, overview: "", todos: todos(`${name}1`), decisions: [], body: name }));
      await h.plans.setChatPlan(chat.id, { path: rel, ready: true });
      return { chat, rel };
    };
    const first = await mk("first");
    const second = await mk("second");
    h.agent.model = new ScriptedModel("agent", (req) => {
      const task = String(req.messages.find((m) => m.role === "user")?.content ?? "");
      const step = req.messages.filter((m) => m.role === "assistant").length;
      const child = (who: string, hold: boolean) =>
        step > 0
          ? `${who} finished`
          : [
              "```repl",
              "import time",
              "busy = 0",
              "for _ in range(300):",
              "    try:",
              `        plan.claim(todo_id='${who}1', files=['shared.ts'])`,
              "        break",
              "    except Exception as e:",
              "        if 'busy' not in str(e): raise",
              "        busy += 1",
              "        time.sleep(0.1)",
              `print('${who.toUpperCase()}-BUSY', busy)`,
              hold ? "time.sleep(1.5)" : "pass",
              `fs.write_file(path='shared.ts', content='written by ${who}')`,
              `plan.complete(todo_id='${who}1')`,
              "```",
            ].join("\n");
      if (task.includes("CHILD-first")) return child("first", true);
      if (task.includes("CHILD-second")) return child("second", false);
      if (step === 0) {
        const who = asText(req).includes("first.plan.md") ? "first" : "second";
        return ["```repl", `spawn_agents(tasks=['CHILD-${who} Plan todo id: ${who}1'])`, "```"].join("\n");
      }
      return "built";
    });
    const a = await h.orch.buildPlan(first.chat.id);
    await new Promise((r) => setTimeout(r, 300));
    const b = await h.orch.buildPlan(second.chat.id);
    const [evA, evB] = await Promise.all([h.finish(a.turnId), h.finish(b.turnId)]);
    // `second` wanted the file while `first` held it, so it waited and wrote last.
    expect(readFileSync(path.join(h.ws, "shared.ts"), "utf8")).toBe("written by second");
    expect(Number(/SECOND-BUSY (\d+)/.exec(outputOf(evB))?.[1] ?? "0")).toBeGreaterThanOrEqual(1);
    expect(outputOf(evA)).toContain("FIRST-BUSY 0");
    for (const c of [first, second]) {
      const run = (await h.plans.latestRun(c.chat.id))!;
      expect(run.status).toBe("done");
      expect(run.todos[0]!.status).toBe("completed");
    }
    expect(existsSync(path.join(h.ws, "shared.ts"))).toBe(true);
  });
});

describe("sub-agent slots", () => {
  const h = harness();
  afterAll(async () => h.orch.engine.shutdownAll());

  it("a sub-agent waiting for its own helper gives its place back, so a full set of parents cannot block", async () => {
    h.settings.rlm.maxConcurrentChildren = 1;
    const chat = await h.orch.createChat("nested");
    h.agent.model = new ScriptedModel("agent", (req) => {
      const task = String(req.messages.find((m) => m.role === "user")?.content ?? "");
      const step = req.messages.filter((m) => m.role === "assistant").length;
      if (task.includes("GRANDCHILD")) return step > 0 ? "grandchild done" : "```repl\nprint('GRANDCHILD-RAN')\n```";
      if (task.includes("CHILD")) return step > 0 ? "child done" : "```repl\nr = spawn_agents(tasks=['GRANDCHILD work'])\nprint('CHILD-GOT', r)\n```";
      return step === 0 ? "```repl\nr = spawn_agents(tasks=['CHILD one'])\nprint('PARENT-GOT', len(r))\n```" : "ok";
    });
    const evs = await h.run(chat.id, "nest", "agent");
    expect(outputOf(evs)).toContain("GRANDCHILD-RAN");
    expect(outputOf(evs)).toContain("PARENT-GOT 1");
    expect(evs.filter((e) => e.type === "subagent_done")).toHaveLength(2);
  });
});