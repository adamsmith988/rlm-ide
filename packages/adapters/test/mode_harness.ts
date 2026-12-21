import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { defaultSettings, parsePlan, type AgentMode, type Settings, type TurnEvent } from "@rlm/contracts";
import { Orchestrator, type ChatModelPort, type ChatRequest, type EmbeddingPort } from "@rlm/core";
import { HashEmbedder, ScriptedModel, clock, log, prompts, status } from "../../core/test/fakes";
import {
  createBuiltinTools,
  createPlanFileSync,
  FileSnapshotStore,
  openDb,
  ProcessManager,
  PythonKernelFactory,
  SqliteConversationRepo,
  SqliteEditJournal,
  SqliteMemoryStore,
  SqlitePinnedFacts,
  SqlitePlanStore,
  ToolRegistry,
  Workspace,
  resolveInside,
} from "../src";

const ROOT = path.resolve(__dirname, "../../..");

interface QuestionHook {
  (e: Extract<TurnEvent, { type: "plan_question" }>): { optionIds: string[]; text?: string }[] | null;
}

export function harness() {
  const ws = mkdtempSync(path.join(tmpdir(), "rlm-mode-ws-"));
  const data = mkdtempSync(path.join(tmpdir(), "rlm-mode-data-"));
  const db = openDb(path.join(data, "app.db"), null);
  const settings: Settings = defaultSettings();
  settings.rlm.sandboxNoNetwork = true;
  const pm = new ProcessManager();
  const workspace = new Workspace(pm);
  workspace.set(ws);
  const repo = new SqliteConversationRepo(db);
  const plans = new SqlitePlanStore(db);
  const events: TurnEvent[] = [];
  const hooks: { question: QuestionHook | null; waitOutcome: "reproduced" | "fixed" | null } = { question: null, waitOutcome: null };
  // eslint-disable-next-line prefer-const
  let orch: Orchestrator;
  const tools = new ToolRegistry(
    createBuiltinTools({
      processes: pm,
      shellTimeoutSec: () => 30,
      editorState: () => ({}),
      searchSession: async (c, q, l) => repo.searchTurns(c, q, l),
      plan: {
        store: plans,
        ask: (turnId, q, signal) => orch.runner.askQuestions(turnId, q, signal),
        saved: (turnId, info) => events.push({ type: "plan_saved", turnId, ...info } as TurnEvent),
      },
      debug: { wait: (turnId, message, signal) => orch.runner.waitForUser(turnId, message, signal) },
    }),
  );
  const embedder = new HashEmbedder();
  const agent: { model: ChatModelPort } = { model: new ScriptedModel("agent", () => "hello") };
  const summarizer: { model: ChatModelPort } = { model: new ScriptedModel("sum", () => "[]") };
  orch = new Orchestrator({
    settings: { get: () => settings },
    updateSettings: (p) => Object.assign(settings, p),
    router: {
      chat: async (role) => (role === "agent" ? agent.model : summarizer.model),
      embedder: async () => embedder as EmbeddingPort,
      modelIdFor: () => "test-model",
    },
    catalog: { limits: async () => ({ contextLength: 32000, maxOutputTokens: 2000 }) },
    conversations: repo,
    memoryStore: new SqliteMemoryStore(db),
    pinned: new SqlitePinnedFacts(db),
    snapshots: new FileSnapshotStore(path.join(data, "snap")),
    edits: new SqliteEditJournal(db),
    kernels: new PythonKernelFactory({
      workerScript: path.join(ROOT, "python/rlm_worker/worker.py"),
      pythonCandidates: [process.env.RLM_PYTHON ?? "", "python3", "python"],
      sandboxNoNetwork: () => true,
      memoryMb: () => 2048,
      log,
    }),
    tools,
    prompts,
    workspace,
    clock,
    log,
    status,
    plans: { get: async (id) => plans.getChatPlan(id) },
    planRuns: plans,
    planFiles: createPlanFileSync(),
    broadcast: (e) => {
      events.push(e);
      if (e.type === "approval_request") setTimeout(() => orch.runner.resolveApproval(e.approvalId, true, "once"), 5);
      if (e.type === "plan_question") {
        const answers = hooks.question?.(e);
        if (answers) setTimeout(() => orch.runner.resolveQuestion(e.questionId, e.questions.map((q, i) => ({ questionId: q.id, ...(answers[i] ?? { optionIds: [] }) }))), 5);
      }
      if (e.type === "debug_wait" && hooks.waitOutcome) setTimeout(() => orch.runner.resolveWait(e.waitId, hooks.waitOutcome!, "it broke"), 5);
    },
    readMention: async (p) => readFileSync(resolveInside(ws, p), "utf8"),
  });
  const finish = async (turnId: string) => {
    for (let i = 0; i < 400; i++) {
      if (events.some((e) => e.turnId === turnId && (e.type === "turn_done" || e.type === "turn_error" || e.type === "turn_cancelled"))) return events.filter((e) => e.turnId === turnId);
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`turn did not finish: ${JSON.stringify(events.filter((e) => e.turnId === turnId).map((e) => e.type))}`);
  };
  return {
    orch,
    ws,
    agent,
    events,
    hooks,
    plans,
    settings,
    db,
    repo,
    data,
    finish,
    async run(chatId: string, text: string, mode: AgentMode) {
      const { turnId } = await orch.send({ chatId, text, editorContext: {}, mode });
      return finish(turnId);
    },
  };
}

export const outputOf = (evs: TurnEvent[]) => evs.filter((e) => e.type === "cell_output").map((e) => (e as { text: string }).text).join("");
export const asText = (req: ChatRequest) => JSON.stringify(req.messages);
const lastIsToolResult = (req: ChatRequest) => req.messages.length > 2;
void lastIsToolResult;

