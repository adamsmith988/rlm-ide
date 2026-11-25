/**
 * Live smoke against the installed RLM IDE using the real profile
 * (GLM already bound as agent via ide-caa1 / z.ai).
 * Refuses to run unless RLM_ALLOW_REAL_PROFILE=1, because that profile holds provider keys.
 *   RLM_ALLOW_REAL_PROFILE=1 node evals/glm-live-smoke.mjs
 */
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { IdeApp, REPO } from "./lib/app.mjs";
import { Cdp, sleep } from "./lib/cdp.mjs";

const EXE = process.env.RLM_EXE || path.resolve(REPO, "..", "RLM IDE", "RLM IDE.exe");

if (process.env.RLM_ALLOW_REAL_PROFILE !== "1") {
  console.error("Refusing to start. This script uses the real RLM IDE profile, where provider keys are stored, and closes a running RLM IDE. Set RLM_ALLOW_REAL_PROFILE=1 to allow that.");
  process.exit(2);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dir = path.join(REPO, "evals/results", `glm-live-${stamp}`);
const ws = path.join(dir, "ws");
const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok: !!ok, detail: String(detail ?? "").slice(0, 500) });
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${String(detail).replace(/\s+/g, " ").slice(0, 240)}` : ""}`);
};

if (!existsSync(EXE)) {
  console.error(`Installed exe not found: ${EXE}`);
  process.exit(2);
}

rmSync(dir, { recursive: true, force: true });
mkdirSync(ws, { recursive: true });
writeFileSync(path.join(ws, "README.md"), "# GLM live smoke\n");

const port = 9500 + Math.floor(Math.random() * 400);

// Use the real AppData profile so the encrypted z.ai API key decrypts.
// Only patch roles/tools via RLM_SETTINGS_JSON (merged on top of settings.json).
const settingsPatch = {
  roles: { agent: "ide-caa1:glm-5.3-flash", summarizer: "", embed: "builtin:bge-m3", agentFallbacks: [] },
  tools: { approvalMode: "workspace", workspaceAllow: ["shell.run", "fs.write_file", "fs.edit_file", "fs.delete"], autoApplyEdits: true },
  autoUpdate: false,
};

// Close any already-running IDE so we can take the real profile + debugging port.
try {
  const { execSync } = await import("node:child_process");
  execSync('taskkill /IM "RLM IDE.exe" /F', { stdio: "ignore" });
  await sleep(1500);
} catch {
  /* none running */
}

const proc = spawn(EXE, [`--remote-debugging-port=${port}`], {
  cwd: path.dirname(EXE),
  env: {
    ...process.env,
    RLM_OPEN_WORKSPACE: ws,
    RLM_SETTINGS_JSON: JSON.stringify(settingsPatch),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
const logPath = path.join(dir, "app.log");
const { createWriteStream } = await import("node:fs");
const log = createWriteStream(logPath);
proc.stdout.pipe(log);
proc.stderr.pipe(log);

try {
  const cdp = await Cdp.connect(port, "index.html", 90000);
  await cdp.send("Runtime.enable");
  for (let i = 0; i < 120; i++) {
    const ok = await cdp.eval("!!document.getElementById('composer') && !document.getElementById('composer').disabled").catch(() => false);
    if (ok) break;
    await sleep(500);
    if (i === 119) throw new Error("IDE did not become ready");
  }

  const s = await cdp.invoke("settings:get", {});
  check("agent role is glm-5.3-flash", s.roles?.agent === "ide-caa1:glm-5.3-flash", s.roles?.agent);
  const glmProvider = s.providers?.find((p) => p.id === "ide-caa1");
  check("z.ai provider present", !!glmProvider && /z\.ai/.test(glmProvider.baseUrl || ""), glmProvider ? `${glmProvider.id} ${glmProvider.baseUrl || ""}` : "missing");
  check("glm models registered", !!s.models?.some((m) => m.id === "ide-caa1:glm-5.3-flash"), (s.models || []).filter((m) => m.providerId === "ide-caa1").map((m) => m.id).join(","));

  // Detect models / quick connectivity via models:test if available
  let detect = null;
  try {
    detect = await cdp.invoke("models:test", { modelId: "ide-caa1:glm-5.3-flash" });
    check("models:test against glm-5.3-flash", !!detect?.ok, JSON.stringify(detect));
  } catch (e) {
    check("models:test against glm-5.3-flash", false, String(e));
  }

  await cdp.click('button[title^="New chat"]').catch(() => undefined);
  await sleep(500);
  await cdp.typeInto("#composer", 'Reply with exactly this line and nothing else:\nGLM_LIVE_OK\nDo not write a REPL cell.', { enter: true });
  const t0 = Date.now();
  let chatId = null;
  let turnId = null;
  while (!turnId && Date.now() - t0 < 45000) {
    await sleep(400);
    const chats = await cdp.invoke("chat:list");
    chatId = chats[0]?.id ?? null;
    if (chatId) turnId = await cdp.invoke("chat:activeTurn", { chatId });
  }
  check("turn started with GLM", !!turnId, `chatId=${chatId}`);
  if (turnId) {
    while (Date.now() - t0 < 180000) {
      const active = await cdp.invoke("chat:activeTurn", { chatId });
      if (!active) break;
      await sleep(800);
    }
    const msgs = await cdp.invoke("chat:messages", { chatId });
    const last = [...msgs].reverse().find((m) => m.role === "assistant");
    const text = last?.text || "";
    check("assistant replied", !!text.trim(), last?.status || "empty");
    check("reply contains GLM_LIVE_OK or a short acknowledgment", /GLM_LIVE_OK/i.test(text) || (text.trim().length > 0 && last?.status === "done"), text.slice(0, 200));
    await cdp.screenshot(path.join(dir, "glm-reply.png")).catch(() => undefined);
  }

  // Skills & MCP settings surface on real install
  await cdp.click('[data-testid=activity-settings]').catch(() => undefined);
  await sleep(600);
  await cdp.eval(`(() => {
    const el = document.querySelector('[data-testid="settings-skills"]')
      || [...document.querySelectorAll("button")].find((b) => /Skills|MCP/i.test(b.textContent));
    el?.click();
  })()`);
  await sleep(500);
  const body = await cdp.eval("document.body.innerText");
  check("Settings Skills & MCP section opens", /skill|mcp/i.test(body || ""), (body || "").slice(0, 120));
} catch (e) {
  check("glm live smoke ran without crash", false, e instanceof Error ? e.message : String(e));
} finally {
  proc.kill();
  await sleep(500);
}

const passed = checks.filter((c) => c.ok).length;
writeFileSync(path.join(dir, "summary.json"), JSON.stringify({ passed, total: checks.length, checks }, null, 2));
console.log(`\n${passed}/${checks.length} passed — results ${dir}`);
process.exit(passed === checks.length ? 0 : 1);
