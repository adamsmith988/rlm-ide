import { promises as fs } from "node:fs";
import path from "node:path";
import {
  PLAN_DIR,
  PLAN_EXT,
  RLMCODE_DIR,
  normalizeTodos,
  parsePlan,
  planTitle,
  serializePlan,
  slugifyPlan,
  uniqueSlug,
  type DebugWaitOutcome,
  type PlanAnswer,
  type PlanDecision,
  type PlanDoc,
  type PlanQuestion,
} from "@rlm/contracts";
import { PLAN_RUN_GROUP, relativeToRoot, type ChatPlanRef, type PlanStorePort, type ToolImpl, type ToolDescriptor } from "@rlm/core";
import { resolveInside } from "../fs/confine";
import { readPlanFileSafe, withFileQueue, writeFileAtomic } from "./plan_file_sync";

/** A chat's plan file: workspace-relative path with forward slashes, and whether the agent called `plan.ready`. */
export type ChatPlan = ChatPlanRef;

export interface PlanHostServices {
  /** Chat→plan mapping, runs, todo claims and answers waiting for the file: all in the database. */
  store: PlanStorePort;
  /** Shows the questions and waits; null when the turn was stopped first. */
  ask(turnId: string, questions: PlanQuestion[], signal: AbortSignal): Promise<PlanAnswer[] | null>;
  /** Tells the UI the plan file changed. */
  saved(turnId: string, info: { path: string; name: string; ready: boolean }): void;
}

export interface DebugHostServices {
  wait(turnId: string, message: string, signal: AbortSignal): Promise<{ outcome: DebugWaitOutcome; note?: string }>;
}

const WAIT_TIMEOUT_SEC = 6 * 60 * 60;

function tool(d: Omit<ToolDescriptor, "timeoutSec"> & { timeoutSec?: number }, run: ToolImpl["run"]): ToolImpl {
  return { descriptor: { timeoutSec: 30, ...d }, run };
}

const toPosix = (p: string) => p.split(path.sep).join("/");

async function exists(abs: string): Promise<boolean> {
  return fs.access(abs).then(
    () => true,
    () => false,
  );
}

const readPlanFile = readPlanFileSafe;

function questionList(raw: unknown): PlanQuestion[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("questions must be a non-empty list of dicts: {text, options, free_text}");
  if (raw.length > 12) throw new Error("ask at most 12 questions at once");
  return raw.map((item, qi) => {
    const o = typeof item === "string" ? { text: item } : (item as Record<string, unknown>);
    const text = String(o?.text ?? o?.question ?? "").trim();
    if (!text) throw new Error(`question ${qi + 1} has no text`);
    const options = (Array.isArray(o.options) ? o.options : [])
      .map((x) => (typeof x === "string" ? x : String((x as Record<string, unknown>)?.label ?? "")))
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 8)
      .map((label, oi) => ({ id: `o${oi + 1}`, label }));
    const freeText = o.free_text === undefined ? true : Boolean(o.free_text);
    if (!options.length && !freeText) throw new Error(`question ${qi + 1} needs options or free_text=True`);
    return { id: `q${qi + 1}`, text, options, allowFreeText: freeText || options.length === 0, multiple: Boolean(o.multiple) };
  });
}

function answerText(q: PlanQuestion, a: PlanAnswer | undefined): string {
  if (!a) return "(no answer)";
  const picked = a.optionIds.map((id) => q.options.find((o) => o.id === id)?.label).filter((x): x is string => !!x);
  const parts = [...picked, ...(a.text?.trim() ? [a.text.trim()] : [])];
  return parts.join("; ") || "(no answer)";
}

export function createPlanTools(svc: PlanHostServices): ToolImpl[] {
  const planFile = async (chatId: string, root: string): Promise<{ rel: string; abs: string; ready: boolean } | null> => {
    const p = await svc.store.getChatPlan(chatId);
    if (!p) return null;
    const abs = resolveInside(root, p.path);
    return { rel: p.path, abs, ready: p.ready };
  };

  return [
    tool(
      {
        id: "plan.write",
        group: "plan",
        description:
          "Create or replace this chat's plan file (.RLMcode/plans/<name>.plan.md). Always pass the complete plan: title, overview, every todo and the whole markdown body. It is the only file Plan mode may write; the user sees it in the editor and can change it.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string", description: "Short name of the work; it becomes the file name the first time" },
            overview: { type: "string", description: "One or two sentences: the goal and the approach", default: "" },
            todos: { type: "array", description: "Steps in order: dicts {content, status?, files?}: status pending|in_progress|completed|cancelled; files (list of paths or folders ending in /) the step may change, so parallel Build can keep steps apart", items: { type: "object" }, default: [] },
            body: { type: "string", description: "The plan as markdown: context, decisions, approach per step, risks, verification", default: "" },
          },
          required: ["title"],
        },
        returns: "dict(path, name, todos)",
        sideEffects: false,
      },
      async (a, ctx) => {
        const title = String(a.title).trim();
        if (!title) throw new Error("title must not be empty");
        const todos = normalizeTodos((Array.isArray(a.todos) ? a.todos : []).map((t) => (typeof t === "string" ? { content: t } : (t as Record<string, unknown>))));
        const existing = await planFile(ctx.chatId, ctx.workspaceRoot);
        const build = async (abs: string, previous: PlanDecision[]): Promise<void> => {
          const decisions = [...previous, ...(await svc.store.takeDecisions(ctx.chatId))];
          const doc: PlanDoc = { name: title, overview: String(a.overview ?? "").trim(), todos, decisions, body: String(a.body ?? "") };
          await writeFileAtomic(abs, serializePlan(doc));
        };
        let rel: string;
        if (existing && (await exists(existing.abs))) {
          rel = existing.rel;
          // One writer per file: the host's todo-state updates and the agent's rewrite never interleave.
          await withFileQueue(existing.abs, async () => build(existing.abs, (await readPlanFile(existing.abs))?.decisions ?? []));
        } else {
          const dirAbs = resolveInside(ctx.workspaceRoot, PLAN_DIR);
          rel = await withFileQueue(dirAbs, async () => {
            await fs.mkdir(dirAbs, { recursive: true });
            const names = new Set(await fs.readdir(dirAbs).catch(() => [] as string[]));
            const slug = uniqueSlug(slugifyPlan(title), (c) => names.has(`${c}${PLAN_EXT}`));
            const relPath = `${PLAN_DIR}/${slug}${PLAN_EXT}`;
            await build(resolveInside(ctx.workspaceRoot, relPath), []);
            return relPath;
          });
        }
        await svc.store.setChatPlan(ctx.chatId, { path: rel, ready: false });
        svc.saved(ctx.turnId, { path: rel, name: title, ready: false });
        return { path: rel, name: title, todos: todos.length };
      },
    ),
    tool(
      {
        id: "plan.ask",
        group: "plan",
        description:
          "Ask the user questions before planning and wait for the answers. Each question is a dict: text, options (list of short strings; put your recommendation first), free_text (bool, default True: the user may type an answer), multiple (bool, several options allowed). Put every open question in one call. Returns a list of dicts {question, answer}; the answers are also saved in the plan file.",
        parameters: { type: "object", properties: { questions: { type: "array", description: "Questions: dicts {text, options, free_text, multiple}", items: { type: "object" } } }, required: ["questions"] },
        returns: "list[dict(question, answer)]",
        sideEffects: false,
        timeoutSec: WAIT_TIMEOUT_SEC,
        waitsForUser: true,
      },
      async (a, ctx) => {
        const questions = questionList(a.questions);
        const answers = await svc.ask(ctx.turnId, questions, ctx.signal);
        if (!answers) throw new Error("the user stopped the turn before answering");
        const out = questions.map((q) => ({ question: q.text, answer: answerText(q, answers.find((x) => x.questionId === q.id)) }));
        const existing = await planFile(ctx.chatId, ctx.workspaceRoot);
        const doc = existing ? await readPlanFile(existing.abs) : null;
        let saved = false;
        if (existing && doc) {
          saved = await withFileQueue(existing.abs, async () => {
            const fresh = await readPlanFile(existing.abs);
            if (!fresh) return false;
            fresh.decisions.push(...out);
            await writeFileAtomic(existing.abs, serializePlan(fresh));
            return true;
          });
        }
        if (!saved) await svc.store.addDecisions(ctx.chatId, out);
        return out;
      },
    ),
    tool(
      {
        id: "plan.ready",
        group: "plan",
        description: "Mark the plan complete. The user can then press Build. Call it once, after the last plan.write.",
        parameters: { type: "object", properties: {} },
        returns: "dict(path, name)",
        sideEffects: false,
      },
      async (_a, ctx) => {
        const existing = await planFile(ctx.chatId, ctx.workspaceRoot);
        const doc = existing ? await readPlanFile(existing.abs) : null;
        if (!existing || !doc) throw new Error("there is no plan file yet: write it with plan.write first");
        await svc.store.setChatPlan(ctx.chatId, { path: existing.rel, ready: true });
        const name = planTitle(doc, existing.rel);
        svc.saved(ctx.turnId, { path: existing.rel, name, ready: true });
        return { path: existing.rel, name };
      },
    ),
    tool(
      {
        id: "plan.claim",
        group: PLAN_RUN_GROUP,
        description:
          "Plan run only. Take a todo and lease the files it will change. files: every file or folder (a folder ends with '/') you will write, including the tests of those files. Writing a file you have not claimed is refused. A refusal names the holder of an overlapping file: do another todo or try again after plan.status() shows it completed.",
        parameters: {
          type: "object",
          properties: {
            todo_id: { type: "string", description: "The todo id from the plan" },
            files: { type: "array", description: "Paths relative to the project root; folders end with '/'", items: { type: "string" } },
          },
          required: ["todo_id", "files"],
        },
        returns: "dict(todo_id, status, files)",
        sideEffects: false,
      },
      async (a, ctx) => {
        const files = (Array.isArray(a.files) ? a.files : [a.files]).map((f) => relativeToRoot(ctx.workspaceRoot, String(f ?? "")));
        const r = await svc.store.claim({ chatId: ctx.chatId, todoId: String(a.todo_id).trim(), agentId: ctx.agentId ?? "main", files });
        if (!r.ok) throw new Error(`${r.retry ? "busy: " : ""}${r.error}`);
        return { todo_id: r.value.id, status: r.value.status, files: r.value.files };
      },
    ),
    tool(
      {
        id: "plan.complete",
        group: PLAN_RUN_GROUP,
        description:
          "Plan run only. Finish a todo you claimed: outcome 'completed' (the step is done and checked) or 'released' (you cannot finish it; it returns to pending and its files are free). note: one or two sentences on what changed or why you stopped.",
        parameters: {
          type: "object",
          properties: {
            todo_id: { type: "string", description: "The todo id you claimed" },
            outcome: { type: "string", description: "completed or released", enum: ["completed", "released"], default: "completed" },
            note: { type: "string", description: "What changed, or why you stopped", default: "" },
          },
          required: ["todo_id"],
        },
        returns: "dict(todo_id, status)",
        sideEffects: false,
      },
      async (a, ctx) => {
        const outcome = a.outcome === "released" ? "released" : "completed";
        const r = await svc.store.complete({ chatId: ctx.chatId, todoId: String(a.todo_id).trim(), agentId: ctx.agentId ?? "main", outcome, note: String(a.note ?? "") });
        if (!r.ok) throw new Error(r.error);
        return { todo_id: r.value.id, status: r.value.status };
      },
    ),
    tool(
      {
        id: "plan.status",
        group: PLAN_RUN_GROUP,
        description: "Plan run only. Every todo of the running plan with its state, the agent holding it, and the files leased.",
        parameters: { type: "object", properties: {} },
        returns: "dict(path, todos=[dict(id, content, status, agent, files, note)])",
        sideEffects: false,
      },
      async (_a, ctx) => {
        const run = await svc.store.activeRun(ctx.chatId);
        if (!run) throw new Error("there is no active plan run in this chat");
        return { path: run.path, todos: run.todos.map((t) => ({ id: t.id, content: t.content, status: t.status, agent: t.agentId, files: t.files, note: t.note })) };
      },
    ),  ];
}

export function debugLogPath(chatId: string): string {
  return `${RLMCODE_DIR}/debug/${chatId.replace(/[^\w.-]+/g, "_")}.log`;
}

export function createDebugTools(svc: DebugHostServices): ToolImpl[] {
  return [
    tool(
      {
        id: "debug.note",
        group: "debug",
        description: "Append a finding to this chat's debug log (.RLMcode/debug/<chat>.log): what you saw, which hypothesis it supports or rules out. Returns the log path.",
        parameters: { type: "object", properties: { text: { type: "string", description: "The finding, one or a few lines" } }, required: ["text"] },
        returns: "str",
        sideEffects: false,
      },
      async (a, ctx) => {
        const rel = debugLogPath(ctx.chatId);
        const abs = resolveInside(ctx.workspaceRoot, rel);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await fs.appendFile(abs, `[${new Date().toISOString()}] NOTE ${String(a.text).trim()}\n`, "utf8");
        return toPosix(rel);
      },
    ),
    tool(
      {
        id: "debug.wait_repro",
        group: "debug",
        description:
          "Pause the turn so the user can reproduce the problem (or confirm a fix). message says exactly what to do or check. Returns dict(outcome, note): outcome is 'reproduced', 'fixed' or 'skipped'; note is what the user added.",
        parameters: { type: "object", properties: { message: { type: "string", description: "Exact steps for the user, and what you will look at afterwards" } }, required: ["message"] },
        returns: "dict(outcome, note)",
        sideEffects: false,
        timeoutSec: WAIT_TIMEOUT_SEC,
        waitsForUser: true,
      },
      async (a, ctx) => {
        const r = await svc.wait(ctx.turnId, String(a.message).trim(), ctx.signal);
        if (r.outcome === "skipped" && ctx.signal.aborted) throw new Error("the user stopped the turn");
        return { outcome: r.outcome, note: r.note ?? "" };
      },
    ),
  ];
}
