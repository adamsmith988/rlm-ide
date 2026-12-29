import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DESKTOP } from "./lib/app.mjs";

const KEY = process.env.RLM_API_KEY;
if (!KEY) throw new Error("RLM_API_KEY");
const electron = createRequire(path.join(DESKTOP, "package.json"))("electron");
const ws = "/home/iii/Desktop/cli-xml-test";
mkdirSync(ws, { recursive: true });
writeFileSync(path.join(ws, "hello.txt"), "CLI_XML_OK\n");
if (!existsSync(path.join(ws, ".git"))) execFileSync("git", ["init", "-q"], { cwd: ws });

const settings = {
  providers: [
    { id: "builtin", kind: "local_onnx", label: "Built-in (local)", baseUrl: "", hasKey: false },
    { id: "sepidour", kind: "openai_compat", label: "Sepidour", baseUrl: "https://api.ai.sepidour.ir/v1", hasKey: true, protocol: "openai-chat" },
  ],
  models: [
    { id: "builtin:bge-m3", providerId: "builtin", name: "bge-m3", label: "bge-m3 (local)", kind: "embed", contextLength: 8192, maxOutputTokens: null, dim: 1024 },
    { id: "sepidour:qwen4-35", providerId: "sepidour", name: "qwen4-35", label: "qwen4-35 (Sepidour)", kind: "chat", contextLength: 32768, maxOutputTokens: 2048, dim: null },
  ],
  roles: { agent: "sepidour:qwen4-35", summarizer: "", embed: "builtin:bge-m3", agentFallbacks: [] },
  tools: { workspaceAllow: ["*"], autoApplyEdits: true, applyEdits: "auto", approvalMode: "workspace" },
  autoUpdate: false,
};

const userData = "/tmp/rlm-cli-xml-userdata";
mkdirSync(userData, { recursive: true });

function run(args, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(electron, ["--no-sandbox", ".", "--cli", ...args], {
      cwd: DESKTOP,
      env: {
        ...process.env,
        DISPLAY: process.env.DISPLAY || ":1",
        RLM_USER_DATA: userData,
        RLM_SETTINGS_JSON: JSON.stringify(settings),
        RLM_API_KEY: KEY,
        RLM_API_PROVIDER: "sepidour",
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
      reject(new Error(`timeout\n${stderr.slice(-1000)}`));
    }, timeoutMs);
    proc.on("close", (code) => {
      clearTimeout(t);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

const ver = await run(["version"]);
console.log("version", ver.stdout.trim(), "code", ver.code);
const asked = await run(["--root", ws, "--yes", "ask", "Read hello.txt with tools and reply with exactly the file contents, then stop."]);
console.log("--- stdout ---");
console.log(asked.stdout);
console.log("--- stderr (tail) ---");
console.log(asked.stderr.slice(-2500));
const leak = /<tool_call>|<function=/.test(asked.stdout);
const activity = /⏺ /.test(asked.stderr);
const saw = /CLI_XML_OK/.test(asked.stdout + asked.stderr);
console.log(JSON.stringify({ code: asked.code, leak, activity, saw }, null, 2));
if (asked.code !== 0 || leak || !saw) process.exitCode = 1;
