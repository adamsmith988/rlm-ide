import { parsePlan, planFingerprint, serializePlan, type AgentMode, type ChatSummary, type PlanAnswer, type StoredMessage, type TurnEvent, type TurnEventBody } from "@rlm/contracts";

/** In-memory chat for the browser preview: scripted turns for each mode so the mode UI can be exercised without Electron. */
export const UNHANDLED = Symbol("unhandled");

type Listener = (ev: TurnEvent) => void;
const listeners = new Set<Listener>();
const chats: ChatSummary[] = [];
const history = new Map<string, StoredMessage[]>();
const files = new Map<string, string>();
const plans = new Map<string, { path: string; ready: boolean }>();
const pendingQuestions = new Map<string, { turnId: string; chatId: string; text: string }>();
const pendingWaits = new Map<string, { turnId: string; chatId: string }>();
const turns = new Map<string, { chatId: string; events: TurnEvent[]; done: boolean; text: string }>();
/** The preview's plan runs: the todo states the host would keep in its database. */
const runs = new Map<string, { id: string; path: string; status: "running" | "done" | "error" | "cancelled"; fingerprint: string; todos: Map<string, { status: string; agentId: string | null }> }>();

export const PREVIEW_DONE_REL = ".RLMcode/plans/done.plan.md";
export const PREVIEW_MARKS_REL = ".RLMcode/plans/marks.plan.md";
export const PREVIEW_DONE_TEXT = serializePlan({
  name: "Done plan",
  overview: "Finished",
  todos: [
    { id: "one", content: "Write the notes", status: "completed" },
    { id: "two", content: "Ship it", status: "completed" },
  ],
  decisions: [],
  body: "All done.\n",
});
export const PREVIEW_MARKS_TEXT = serializePlan({
  name: "Working plan",
  overview: "In progress",
  todos: [
    { id: "one", content: "Write the notes", status: "completed" },
    { id: "two", content: "Change the screen", status: "in_progress" },
    { id: "three", content: "Verify it", status: "pending" },
  ],
  decisions: [],
  body: "Still going.\n",
});
let seq = 0;
let n = 0;
const id = (p: string) => `${p}-${++n}`;

export function subscribe(cb: Listener): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function emit(turnId: string, body: TurnEventBody) {
  const ev = { ...body, turnId, seq: seq++, ts: Date.now() } as TurnEvent;
  const t = turns.get(turnId);
  if (t) {
    t.events.push(ev);
    if (body.type === "turn_done") {
      t.done = true;
      t.text = body.finalText;
    }
  }
  for (const l of listeners) l(ev);
}

const later = (ms: number, fn: () => void) => void setTimeout(fn, ms);

function say(turnId: string, text: string) {
  emit(turnId, { type: "text_delta", text });
  emit(turnId, { type: "turn_done", finalText: text });
}

function writePlan(chatId: string, turnId: string, decisions: { question: string; answer: string }[]) {
  const rel = ".RLMcode/plans/preview-plan.plan.md";
  const path = `D:/RLM/web-preview-workspace/${rel}`;
  const prev = files.get(path);
  const doc = prev ? parsePlan(prev) : null;
  files.set(
    path,
    serializePlan({
      name: "Preview plan",
      overview: "A plan written by the browser preview.",
      todos: [
        { id: "t1", content: "Read the code", status: "completed" },
        { id: "t2", content: "Make the change", status: "in_progress" },
        { id: "t3", content: "Verify it", status: "pending" },
      ],
      decisions: [...(doc?.decisions ?? []), ...decisions],
      body: "# Preview plan\n\n## Steps\n\n- [x] Read the code\n- [ ] Make the change\n- [ ] Verify it\n\n| Area | Risk |\n| --- | --- |\n| UI | low |\n",
    }),
  );
  plans.set(chatId, { path: rel, ready: true });
  emit(turnId, { type: "plan_saved", path: rel, name: "Preview plan", ready: true });
}

function runTurn(chatId: string, text: string, mode: AgentMode, script?: (turnId: string) => void, planBuild?: { path: string; name?: string }): { turnId: string } {
  const turnId = id("turn");
  const list = history.get(chatId) ?? [];
  list.push({ id: `${turnId}:u`, chatId, turnId, role: "user", text, createdAt: Date.now(), status: "done", mode, ...(planBuild ? { planBuild } : {}) });
  history.set(chatId, list);
  turns.set(turnId, { chatId, events: [], done: false, text: "" });
  later(30, () => {
    emit(turnId, { type: "turn_started", chatId, userText: text, model: "preview-model", mode, ...(planBuild ? { planBuild } : {}) });
    if (script) {
      later(100, () => script(turnId));
    } else if (mode === "plan") {
      later(150, () =>
        emit(turnId, {
          type: "plan_question",
          questionId: (() => {
            const q = id("pq");
            pendingQuestions.set(q, { turnId, chatId, text });
            return q;
          })(),
          questions: [
            { id: "q1", text: "Which database should the plan target?", options: [{ id: "o1", label: "Postgres" }, { id: "o2", label: "SQLite" }], allowFreeText: true },
            { id: "q2", text: "Which parts are in scope?", options: [{ id: "o1", label: "API" }, { id: "o2", label: "UI" }, { id: "o3", label: "Docs" }], allowFreeText: false, multiple: true },
          ],
        }),
      );
    } else if (mode === "debug") {
      later(150, () => {
        const w = id("dw");
        pendingWaits.set(w, { turnId, chatId });
        emit(turnId, { type: "debug_wait", waitId: w, message: "Open the page, press Save and tell me when the error appears." });
      });
    } else if (mode === "multitask") {
      later(100, () => {
        emit(turnId, { type: "subagent_started", agentId: "agent-1", parentPath: [], task: "Create the settings page" });
        later(150, () => {
          emit(turnId, { type: "subagent_done", agentId: "agent-1", ok: true, result: "done" });
          say(turnId, "Delegated and finished.");
        });
      });
    } else {
      later(100, () => say(turnId, `Preview reply in ${mode} mode.`));
    }
  });
  return { turnId };
}

/** Two sub-agents take the open todos one after the other (they share a file, so the second waits), then the run ends. */
function buildScript(chatId: string, turnId: string, rel: string, run: { id: string; status: string; todos: Map<string, { status: string; agentId: string | null }> }) {
  const open = [...run.todos.entries()].filter(([, v]) => v.status === "pending").map(([k]) => k);
  const setTodo = (todoId: string, status: "pending" | "in_progress" | "completed" | "cancelled", agentId: string | null) => {
    run.todos.set(todoId, { status, agentId });
    emit(turnId, { type: "plan_todo", path: rel, runId: run.id, todoId, status, agentId });
    const abs = `D:/RLM/web-preview-workspace/${rel}`;
    const doc = parsePlan(files.get(abs) ?? "");
    const t = doc.todos.find((x) => x.id === todoId);
    if (t) {
      t.status = status;
      files.set(abs, serializePlan(doc));
    }
  };
  const step = (i: number) => {
    const todoId = open[i];
    if (!todoId) {
      run.status = "done";
      emit(turnId, { type: "plan_run", path: rel, runId: run.id, status: "done" });
      say(turnId, `Built ${open.length} todo(s).`);
      return;
    }
    const agentId = `agent-${i + 1}`;
    emit(turnId, { type: "subagent_started", agentId, parentPath: [], task: `Plan todo id: ${todoId}\nImplement this step.` });
    setTodo(todoId, "in_progress", agentId);
    later(700, () => {
      setTodo(todoId, "completed", agentId);
      emit(turnId, { type: "subagent_done", agentId, ok: true, result: "done" });
      later(150, () => step(i + 1));
    });
  };
  step(0);
}

/** The preview keeps files under absolute paths; project-relative paths (as the real host sends them) map onto the same entries. */
const absPath = (p: string) => (/^[A-Za-z]:|^\//.test(p) ? p : `D:/RLM/web-preview-workspace/${p.replace(/^\.?\//, "")}`);

export function handle(channel: string, payload: unknown): unknown {
  const p = (payload ?? {}) as Record<string, unknown>;
  switch (channel) {
    case "chat:list":
      return [...chats];
    case "chat:create": {
      const c: ChatSummary = { id: id("chat"), title: String(p.title ?? "New chat"), createdAt: Date.now(), updatedAt: Date.now(), workspaceId: null };
      chats.unshift(c);
      const done = parsePlan(PREVIEW_DONE_TEXT);
      files.set(`D:/RLM/web-preview-workspace/${PREVIEW_DONE_REL}`, PREVIEW_DONE_TEXT);
      plans.set(c.id, { path: PREVIEW_DONE_REL, ready: true });
      runs.set(c.id, {
        id: "preview-done",
        path: PREVIEW_DONE_REL,
        status: "done",
        fingerprint: planFingerprint(done),
        todos: new Map(done.todos.map((t) => [t.id, { status: t.status, agentId: null }])),
      });
      return c;
    }
    case "chat:delete": {
      const cid = String(p.chatId);
      const idx = chats.findIndex((c) => c.id === cid);
      if (idx >= 0) chats.splice(idx, 1);
      history.delete(cid);
      plans.delete(cid);
      runs.delete(cid);
      return true;
    }
    case "chat:messages":
      return (history.get(String(p.chatId)) ?? []).flatMap((m) => {
        const t = turns.get(m.turnId);
        if (!t) return [m];
        return [m, { id: `${m.turnId}:a`, chatId: m.chatId, turnId: m.turnId, role: "assistant" as const, text: t.text, createdAt: m.createdAt, status: t.done ? ("done" as const) : ("running" as const), events: t.events, mode: m.mode }];
      });
    case "chat:activeTurn":
      return [...turns.entries()].find(([, t]) => t.chatId === String(p.chatId) && !t.done)?.[0] ?? null;
    case "chat:send":
      return runTurn(String(p.chatId), String(p.text ?? ""), (p.mode as AgentMode) ?? "agent");
    case "chat:answer": {
      const q = pendingQuestions.get(String(p.questionId));
      // An answer belongs to the chat that asked.
      if (!q || q.chatId !== String(p.chatId)) return false;
      pendingQuestions.delete(String(p.questionId));
      const answers = (p.answers as PlanAnswer[]) ?? [];
      const text = answers.map((a) => [...a.optionIds, a.text ?? ""].filter(Boolean).join("+")).join(" | ");
      emit(q.turnId, { type: "plan_answered", questionId: String(p.questionId), answers });
      later(120, () => {
        writePlan(q.chatId, q.turnId, [{ question: "Preview questions", answer: text || "(none)" }]);
        say(q.turnId, "The plan is ready.");
      });
      return true;
    }
    case "chat:debugContinue": {
      const w = pendingWaits.get(String(p.waitId));
      if (!w || w.chatId !== String(p.chatId)) return false;
      pendingWaits.delete(String(p.waitId));
      emit(w.turnId, { type: "debug_resumed", waitId: String(p.waitId), outcome: p.outcome as "reproduced", note: p.note as string | undefined });
      later(100, () => say(w.turnId, `Thanks (${String(p.outcome)}).`));
      return true;
    }
    case "plan:get": {
      const pl = plans.get(String(p.chatId));
      if (!pl) return null;
      const doc = parsePlan(files.get(`D:/RLM/web-preview-workspace/${pl.path}`) ?? "");
      const run = runs.get(String(p.chatId));
      const live = run && run.path === pl.path ? run : null;
      const todos = doc.todos.map((t) => {
        const r = live?.status === "running" ? live.todos.get(t.id) : undefined;
        return { ...t, status: (r?.status ?? t.status) as typeof t.status, agentId: r?.agentId ?? null, note: "" };
      });
      return { path: pl.path, name: doc.name, overview: doc.overview, ready: pl.ready, fingerprint: planFingerprint(doc), todos, run: live ? { id: live.id, status: live.status, fingerprint: live.fingerprint } : null };
    }
    case "plan:build": {
      const pl = plans.get(String(p.chatId));
      const chatId = String(p.chatId);
      // The card passes the path as the preview's plan_saved event gave it (absolute); the real host uses project-relative paths.
      const given = String(p.path ?? pl?.path);
      const rel = given.replace(/^D:\/RLM\/web-preview-workspace\//, "");
      const abs = `D:/RLM/web-preview-workspace/${rel}`;
      // Build reads the file as saved: the preview mirrors that by taking the todos from the stored text.
      const doc = parsePlan(files.get(abs) ?? "");
      const run = { id: id("run"), path: rel, status: "running" as const, fingerprint: planFingerprint(doc), todos: new Map(doc.todos.map((t) => [t.id, { status: t.status === "completed" || t.status === "cancelled" ? t.status : "pending", agentId: null as string | null }])) };
      runs.set(chatId, run);
      const name = doc.name || rel;
      return runTurn(chatId, `Build plan: ${name} (${rel})`, "agent", (turnId) => buildScript(chatId, turnId, rel, run), { path: rel, name });
    }
    case "rlmcode:copyPlan":
      return { path: ".RLMcode/plans/preview-plan.plan.md", copied: false };
    case "rlmcode:copyChat":
      return { path: ".RLMcode/chats/preview-chat.md" };
    case "fs:readFile": {
      const f = files.get(absPath(String(p.path)));
      return f === undefined ? UNHANDLED : { content: f, binary: false };
    }
    case "fs:writeFile":
      files.set(absPath(String(p.path)), String(p.content ?? ""));
      return true;
    default:
      return UNHANDLED;
  }
}
