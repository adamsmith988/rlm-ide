#!/usr/bin/env node
/**
 * Interactive launcher for local testing.
 *
 *   node scripts/dev-preview.mjs
 *   node scripts/dev-preview.mjs electron
 *   node scripts/dev-preview.mjs electron --primary
 *   node scripts/dev-preview.mjs web
 *   pnpm preview
 *
 * Electron defaults: secondary monitor + Desktop/test fixture.
 * Web: vite.web.config.ts on http://127.0.0.1:5174 (mock IPC).
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "..");
const DESKTOP = path.join(REPO, "apps", "desktop");
const FIXTURE = process.env.RLM_TEST_FIXTURE || path.join(process.env.USERPROFILE || process.env.HOME || "", "Desktop", "test");
const WEB_PORT = 5174;

const args = process.argv.slice(2).filter((a) => a !== "--");
const flag = (name) => args.includes(name);
const positional = args.find((a) => !a.startsWith("-"));

function say(msg) {
  console.log(msg);
}

function pnpmCmd() {
  return process.platform === "win32" ? "pnpm.cmd" : "pnpm";
}

function run(command, argv, { cwd = DESKTOP, env = {}, openUrl } = {}) {
  say("");
  say(`→ ${command} ${argv.join(" ")}`);
  say(`  cwd: ${cwd}`);
  if (env.RLM_DISPLAY) say(`  RLM_DISPLAY=${env.RLM_DISPLAY}`);
  if (env.RLM_OPEN_WORKSPACE) say(`  RLM_OPEN_WORKSPACE=${env.RLM_OPEN_WORKSPACE}`);
  say("");

  const child = spawn(command, argv, {
    cwd,
    env: { ...process.env, ...env },
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (openUrl) {
    setTimeout(() => openBrowser(openUrl), 1800);
  }

  const stop = () => {
    if (!child.killed) child.kill("SIGTERM");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  child.on("exit", (code) => {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    process.exit(code ?? 0);
  });
}

function openBrowser(url) {
  const platform = process.platform;
  try {
    if (platform === "win32") spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true });
    else if (platform === "darwin") spawn("open", [url], { stdio: "ignore", detached: true });
    else spawn("xdg-open", [url], { stdio: "ignore", detached: true });
    say(`Opened ${url}`);
  } catch {
    say(`Open manually: ${url}`);
  }
}

function startElectron({ secondary = true, workspace = true } = {}) {
  const env = {};
  if (secondary) env.RLM_DISPLAY = "secondary";
  if (workspace) {
    if (!existsSync(FIXTURE)) {
      say(`Warning: fixture missing (${FIXTURE}). Starting without RLM_OPEN_WORKSPACE.`);
    } else {
      env.RLM_OPEN_WORKSPACE = FIXTURE;
    }
  }
  run(pnpmCmd(), ["dev"], { cwd: DESKTOP, env });
}

function startWeb() {
  run(pnpmCmd(), ["exec", "vite", "--config", "vite.web.config.ts", "--host", "127.0.0.1", "--port", String(WEB_PORT)], {
    cwd: DESKTOP,
    openUrl: `http://127.0.0.1:${WEB_PORT}/`,
  });
}

async function askMenu() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => new Promise((resolve) => rl.question(q, resolve));

  say("");
  say("RLM IDE — preview launcher");
  say("──────────────────────────");
  say(`  Fixture: ${FIXTURE}${existsSync(FIXTURE) ? "" : "  (missing)"}`);
  say("");
  say("  1) Electron  — secondary monitor + open Desktop/test   [recommended]");
  say("  2) Electron  — primary monitor, no auto-open folder");
  say("  3) Web       — mock preview on :5174 (no real folder/git/PTY)");
  say("  4) Quit");
  say("");

  const choice = String(await ask("Choose [1-4]: ")).trim();
  rl.close();
  return choice;
}

async function main() {
  if (!existsSync(path.join(DESKTOP, "package.json"))) {
    console.error(`Desktop package not found at ${DESKTOP}`);
    process.exit(1);
  }

  // Non-interactive shortcuts
  if (positional === "electron" || positional === "e") {
    startElectron({ secondary: !flag("--primary"), workspace: !flag("--no-fixture") });
    return;
  }
  if (positional === "web" || positional === "w") {
    startWeb();
    return;
  }
  if (flag("--help") || flag("-h")) {
    say(`Usage:
  node scripts/dev-preview.mjs              interactive menu
  node scripts/dev-preview.mjs electron     secondary + Desktop/test
  node scripts/dev-preview.mjs electron --primary
  node scripts/dev-preview.mjs electron --no-fixture
  node scripts/dev-preview.mjs web
  pnpm preview`);
    return;
  }

  const choice = await askMenu();
  if (choice === "1" || choice === "") startElectron({ secondary: true, workspace: true });
  else if (choice === "2") startElectron({ secondary: false, workspace: false });
  else if (choice === "3") startWeb();
  else {
    say("Bye.");
    process.exit(0);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
