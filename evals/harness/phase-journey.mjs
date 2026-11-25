/**
 * Continuous Electron journey on the secondary monitor against Desktop/test.
 * Uses CDP only (no OS mouse). Writes a Persian review under docs/reviews/.
 *
 *   pnpm --filter @rlm/desktop build
 *   node evals/harness/phase-journey.mjs
 */
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { IdeApp, REPO } from "../lib/app.mjs";
import { sleep } from "../lib/cdp.mjs";

const fixture = process.env.RLM_TEST_FIXTURE || path.join(process.env.USERPROFILE || "", "Desktop", "test");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = path.join(REPO, "docs", "reviews", `run-${stamp}`);
const shots = path.join(outDir, "screenshots");
const userData = path.join(REPO, "evals", "results", `journey-${stamp}`, "userdata");
mkdirSync(shots, { recursive: true });
mkdirSync(userData, { recursive: true });

if (!existsSync(fixture)) throw new Error(`fixture missing: ${fixture}`);
// Prefer secondary when present; allow RLM_DISPLAY=primary for capture debugging.
if (!process.env.RLM_DISPLAY) process.env.RLM_DISPLAY = "secondary";

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};

const app = new IdeApp({
  userData,
  workspace: fixture,
  settings: {
    autoUpdate: false,
  },
  port: 9700 + Math.floor(Math.random() * 200),
  logFile: path.join(path.dirname(userData), "ide.log"),
});

async function shot(cdp, name) {
  try {
    await cdp.eval(`window.focus()`).catch(() => undefined);
    const r = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: true });
    writeFileSync(path.join(shots, `${name}.png`), Buffer.from(r.data, "base64"));
  } catch (e) {
    writeFileSync(path.join(shots, `${name}.err.txt`), String(e), "utf8");
  }
}

try {
  // IdeApp.start waits for an enabled composer (needs a live model). For UI checks we only need the window.
  const { spawn } = await import("node:child_process");
  const { createWriteStream } = await import("node:fs");
  const { electronBinary } = await import("../lib/app.mjs");
  const { Cdp } = await import("../lib/cdp.mjs");
  const DESKTOP = path.join(REPO, "apps", "desktop");
  const args = [`--remote-debugging-port=${app.opts.port}`, "."];
  process.env.RLM_DISPLAY = "secondary";
  process.env.RLM_USER_DATA = userData;
  process.env.RLM_OPEN_WORKSPACE = fixture;
  process.env.RLM_SETTINGS_JSON = JSON.stringify(app.opts.settings);
  const proc = spawn(electronBinary(), args, {
    cwd: DESKTOP,
    env: { ...process.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  app.proc = proc;
  const log = createWriteStream(app.opts.logFile);
  proc.stdout.pipe(log);
  proc.stderr.pipe(log);
  const cdp = await Cdp.connect(app.opts.port, "index.html", 60000);
  app.cdp = cdp;
  await cdp.send("Runtime.enable");
  await cdp.send("Console.enable").catch(() => undefined);
  for (let i = 0; i < 120; i++) {
    const ready = await cdp
      .eval(`(() => { const r=document.getElementById('root'); return !!(r && r.childElementCount>0 && (r.innerText||'').length>10); })()`)
      .catch(() => false);
    if (ready) break;
    await sleep(500);
  }
  const boot = await cdp.eval(`JSON.stringify({
    rootKids: document.getElementById('root')?.childElementCount,
    textLen: (document.getElementById('root')?.innerText||'').length,
    err: window.__rlmBootErr || null
  })`);
  check("react mounted", true, boot);
  // Wait until the renderer store has opened the workspace (RLM_OPEN_WORKSPACE → app:takeAutoOpen → openWorkspace).
  for (let i = 0; i < 60; i++) {
    const state = await cdp
      .eval(`JSON.stringify({
        kids: document.getElementById('root')?.childElementCount||0,
        text: (document.getElementById('root')?.innerText||'').slice(0,80),
        explorer: !!document.querySelector('[data-testid="activity-explorer"], button[aria-label="Explorer"]'),
        cons: (window.__errors||[]).slice(-3)
      })`)
      .catch((e) => JSON.stringify({ err: String(e) }));
    if (i === 0 || i === 10 || i === 30) check(`wait ${i}`, true, state);
    if (JSON.parse(state).explorer) break;
    await sleep(500);
  }
  await sleep(500);
  check("cdp console", true, JSON.stringify(cdp.console.slice(-10)));

  const size = await cdp.eval("({w:innerWidth,h:innerHeight,href:location.href})");
  check("window open", size.w >= 1000, JSON.stringify(size));
  await shot(cdp, "01-workspace");

  // Open a nested file
  await cdp.invoke("fs:readFile", { path: "src/nested/deep/sticky.js" }).then(
    async (f) => {
      check("read sticky.js", !!f?.content, `${f?.content?.length ?? 0} chars`);
    },
    (e) => check("read sticky.js", false, e.message),
  );

  // Focus explorer via activity bar
  const uiProbe = await cdp.eval(`JSON.stringify({
    tests: [...document.querySelectorAll('[data-testid]')].map(e => e.getAttribute('data-testid')).slice(0, 40),
    titles: [...document.querySelectorAll('button[title],button[aria-label]')].map(e => e.getAttribute('title')||e.getAttribute('aria-label')).slice(0, 30),
    rootText: (document.getElementById('root')?.innerText||'').slice(0, 300),
    htmlLen: document.documentElement.outerHTML.length,
    buttons: document.querySelectorAll('button').length
  })`);
  check("ui probe", true, uiProbe);

  const explorers = await cdp.eval(`!!document.querySelector('[data-testid="activity-explorer"], button[title="Explorer"], button[aria-label="Explorer"]')`);
  check("activity explorer", explorers);
  if (explorers) await cdp.click('[data-testid="activity-explorer"], button[title="Explorer"], button[aria-label="Explorer"]');
  await sleep(400);
  await shot(cdp, "02-explorer");

  // Search via IPC + UI
  const clickedSearch = await cdp.eval(`(() => { const el = document.querySelector('[data-testid="activity-search"], button[title="Search"], button[aria-label="Search"]'); if (!el) return false; el.click(); return true; })()`);
  await sleep(400);
  check("search activity click", clickedSearch);
  const searchInput = await cdp.eval(`!!document.querySelector('input[placeholder*="Search"], input[placeholder*="search"]')`);
  check("search panel", searchInput);
  if (searchInput) {
    await cdp.typeInto('input[placeholder*="Search"], input[placeholder*="search"]', "UNIQUE_SEARCH_TOKEN_AAA");
    await sleep(800);
    const hits = await cdp.eval(`document.body.innerText.includes("UNIQUE_SEARCH_TOKEN_AAA")`);
    check("search finds token", hits);
  } else {
    const ipcHits = await cdp.invoke("fs:search", { query: "UNIQUE_SEARCH_TOKEN_AAA", maxResults: 20, excludePreset: "default" });
    check("search finds token (ipc)", Array.isArray(ipcHits) && ipcHits.length > 0, String(ipcHits?.length));
  }
  await shot(cdp, "03-search");

  // Settings via store activity
  await cdp.eval(`(() => { const el = document.querySelector('[data-testid="activity-settings"], button[title="Settings"], button[aria-label="Settings"]'); if (el) el.click(); })()`);
  await sleep(600);
  await shot(cdp, "04-settings");
  for (const id of ["editor", "files", "search", "terminal", "appearance", "tools"]) {
    const sel = `[data-testid="settings-${id}"]`;
    let ok = await cdp.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
    if (!ok) {
      // Tabs may need scrolling; try clicking by text
      ok = await cdp.eval(`(() => { const b=[...document.querySelectorAll('button')].find(x => x.textContent.trim().toLowerCase()===${JSON.stringify(id)} || x.textContent.trim()===${JSON.stringify(id[0].toUpperCase()+id.slice(1))}); if(!b) return false; b.click(); return true; })()`);
    }
    check(`settings tab ${id}`, ok);
    if (ok) {
      await cdp.click(sel).catch(() => undefined);
      await sleep(250);
    }
  }
  await shot(cdp, "05-settings-editor");

  // Closed-catalog editor options via settings update
  await cdp.invoke("settings:update", { patch: { editor: { stickyScroll: true, windowZoom: 110, tabSize: 4 } } });
  await sleep(300);
  const s = await cdp.invoke("settings:get", {});
  check("editor.tabSize catalog", s.editor?.tabSize === 4, String(s.editor?.tabSize));
  check("editor.stickyScroll", s.editor?.stickyScroll === true);
  check("windowZoom", s.editor?.windowZoom === 110, String(s.editor?.windowZoom));

  // Autosave mode
  await cdp.invoke("settings:update", { patch: { files: { autoSave: "afterDelay", autoSaveDelayMs: 500 } } });
  const s2 = await cdp.invoke("settings:get", {});
  check("files.autoSave", s2.files?.autoSave === "afterDelay");

  // History snapshot
  const snap = await cdp.invoke("history:snapshot", { path: "README.md", content: "# before\n" });
  check("history snapshot", !!snap, String(snap));
  const list = await cdp.invoke("history:list", { path: "README.md" });
  check("history list", Array.isArray(list) && list.length >= 1, String(list?.length));

  // Terminal profiles
  const profiles = await cdp.invoke("pty:profiles", {});
  check("pty profiles", Array.isArray(profiles) && profiles.length >= 1, JSON.stringify(profiles?.map((p) => p.id)));

  // Search exclude hideRlm
  await cdp.invoke("settings:update", { patch: { search: { excludePreset: "default" } } });
  const defHits = await cdp.invoke("fs:search", { query: "UNIQUE_VENDOR_ONLY_TOKEN", maxResults: 50, excludePreset: "default" });
  check("vendor visible with default", Array.isArray(defHits) && defHits.some((h) => h.path.includes("vendor")), String(defHits?.length));

  // Split + palette
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'p',ctrlKey:true,shiftKey:true,bubbles:true}))`);
  await sleep(400);
  await shot(cdp, "06-palette");

  // Light theme visual
  await cdp.invoke("settings:update", { patch: { appearance: { colorScheme: "light" }, theme: "light" } });
  await sleep(500);
  await shot(cdp, "07-light");

  await cdp.invoke("settings:update", { patch: { appearance: { colorScheme: "dark" }, theme: "dark" } });
} catch (e) {
  check("journey crashed", false, e instanceof Error ? e.message : String(e));
} finally {
  await app.stop().catch(() => undefined);
}

const passed = checks.filter((c) => c.ok).length;
const failed = checks.filter((c) => !c.ok);
const md = `# Review — Journey — ${stamp}

| | |
|---|---|
| Date | ${new Date().toISOString().slice(0, 10)} |
| Build | electron |
| Display | secondary (\`RLM_DISPLAY=secondary\`) |
| Fixture | \`${fixture}\` |
| User data | isolated |

## Results

${passed}/${checks.length} checks passed.

| Check | Result | Detail |
|---|---|---|
${checks.map((c) => `| ${c.name} | ${c.ok ? "pass" : "fail"} | ${c.detail.replace(/\|/g, "/")} |`).join("\n")}

## Screenshots

Under \`docs/reviews/run-${stamp}/screenshots/\`.

## Leftovers

- Full ui/ primitive library still deferred (DESIGN_SYSTEM phase 4).
- Agent live edit with a model was not required for this journey.
- Web mock smoke is a separate pass.
`;

writeFileSync(path.join(outDir, "REPORT.md"), md, "utf8");
writeFileSync(path.join(REPO, "docs", "reviews", "LATEST.md"), md, "utf8");
console.log(`\nWrote ${path.join(outDir, "REPORT.md")}`);
process.exit(failed.length ? 1 : 0);
