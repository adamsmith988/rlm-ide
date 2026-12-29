import { mkdirSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { IdeApp, turnMetrics, REPO } from "./lib/app.mjs";

const KEY = process.env.RLM_API_KEY;
if (!KEY) throw new Error("RLM_API_KEY required");
process.env.RLM_API_PROVIDER = "sepidour";
process.env.DISPLAY = process.env.DISPLAY || ":1";

const ws = process.env.RLM_MAKE_WS || "/home/iii/Desktop/qwen-app-build";
const dir = path.join(REPO, "evals/results", "sepidour-make-app2");
mkdirSync(ws, { recursive: true });
mkdirSync(dir, { recursive: true });
if (!existsSync(path.join(ws, ".git"))) execFileSync("git", ["init", "-q"], { cwd: ws });
writeFileSync(path.join(ws, "NOTES.md"), "# Demo workspace\nAsk the agent to build the app here.\n");

const settings = {
  providers: [
    { id: "builtin", kind: "local_onnx", label: "Built-in (local)", baseUrl: "", hasKey: false },
    { id: "sepidour", kind: "openai_compat", label: "Sepidour", baseUrl: "https://api.ai.sepidour.ir/v1", hasKey: true, protocol: "openai-chat" },
  ],
  models: [
    { id: "builtin:bge-m3", providerId: "builtin", name: "bge-m3", label: "bge-m3 (local)", kind: "embed", contextLength: 8192, maxOutputTokens: null, dim: 1024 },
    { id: "sepidour:qwen4-35", providerId: "sepidour", name: "qwen4-35", label: "qwen4-35 (Sepidour)", kind: "chat", contextLength: 32768, maxOutputTokens: 4096, dim: null },
  ],
  roles: { agent: "sepidour:qwen4-35", summarizer: "", embed: "builtin:bge-m3", agentFallbacks: [] },
  tools: {
    workspaceAllow: ["*"],
    autoApplyEdits: true,
    applyEdits: "auto",
    approvalMode: "workspace",
  },
  autoUpdate: false,
};

const exe = path.join(REPO, "apps/desktop/release/0.2.1/linux-unpacked/rlm-ide");
const app = new IdeApp({
  exe,
  userData: path.join(dir, "userdata"),
  workspace: ws,
  settings,
  port: Number(process.env.RLM_CDP_PORT || 9334),
  logFile: path.join(dir, "app.log"),
});

const prompt = `Build a small local web app in this workspace right now.
Create:
- index.html — a counter UI with + and − buttons, a big number, nice CSS
- app.js — the click logic
- README.md — one paragraph how to open it
Do not only describe the files. Write them with tools. Then stop.`;

try {
  const t0 = Date.now();
  await app.start();
  console.log("GUI up, sending prompt");
  const turn = await app.ask(prompt, {
    timeoutMs: 180000,
    onApproval: async (e) => {
      console.log("approval", e.call?.toolId);
      return true;
    },
  });
  const m = turnMetrics(turn);
  const files = readdirSync(ws).filter((f) => f !== ".git");
  const evTypes = {};
  for (const e of turn.events || []) evTypes[e.type] = (evTypes[e.type] || 0) + 1;
  const toolCalls = (turn.events || []).filter((e) => e.type === "tool_call" || e.type === "code_cell");
  const summary = {
    durationMs: Date.now() - t0,
    status: turn.status,
    metrics: m,
    eventTypes: evTypes,
    toolCalls: toolCalls.map((e) => ({
      type: e.type,
      toolId: e.call?.toolId,
      preview: String(e.code ?? JSON.stringify(e.call?.args ?? "")).slice(0, 200),
    })),
    files,
    answerPreview: String(turn.text || "").slice(0, 800),
  };
  writeFileSync(path.join(dir, "result.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  await app.screenshot(path.join(dir, "after.png"));
  console.log("screenshot", path.join(dir, "after.png"));
  console.log("LEFT GUI RUNNING");
} catch (e) {
  console.error("FAIL", e);
  try {
    await app.screenshot(path.join(dir, "fail.png"));
  } catch {
    /* */
  }
  process.exitCode = 1;
}
