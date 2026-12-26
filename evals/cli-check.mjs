/**
 * Drive the headless CLI (same orchestrator as the desktop) against a mock model.
 *   node evals/cli-check.mjs [--exe path]
 */
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { electronBinary, REPO, DESKTOP } from "./lib/app.mjs";

const arg = (name, fallback) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback);
const exe = arg("exe", null) ? path.resolve(arg("exe", null)) : null;
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dir = path.join(REPO, "evals/results", `cli-${stamp}`);
const ws = path.join(dir, "ws");
const userData = path.join(dir, "userdata");
const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok: !!ok, detail: String(detail ?? "") });
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

function sse(res, text) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
  res.end("data: [DONE]\n\n");
}

const server = createServer((req, res) => {
  if (req.url === "/v1/models") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data: [{ id: "cli-check", max_model_len: 8192 }] }));
    return;
  }
  if (req.url !== "/v1/chat/completions") {
    res.writeHead(404);
    res.end();
    return;
  }
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    let text = "";
    try {
      text = JSON.stringify(JSON.parse(Buffer.concat(chunks).toString("utf8")).messages ?? []);
    } catch {
      /* empty */
    }
    const reply = text.includes("CLI_MARK") ? "CLI_DONE printed the marker." : '```repl\nprint("CLI_MARK")\n```';
    sse(res, reply);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const api = `http://127.0.0.1:${port}/v1`;

rmSync(dir, { recursive: true, force: true });
mkdirSync(ws, { recursive: true });
writeFileSync(path.join(ws, "README.md"), "# CLI check\n");
execFileSync("git", ["init", "-q"], { cwd: ws });
execFileSync("git", ["add", "README.md"], { cwd: ws });
execFileSync("git", ["-c", "user.email=cli@check.local", "-c", "user.name=CLI Check", "commit", "-qm", "base"], { cwd: ws });

const settings = {
  providers: [
    { id: "builtin", kind: "local_onnx", label: "Built-in (local)", baseUrl: "", hasKey: false },
    { id: "eval-api", kind: "openai_compat", label: "Eval API", baseUrl: api, hasKey: true },
  ],
  models: [
    { id: "builtin:bge-m3", providerId: "builtin", name: "bge-m3", label: "bge-m3 (local)", kind: "embed", contextLength: 8192, maxOutputTokens: null, dim: 1024 },
    { id: "eval-api:cli-check", providerId: "eval-api", name: "cli-check", label: "cli-check", kind: "chat", contextLength: 8192, maxOutputTokens: 1024, dim: null },
  ],
  roles: { agent: "eval-api:cli-check", summarizer: "", embed: "builtin:bge-m3" },
  tools: { workspaceAllow: [], autoApplyEdits: true, approvalMode: "workspace" },
  skills: [{ id: "house-style", name: "house-style", description: "notes", body: "Use ATX headings.", enabled: true }],
  mcp: [],
  autoUpdate: false,
};

function runCli(args, { timeoutMs = 120000 } = {}) {
  if (!exe && !existsSync(path.join(DESKTOP, "out/main/index.js"))) throw new Error("build the app first: pnpm --filter @rlm/desktop build");
  const bin = exe ?? electronBinary();
  const argv = exe ? ["--cli", ...args] : [".", "--cli", ...args];
  if (process.platform === "linux") argv.unshift("--no-sandbox");
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, argv, {
      cwd: exe ? path.dirname(exe) : DESKTOP,
      env: {
        ...process.env,
        DISPLAY: process.env.DISPLAY || ":1",
        RLM_USER_DATA: userData,
        RLM_SETTINGS_JSON: JSON.stringify(settings),
        RLM_API_KEY: "sk-cli-check",
        RLM_API_PROVIDER: "eval-api",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (d) => {
      stdout += d;
    });
    proc.stderr.on("data", (d) => {
      stderr += d;
    });
    const t = setTimeout(() => {
      proc.kill("SIGTERM");
      reject(new Error(`timeout: ${args.join(" ")}\n${stderr.slice(-800)}`));
    }, timeoutMs);
    proc.on("close", (code) => {
      clearTimeout(t);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function main() {
  console.log("▶ CLI surface");
  const ver = await runCli(["version"]);
  check("version prints the app version", ver.code === 0 && /\d+\.\d+\.\d+/.test(ver.stdout), ver.stdout.trim());
  const help = await runCli(["help"]);
  check("help lists IPC channels from the contract", help.code === 0 && help.stdout.includes("chat:send") && help.stdout.includes("git:status") && help.stdout.includes("skills:list"));
  const info = await runCli(["--json", "app:info"]);
  let infoBody = {};
  try {
    infoBody = JSON.parse(info.stdout);
  } catch {
    /* empty */
  }
  check("app:info returns platform and userData", info.code === 0 && infoBody.platform && String(infoBody.userDataDir).includes("userdata"), info.stdout.slice(0, 180));

  console.log("▶ workspace, git, skills, mcp");
  const git = await runCli(["--root", ws, "--json", "git:status"]);
  check("git:status runs in the open folder", git.code === 0 && git.stdout.trim() === "[]", git.stdout.slice(0, 120));
  const skills = await runCli(["--root", ws, "--json", "skills:list"]);
  check("skills:list includes the settings skill", skills.code === 0 && skills.stdout.includes("house-style"), skills.stdout.slice(0, 200));
  const mcp = await runCli(["--root", ws, "--json", "mcp:status"]);
  check("mcp:status is the live hub, not a stub", mcp.code === 0 && mcp.stdout.trim() === "[]", mcp.stdout.slice(0, 120));
  const mem = await runCli(["--root", ws, "memory:add", "--text", "CLI_FACT prefers green", "--about", "project"]);
  check("memory:add stores a project fact", mem.code === 0, mem.stderr.slice(0, 160));
  const listed = await runCli(["--root", ws, "--json", "memory:list"]);
  check("memory:list returns that fact", listed.code === 0 && listed.stdout.includes("CLI_FACT"), listed.stdout.slice(0, 200));

  console.log("▶ agent turn");
  const asked = await runCli(["--root", ws, "--yes", "ask", "Print CLI_MARK from the REPL then stop."], { timeoutMs: 180000 });
  check("ask completes a turn", asked.code === 0, asked.stderr.slice(-200));
  check("ask used the REPL marker", /CLI_MARK|CLI_DONE/.test(asked.stdout + asked.stderr), asked.stdout.slice(0, 240));

  const unknown = await runCli(["not-a-command"]);
  check("unknown commands fail instead of opening a window", unknown.code !== 0);

  writeFileSync(path.join(dir, "checks.json"), JSON.stringify({ passed: checks.filter((c) => c.ok).length, failed: checks.filter((c) => !c.ok).length, checks }, null, 2));
  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} passed`);
  server.close();
  if (failed.length) process.exitCode = 1;
}

await main();
