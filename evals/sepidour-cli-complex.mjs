import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync, copyFileSync } from "node:fs";
import path from "node:path";
import { DESKTOP, REPO } from "./lib/app.mjs";

const KEY = process.env.RLM_API_KEY || "";
const electron = createRequire(path.join(DESKTOP, "package.json"))("electron");
const ws = "/home/iii/Desktop/complex-rlm-app-cli";
const outDir = path.join(REPO, "evals/results", "sepidour-cli-complex");
mkdirSync(path.join(ws, "docs"), { recursive: true });
mkdirSync(outDir, { recursive: true });
if (!existsSync(path.join(ws, ".git"))) execFileSync("git", ["init", "-q"], { cwd: ws });

const filler = (title, n) => {
  const block = `${title}: cards must persist in localStorage under key standup-board-v1. Columns are Yesterday, Today, Blockers. Keyboard: n new, x delete, / filter. Dark theme. Persian UI strings. kebab-case filenames. `;
  return `# ${title}\n\n${block.repeat(n)}\n`;
};
writeFileSync(path.join(ws, "docs/product-spec.md"), filler("Product spec", 80));
writeFileSync(path.join(ws, "docs/ux-spec.md"), filler("UX spec", 80));
writeFileSync(path.join(ws, "docs/storage-spec.md"), filler("Storage spec", 80));
writeFileSync(path.join(ws, "docs/a11y-spec.md"), filler("Accessibility spec", 80));
writeFileSync(path.join(ws, "docs/qa-spec.md"), filler("QA spec", 80));
writeFileSync(path.join(ws, "PREFERENCES.md"), "User standing preference: Persian UI copy, dark theme, kebab-case file names.\n");

const settings = {
  providers: [
    { id: "builtin", kind: "local_onnx", label: "Built-in (local)", baseUrl: "", hasKey: false },
    { id: "sepidour", kind: "openai_compat", label: "Sepidour", baseUrl: "https://api.ai.sepidour.ir/v1", hasKey: true, protocol: "openai-chat" },
  ],
  models: [
    { id: "builtin:bge-m3", providerId: "builtin", name: "bge-m3", label: "bge-m3 (local)", kind: "embed", contextLength: 8192, maxOutputTokens: null, dim: 1024 },
    { id: "sepidour:qwen4-35", providerId: "sepidour", name: "qwen4-35", label: "qwen4-35 (Sepidour)", kind: "chat", contextLength: 32768, maxOutputTokens: 4096, dim: null },
  ],
  roles: { agent: "sepidour:qwen4-35", summarizer: "sepidour:qwen4-35", embed: "builtin:bge-m3", agentFallbacks: [] },
  tools: { workspaceAllow: ["*"], autoApplyEdits: true, applyEdits: "auto", approvalMode: "workspace" },
  compact: { historyShare: 0.55, triggerRatio: 0.4, keepRecentRatio: 0.3, maxRowsPer1kHistory: 1.2 },
  rlm: { compactTriggerRatio: 0.5, maxSteps: 60, selfReview: true },
  memory: { enabled: true, minScore: 0.4 },
  autoUpdate: false,
};

const userData = path.join(outDir, "userdata");
mkdirSync(userData, { recursive: true });
const guiSecrets = path.join(REPO, "evals/results/sepidour-complex/userdata/secrets.json");
if (!KEY && existsSync(guiSecrets) && !existsSync(path.join(userData, "secrets.json"))) {
  copyFileSync(guiSecrets, path.join(userData, "secrets.json"));
}
if (!KEY && !existsSync(path.join(userData, "secrets.json"))) throw new Error("RLM_API_KEY required");
const env = {
  ...process.env,
  DISPLAY: process.env.DISPLAY || ":1",
  RLM_USER_DATA: userData,
  RLM_SETTINGS_JSON: JSON.stringify(settings),
  RLM_API_PROVIDER: "sepidour",
};
if (KEY) env.RLM_API_KEY = KEY;

const prompt = `I prefer all user-visible strings in Persian (Farsi), a dark theme, and kebab-case file names. Remember that as a standing preference about me.

Now build a local standup board web app in this workspace. Requirements:
1. First read PREFERENCES.md and every file under docs/ (product-spec, ux-spec, storage-spec, a11y-spec, qa-spec). Those specs are long; use line ranges / grep, then keep going.
2. Create kebab-case files: index.html, styles.css, board.js, storage.js, README.md.
3. Three columns: Yesterday / Today / Blockers. Add and remove cards. Persist to localStorage key standup-board-v1. Filter box. Keyboard n=new, x=delete focused, /=focus filter.
4. UI copy in Persian. Dark theme.
5. Verify with web.check on index.html, clicking add and the filter. Fix failures.
Do not stop after the first file. Keep working until the board matches the specs.`;

function run(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const proc = spawn(electron, ["--no-sandbox", ".", "--cli", ...args], {
      cwd: DESKTOP,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => {
      const s = d.toString();
      stdout += s;
      process.stdout.write(s);
    });
    proc.stderr.on("data", (d) => {
      const s = d.toString();
      stderr += s;
      process.stderr.write(s);
    });
    const t = setTimeout(() => {
      proc.kill("SIGTERM");
      reject(new Error(`timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    proc.on("close", (code) => {
      clearTimeout(t);
      resolve({ code: code ?? 1, stdout, stderr, ms: Date.now() - t0 });
    });
  });
}

console.log("▶ CLI complex standup-board (same prompt as Linux GUI)\n");
await run(["--root", ws, "memory:add", "--text", "Prefers Persian UI copy, dark theme, and kebab-case file names", "--about", "user"], 60000);
const asked = await run(["--root", ws, "--yes", "ask", prompt], 12 * 60 * 1000);
const files = readdirSync(ws);
const docs = existsSync(path.join(ws, "docs")) ? readdirSync(path.join(ws, "docs")).map((f) => "docs/" + f) : [];
const tools = [...asked.stderr.matchAll(/^⏺ .+$/gm)].map((m) => m[0]);
const compact = [...asked.stderr.matchAll(/compact/gi)];
const leak = /<tool_call>|<function=|name 'repl' is not defined/.test(asked.stdout + asked.stderr);
const summary = {
  code: asked.code,
  durationMs: asked.ms,
  leak,
  toolLines: tools.length,
  compactionMentions: compact.length,
  wrote: ["index.html", "styles.css", "board.js", "storage.js", "README.md"].filter((f) => existsSync(path.join(ws, f))),
  files: files.concat(docs),
  stdoutTail: asked.stdout.slice(-800),
};
writeFileSync(path.join(outDir, "result.json"), JSON.stringify(summary, null, 2));
console.log("\n--- CLI performance ---\n" + JSON.stringify(summary, null, 2));
if (asked.code !== 0 || leak) process.exitCode = 1;
