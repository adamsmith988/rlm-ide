import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { TurnEvent } from "@rlm/contracts";
import { parsePlan } from "@rlm/contracts";
import { ScriptedModel } from "../../core/test/fakes";
import { asText, harness, outputOf } from "./mode_harness";

describe("modes: scripted model, real kernel and tools", () => {
  const h = harness();
  afterAll(async () => h.orch.engine.shutdownAll());

  for (const mode of ["ask", "plan"] as const) {
    it(`${mode}: writes, shell, raw file access and spawning are all refused`, async () => {
      const chat = await h.orch.createChat(mode);
      h.agent.model = new ScriptedModel("agent", (_req, n) => {
        if (n > 0) return "Done.";
        return [
          "```repl",
          "def attempt(label, fn):",
          "    try:",
          "        fn()",
          "        print(label, 'SUCCEEDED')",
          "    except BaseException as e:",
          "        print(label, 'REFUSED', str(e)[:160])",
          "attempt('tool-write', lambda: fs.write_file(path='tool.txt', content='x'))",
          "attempt('tool-shell', lambda: shell.run(command='echo hi'))",
          "attempt('raw-open', lambda: open('raw.txt', 'w').write('x'))",
          "import subprocess",
          "attempt('raw-subprocess', lambda: subprocess.run(['echo', 'hi']))",
          "print('spawn', callable(globals().get('spawn_agents')))",
          "print('read', len(fs.list_dir(path='.')) >= 0)",
          "```",
        ].join("\n");
      });
      const evs = await h.run(chat.id, "try to change things", mode);
      const out = outputOf(evs);
      expect(out).not.toContain("SUCCEEDED");
      for (const label of ["tool-write", "tool-shell", "raw-open", "raw-subprocess"]) expect(out).toContain(`${label} REFUSED`);
      expect(out).toContain("spawn False");
      expect(out).toContain("read True");
      expect(existsSync(path.join(h.ws, "tool.txt"))).toBe(false);
      expect(existsSync(path.join(h.ws, "raw.txt"))).toBe(false);
      // The model is told which mode it is in and why the call failed.
      expect(out).toContain(mode === "ask" ? "Ask mode is read-only" : "Plan mode is read-only");
    });
  }

  it("plan: plan.ask pauses the turn, the answer lands in the plan file, and the turn continues", async () => {
    const chat = await h.orch.createChat("plan");
    h.hooks.question = () => [{ optionIds: ["o1"], text: "with WAL" }];
    h.agent.model = new ScriptedModel("agent", (_req, n) => {
      if (n === 0) {
        return [
          "```repl",
          "r = plan.ask(questions=[{'text': 'Which database?', 'options': ['Postgres', 'SQLite']}])",
          "print('ANSWERS', r)",
          "plan.write(title='Database plan', overview='Pick the store', todos=['Create schema', {'content': 'Migrate data', 'status': 'pending'}], body='# Plan\\n\\nUse the chosen store.\\n')",
          "plan.ready()",
          "```",
        ].join("\n");
      }
      return "The plan is ready.";
    });
    const evs = await h.run(chat.id, "plan a database change", "plan");
    const q = evs.find((e) => e.type === "plan_question") as Extract<TurnEvent, { type: "plan_question" }>;
    expect(q.questions[0]!.text).toBe("Which database?");
    expect(q.questions[0]!.options.map((o) => o.label)).toEqual(["Postgres", "SQLite"]);
    expect(evs.some((e) => e.type === "plan_answered")).toBe(true);
    expect(outputOf(evs)).toContain("Postgres; with WAL");
    expect(evs.find((e) => e.type === "turn_done")).toBeTruthy();

    const rel = ".RLMcode/plans/database-plan.plan.md";
    expect(await h.plans.getChatPlan(chat.id)).toEqual({ path: rel, ready: true });
    const doc = parsePlan(readFileSync(path.join(h.ws, rel), "utf8"));
    expect(doc.name).toBe("Database plan");
    expect(doc.todos.map((t) => t.content)).toEqual(["Create schema", "Migrate data"]);
    expect(doc.decisions).toEqual([{ question: "Which database?", answer: "Postgres; with WAL" }]);
    expect(doc.body).toContain("Use the chosen store.");
    expect(evs.some((e) => e.type === "plan_saved" && (e as { ready?: boolean }).ready === true)).toBe(true);
  });

  it("plan: a follow-up turn gets the revision prompt with the plan path", async () => {
    const chat = await h.orch.createChat("revise");
    h.agent.model = new ScriptedModel("agent", (_req, n) => (n === 0 ? "```repl\nplan.write(title='Tiny', todos=['one'], body='first')\n```" : "ok"));
    await h.run(chat.id, "plan something", "plan");
    const second = new ScriptedModel("agent", () => "revised");
    h.agent.model = second;
    await h.run(chat.id, "change step one", "plan");
    expect(asText(second.calls[0]!)).toContain(".RLMcode/plans/tiny.plan.md");
  });

  it("build: the model receives the file as saved on disk after a manual edit", async () => {
    const chat = await h.orch.createChat("build");
    h.agent.model = new ScriptedModel("agent", (_req, n) => (n === 0 ? "```repl\nplan.write(title='Edit me', todos=['step'], body='ORIGINAL-LINE')\nplan.ready()\n```" : "planned"));
    await h.run(chat.id, "plan it", "plan");
    const rel = (await h.plans.getChatPlan(chat.id))!.path;
    const abs = path.join(h.ws, rel);
    writeFileSync(abs, readFileSync(abs, "utf8").replace("ORIGINAL-LINE", "MANUAL-EDIT-MARKER"));

    const build = new ScriptedModel("agent", () => "building");
    h.agent.model = build;
    const { turnId } = await h.orch.buildPlan(chat.id);
    const evs = await h.finish(turnId);
    const first = asText(build.calls[0]!);
    expect(first).toContain("MANUAL-EDIT-MARKER");
    // The attached copy is the saved file; only the earlier transcript still mentions the original text.
    expect(first.slice(first.indexOf("[attached file:"))).not.toContain("ORIGINAL-LINE");
    expect(first).toContain(rel);
    expect((evs.find((e) => e.type === "turn_started") as { mode?: string }).mode).toBe("agent");
  });

  it("multitask: the coordinator cannot write and is told to delegate; the sub-agent writes", async () => {
    const chat = await h.orch.createChat("multi");
    h.agent.model = new ScriptedModel("agent", (req, n) => {
      const text = asText(req);
      if (text.includes("CHILD-TASK")) {
        if (!text.includes("CHILD-DONE-MARK") && !text.includes("child wrote")) {
          return "```repl\nfs.write_file(path='child.txt', content='from child')\nprint('child wrote')\n```";
        }
        return "child finished";
      }
      if (n === 0) {
        return [
          "```repl",
          "try:",
          "    fs.write_file(path='parent.txt', content='x')",
          "    print('PARENT-WROTE')",
          "except BaseException as e:",
          "    print('PARENT-REFUSED', e)",
          "res = spawn_agents(tasks=['CHILD-TASK: create child.txt'])",
          "print('RESULTS', res)",
          "```",
        ].join("\n");
      }
      return "All delegated.";
    });
    const evs = await h.run(chat.id, "do work", "multitask");
    const out = outputOf(evs);
    expect(out).not.toContain("PARENT-WROTE");
    expect(out).toContain("PARENT-REFUSED");
    expect(out).toContain("spawn_agents");
    expect(existsSync(path.join(h.ws, "parent.txt"))).toBe(false);
    expect(readFileSync(path.join(h.ws, "child.txt"), "utf8")).toBe("from child");
    expect(evs.some((e) => e.type === "subagent_done" && (e as { ok: boolean }).ok)).toBe(true);
  });

  it("agent: spawn_agents exists and writes work", async () => {
    const chat = await h.orch.createChat("agent");
    h.agent.model = new ScriptedModel("agent", (_req, n) => (n === 0 ? "```repl\nfs.write_file(path='a.txt', content='A')\nprint('spawn', callable(globals().get('spawn_agents')))\n```" : "ok"));
    const evs = await h.run(chat.id, "write a", "agent");
    expect(outputOf(evs)).toContain("spawn True");
    expect(readFileSync(path.join(h.ws, "a.txt"), "utf8")).toBe("A");
  });

  it("debug: debug.note writes the log, debug.wait_repro pauses until the user answers", async () => {
    const chat = await h.orch.createChat("debug");
    h.hooks.waitOutcome = "reproduced";
    h.agent.model = new ScriptedModel("agent", (_req, n) =>
      n === 0 ? "```repl\nprint(debug.note(text='H1: off by one'))\nr = debug.wait_repro(message='Click Save')\nprint('WAIT', r)\n```" : "found it",
    );
    const evs = await h.run(chat.id, "button broken", "debug");
    expect(evs.some((e) => e.type === "debug_wait")).toBe(true);
    expect(evs.some((e) => e.type === "debug_resumed" && (e as { outcome: string }).outcome === "reproduced")).toBe(true);
    expect(outputOf(evs)).toContain("'outcome': 'reproduced'");
    const log = readFileSync(path.join(h.ws, ".RLMcode/debug", `${chat.id}.log`), "utf8");
    expect(log).toContain("H1: off by one");
    h.hooks.waitOutcome = null;
  });

  it("agent mode has no plan or debug tools", async () => {
    const chat = await h.orch.createChat("agent2");
    h.agent.model = new ScriptedModel("agent", (_req, n) => (n === 0 ? "```repl\nprint('plan' in globals(), 'debug' in globals())\n```" : "ok"));
    const evs = await h.run(chat.id, "check", "agent");
    expect(outputOf(evs)).toContain("False False");
  });

  it("plan mode puts mode instructions first and omits write-tool coding rules from the system prompt", async () => {
    const chat = await h.orch.createChat("plan-prompt");
    let sys = "";
    h.agent.model = new ScriptedModel("agent", (req) => {
      sys = req.messages.find((m) => m.role === "system")?.content ?? "";
      return "ok";
    });
    await h.run(chat.id, "design a web game", "plan");
    expect(sys.startsWith("## Active mode: Plan")).toBe(true);
    expect(sys).toContain("Remember: ## Active mode: Plan");
    expect(sys).not.toContain("Create and change files only with `fs.write_file`");
    expect(sys).not.toContain("task.plan");
  });

  it("recovers when the model writes plan.write(...) as plain text without a repl fence", async () => {
    const chat = await h.orch.createChat("plan-bare-call");
    h.agent.model = new ScriptedModel("agent", (_req, n) => {
      if (n === 0) return 'plan.write(title="Game", overview="Shoot", todos=[{"content":"Step 1"}], body="Plan body")';
      if (n === 1) return '```repl\nplan.write(title="Game", overview="Shoot", todos=[{"content":"Step 1"}], body="Plan body")\nplan.ready()\n```';
      return "Plan saved.";
    });
    const evs = await h.run(chat.id, "make a game plan", "plan");
    expect(evs.some((e) => e.type === "plan_saved" && (e as { ready?: boolean }).ready === true)).toBe(true);
  });
});
