/**
 * Live GLM end-to-end pipeline on the sibling dogfood-pipeline-2 folder.
 * Uses the real RLM IDE profile so the saved provider key can decrypt, so it refuses to
 * run unless RLM_ALLOW_REAL_PROFILE=1. It never kills every electron.exe on the machine.
 *   RLM_ALLOW_REAL_PROFILE=1 node evals/pipeline-e2e-live.mjs
 */
import { spawn, execSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync, createWriteStream, statSync } from "node:fs";
import path from "node:path";
import { REPO } from "./lib/app.mjs";
import { Cdp, sleep } from "./lib/cdp.mjs";

const WS = process.env.RLM_DOGFOOD_WS || path.resolve(REPO, "..", "dogfood-pipeline-2");
const DESKTOP = path.join(REPO, "apps/desktop");
const ELECTRON = path.join(DESKTOP, "node_modules/electron/dist/electron.exe");
const INSTALLED = process.env.RLM_EXE || path.resolve(REPO, "..", "RLM IDE", "RLM IDE.exe");
const userData = process.env.RLM_USER_DATA || path.join(process.env.APPDATA || "", "RLM IDE");
if (process.env.RLM_ALLOW_REAL_PROFILE !== "1") {
  console.error("Refusing to start. This script uses the real RLM IDE profile, where provider keys are stored, and closes a running RLM IDE. Set RLM_ALLOW_REAL_PROFILE=1 to allow that.");
  process.exit(2);
}
/** Prefer rebuilt electron (MCP status + Windows spawn fixes). Set RLM_USE_INSTALLED=1 for Setup.exe. */
const useInstalled = process.env.RLM_USE_INSTALLED === "1";
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dir = path.join(REPO, "evals/results", `pipeline-e2e-live-${stamp}`);
mkdirSync(dir, { recursive: true });

const checks = [];
const timeline = [];
const mark = (label, detail = "") => {
  const row = { t: Date.now(), label, detail: String(detail).slice(0, 400) };
  timeline.push(row);
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${label}${detail ? ` — ${String(detail).replace(/\s+/g, " ").slice(0, 220)}` : ""}`);
};
const check = (name, ok, detail = "") => {
  checks.push({ name, ok: !!ok, detail: String(detail ?? "").slice(0, 900) });
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${String(detail).replace(/\s+/g, " ").slice(0, 240)}` : ""}`);
};

try {
  execSync('taskkill /IM "RLM IDE.exe" /F', { stdio: "ignore" });
  await sleep(2000);
} catch {
  /* none */
}

if (useInstalled ? !existsSync(INSTALLED) : !existsSync(ELECTRON) || !existsSync(path.join(DESKTOP, "out/main/index.js"))) {
  console.error(useInstalled ? `missing ${INSTALLED}` : "build desktop first");
  process.exit(2);
}

const port = 9900 + Math.floor(Math.random() * 200);
const settingsPatch = {
  roles: { agent: "ide-caa1:glm-5.3-flash", summarizer: "", embed: "builtin:bge-m3", agentFallbacks: [] },
  tools: {
    approvalMode: "workspace",
    autoApplyEdits: true,
    workspaceAllow: [
      "shell.run",
      "fs.write_file",
      "fs.edit_file",
      "fs.delete",
      "mcp.call",
      "browser.navigate",
      "browser.type",
      "browser.click",
      "browser.eval",
      "browser.snapshot",
    ],
  },
  rlm: { maxCutsInARow: 5, thinkingMaxTokens: 12288, maxSteps: 80 },
  autoUpdate: false,
};

const launchCmd = useInstalled ? INSTALLED : ELECTRON;
const launchArgs = useInstalled ? [`--remote-debugging-port=${port}`] : [".", `--remote-debugging-port=${port}`];
const proc = spawn(launchCmd, launchArgs, {
  cwd: useInstalled ? path.dirname(INSTALLED) : DESKTOP,
  env: {
    ...process.env,
    // Real AppData so GLM API key decrypts; MCP/skills already patched there.
    RLM_USER_DATA: userData,
    RLM_OPEN_WORKSPACE: WS,
    RLM_SETTINGS_JSON: JSON.stringify(settingsPatch),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
const log = createWriteStream(path.join(dir, "app.log"));
proc.stdout.pipe(log);
proc.stderr.pipe(log);
mark("launch", `${launchCmd} cdp=${port} ws=${WS}`);

let cdp;
const toolHits = {
  skills: {},
  mcpList: 0,
  mcpCall: 0,
  mcpServers: new Set(),
  mcpTools: new Set(),
  fs: 0,
  web: 0,
  browser: 0,
  task: 0,
  other: {},
  approvals: 0,
  cuts: 0,
  modelSwitches: [],
  errors: [],
};
const t0 = Date.now();

try {
  cdp = await Cdp.connect(port, "index.html", 120000);
  await cdp.send("Runtime.enable");
  for (let i = 0; i < 150; i++) {
    const ok = await cdp.eval("!!document.getElementById('composer') && !document.getElementById('composer').disabled").catch(() => false);
    if (ok) break;
    await sleep(400);
    if (i === 149) throw new Error("IDE did not become ready");
  }
  mark("ide_ready", `${Date.now() - t0}ms`);

  const s = await cdp.invoke("settings:get", {});
  check("agent is glm-5.3-flash", s.roles?.agent === "ide-caa1:glm-5.3-flash", s.roles?.agent);
  check("mcp memory+filesystem enabled", (s.mcp || []).filter((m) => m.enabled).length >= 2, JSON.stringify((s.mcp || []).map((m) => m.name)));
  check("filesystem MCP points at this workspace", (s.mcp || []).some((m) => m.name === "filesystem" && String(m.args || "").includes(WS)), (s.mcp || []).find((m) => m.name === "filesystem")?.args);

  const skills = await cdp.invoke("skills:list", {});
  const skillNames = (skills || []).map((x) => x.name).sort();
  check("frontend-html skill loaded", skillNames.includes("frontend-html"), skillNames.join(","));
  check("software-engineering skill loaded", skillNames.includes("software-engineering"), skillNames.join(","));

  await cdp.invoke("mcp:refresh", {}).catch(() => undefined);
  let mcpStatus = [];
  for (let i = 0; i < 25; i++) {
    mcpStatus = await cdp.invoke("mcp:status", {}).catch(() => []);
    if ((mcpStatus || []).filter((m) => !m.error && (m.tools || []).length).length >= 2) break;
    await sleep(700);
  }
  check(
    "MCP servers connected",
    (mcpStatus || []).filter((m) => !m.error && (m.tools || []).length).length >= 2,
    JSON.stringify((mcpStatus || []).map((m) => ({ name: m.name, error: m.error, tools: (m.tools || []).length }))),
  );
  mark("preflight_ok", `skills=${skillNames.join(",")} mcp=${(mcpStatus || []).map((m) => m.name + ":" + (m.tools || []).length).join(",")}`);

  await cdp.click('button[title^="New chat"]').catch(() => undefined);
  await sleep(500);

  const prompt = [
    "Build a complete multi-page web application in THIS workspace called Harbor Notes:",
    "a personal note-taking landing site with Home, Features, Pricing, and Contact.",
    "",
    "You MUST follow this pipeline exactly:",
    "1) skills.list() then skills.read for software-engineering and frontend-html (and web-app-delivery if listed).",
    "2) skills.read_file for every extra file those skills name.",
    "3) mcp.list() then mcp.call only tools that appear there — discover names dynamically.",
    "4) Use the memory MCP to create a project entity named Harbor_Notes with 2-3 observations.",
    "5) Implement: index.html, features.html, pricing.html, contact.html, styles.css, app.js",
    "   (semantic HTML, shared nav, mobile menu, working contact form validation, distinctive non-generic design).",
    "6) Confirm files via the filesystem MCP list/directory tool from mcp.list (path must stay inside this workspace).",
    "7) Verify with web.check on each HTML page (click main controls). Fix failures.",
    "8) Write PROGRESS.md listing skills used, MCP tools called, verification results.",
    "",
    "Do not skip skill steps. When finished, give a short final answer (no more long reasoning).",
  ].join("\n");

  mark("prompt_sent", `${prompt.length} chars`);
  await cdp.typeInto("#composer", prompt, { enter: true });

  let chatId = null;
  let turnId = null;
  for (let i = 0; i < 90 && !turnId; i++) {
    await sleep(500);
    const chats = await cdp.invoke("chat:list");
    chatId = chats[0]?.id ?? null;
    if (chatId) turnId = await cdp.invoke("chat:activeTurn", { chatId });
  }
  check("turn started", !!turnId, `chatId=${chatId}`);
  mark("turn_started", turnId);

  const handled = new Set();
  let lastBoard = null;
  let lastStatus = "";
  const timeoutMs = 25 * 60 * 1000;
  while (turnId) {
    const active = await cdp.invoke("chat:activeTurn", { chatId });
    if (!active) break;
    const evs = await cdp.invoke("chat:subscribe", { turnId, lastSeq: -1 });
    for (const e of evs) {
      if (e.type === "tool_call") {
        const id = e.call?.toolId || "";
        if (id.startsWith("skills.")) toolHits.skills[id] = (toolHits.skills[id] || 0) + 1;
        else if (id === "mcp.list") toolHits.mcpList++;
        else if (id === "mcp.call") {
          toolHits.mcpCall++;
          const server = e.call?.args?.server;
          const name = e.call?.args?.name;
          if (server) toolHits.mcpServers.add(String(server));
          if (name) toolHits.mcpTools.add(String(name));
        } else if (id.startsWith("fs.")) toolHits.fs++;
        else if (id.startsWith("web.")) toolHits.web++;
        else if (id.startsWith("browser.")) toolHits.browser++;
        else if (id.startsWith("task.")) toolHits.task++;
        else toolHits.other[id] = (toolHits.other[id] || 0) + 1;
      }
      if (e.type === "tool_result" && e.ok === false) {
        toolHits.errors.push(String(e.result || "").slice(0, 220));
      }
      if (e.type === "approval_request" && !handled.has(e.approvalId)) {
        handled.add(e.approvalId);
        toolHits.approvals++;
        await cdp.invoke("chat:approve", { approvalId: e.approvalId, approved: true, remember: "workspace" });
      }
      if (e.type === "status" && e.text && e.text !== lastStatus) {
        lastStatus = e.text;
        if (/reasoned for|repeating|stopped|cut/i.test(e.text)) toolHits.cuts++;
        mark("status", e.text);
      }
      if (e.type === "model_switch") {
        toolHits.modelSwitches.push(`${e.from} -> ${e.to} (${e.reason})`);
        mark("model_switch", `${e.from} -> ${e.to} (${e.reason})`);
      }
    }

    // task board snapshot
    try {
      const boardPath = path.join(userData, "task-boards", `${chatId}.json`);
      if (existsSync(boardPath)) {
        const b = JSON.parse(readFileSync(boardPath, "utf8"));
        const sig = (b.steps || []).map((s) => s.status).join(",");
        if (sig !== lastBoard) {
          lastBoard = sig;
          mark(
            "board",
            (b.steps || []).map((s) => `${s.status}:${String(s.text).slice(0, 36)}`).join(" | "),
          );
        }
      }
    } catch {
      /* ignore */
    }

    // artifact progress
    const arts = ["index.html", "features.html", "pricing.html", "contact.html", "styles.css", "app.js", "PROGRESS.md"];
    const present = arts.filter((f) => existsSync(path.join(WS, f)));
    if (present.length && present.length === arts.length) {
      // keep looping until turn ends
    }

    if (Date.now() - t0 > timeoutMs) {
      mark("timeout_stop");
      await cdp.invoke("chat:stop", { turnId }).catch(() => undefined);
      break;
    }
    await sleep(2000);
  }

  const elapsed = Date.now() - t0;
  mark("turn_ended", `${Math.round(elapsed / 1000)}s`);
  await sleep(1000);

  const msgs = await cdp.invoke("chat:messages", { chatId });
  const assistant = [...(msgs || [])].reverse().find((m) => m.role === "assistant");
  const asst = assistant?.text || "";
  writeFileSync(path.join(dir, "assistant.txt"), asst);
  writeFileSync(
    path.join(dir, "toolHits.json"),
    JSON.stringify(
      {
        ...toolHits,
        mcpServers: [...toolHits.mcpServers],
        mcpTools: [...toolHits.mcpTools],
      },
      null,
      2,
    ),
  );

  check("skills.read used", (toolHits.skills["skills.read"] || 0) > 0, JSON.stringify(toolHits.skills));
  check("skills.read_file used", (toolHits.skills["skills.read_file"] || 0) > 0, JSON.stringify(toolHits.skills));
  check("mcp.list used", toolHits.mcpList > 0, String(toolHits.mcpList));
  check("mcp.call used", toolHits.mcpCall > 0, `${toolHits.mcpCall}; tools=${[...toolHits.mcpTools].join(",")}`);
  check("memory MCP used", [...toolHits.mcpTools].some((t) => /entity|observation|graph/i.test(t)) || [...toolHits.mcpServers].includes("memory"), [...toolHits.mcpTools].join(","));
  check("filesystem MCP used", [...toolHits.mcpTools].some((t) => /list_directory|directory_tree|list_allowed/i.test(t)), [...toolHits.mcpTools].join(","));
  check("fs writes used", toolHits.fs > 0, String(toolHits.fs));
  check("web/browser verification used", toolHits.web + toolHits.browser > 0, `web=${toolHits.web} browser=${toolHits.browser}`);
  check("did not stall-stop", !/kept reasoning without acting|kept repeating itself/i.test(asst), asst.slice(0, 200));
  check("no model failover away from GLM", toolHits.modelSwitches.length === 0, toolHits.modelSwitches.join("; "));

  const need = ["index.html", "features.html", "pricing.html", "contact.html", "styles.css", "app.js", "PROGRESS.md"];
  for (const f of need) {
    const p = path.join(WS, f);
    check(`artifact ${f}`, existsSync(p), existsSync(p) ? `${statSync(p).size} bytes` : "missing");
  }
  if (existsSync(path.join(WS, "index.html"))) {
    const html = readFileSync(path.join(WS, "index.html"), "utf8");
    check("index brands Harbor Notes", /Harbor\s*Notes/i.test(html));
    check("index has nav links", /features\.html/i.test(html) && /contact\.html/i.test(html));
  }
  if (existsSync(path.join(WS, "PROGRESS.md"))) {
    const prog = readFileSync(path.join(WS, "PROGRESS.md"), "utf8");
    check("PROGRESS mentions skills", /skill/i.test(prog));
    check("PROGRESS mentions MCP", /mcp/i.test(prog));
  }
  const memPath = path.join(WS, ".rlm", "mcp-memory.jsonl");
  if (existsSync(memPath)) {
    const mem = readFileSync(memPath, "utf8");
    check("memory graph has Harbor", /Harbor/i.test(mem), mem.slice(0, 300));
  } else {
    check("memory graph has Harbor", false, "no memory file");
  }

  try {
    const png = await cdp.send("Page.captureScreenshot", { format: "png" });
    if (png?.data) writeFileSync(path.join(dir, "ui.png"), Buffer.from(png.data, "base64"));
  } catch {
    /* optional */
  }
} catch (e) {
  check("pipeline ran", false, e instanceof Error ? e.stack || e.message : String(e));
  mark("fatal", e instanceof Error ? e.message : String(e));
} finally {
  const pass = checks.filter((c) => c.ok).length;
  const report = {
    dir,
    ws: WS,
    elapsedMs: Date.now() - t0,
    pass,
    total: checks.length,
    checks,
    timeline,
    toolHits: {
      ...toolHits,
      mcpServers: [...toolHits.mcpServers],
      mcpTools: [...toolHits.mcpTools],
    },
    files: existsSync(WS)
      ? readdirSync(WS).map((n) => {
          const p = path.join(WS, n);
          try {
            return { name: n, size: statSync(p).size };
          } catch {
            return { name: n };
          }
        })
      : [],
  };
  writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  writeFileSync(
    path.join(dir, "REPORT.md"),
    [
      `# Pipeline E2E Live Report`,
      ``,
      `- Workspace: \`${WS}\``,
      `- Result: **${pass}/${checks.length} PASS**`,
      `- Elapsed: ${Math.round(report.elapsedMs / 1000)}s`,
      `- Skills calls: ${JSON.stringify(toolHits.skills)}`,
      `- MCP: list=${toolHits.mcpList} call=${toolHits.mcpCall} tools=[${[...toolHits.mcpTools].join(", ")}]`,
      `- FS writes: ${toolHits.fs}; web=${toolHits.web}; browser=${toolHits.browser}; task=${toolHits.task}`,
      `- Thinking cuts: ${toolHits.cuts}`,
      `- Model switches: ${toolHits.modelSwitches.join(" | ") || "none"}`,
      ``,
      `## Checks`,
      ...checks.map((c) => `- ${c.ok ? "PASS" : "FAIL"} ${c.name}${c.detail ? ` — ${c.detail.slice(0, 160)}` : ""}`),
      ``,
      `## Timeline`,
      ...timeline.map((t) => `- ${new Date(t.t).toISOString().slice(11, 19)} ${t.label}${t.detail ? `: ${t.detail}` : ""}`),
    ].join("\n"),
  );
  console.log(`\n${pass}/${checks.length} PASS — ${dir}`);
  // leave IDE running for inspection
  try {
    /* keep proc alive */
  } catch {
    /* ignore */
  }
}

process.exit(checks.some((c) => !c.ok) ? 1 : 0);
