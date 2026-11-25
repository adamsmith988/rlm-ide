/**
 * Full pipeline dogfood against real MCP servers + project skills.
 * Uses a local OpenAI-compat stub as the agent so GLM rate-limits don't block
 * proving the IDE can dynamically load skills and call MCP. AppData still holds
 * the user's MCP/skill settings and GLM binding.
 *
 *   node evals/mcp-skills-pipeline.mjs
 */
import { createServer } from "node:http";
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync, createWriteStream } from "node:fs";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { REPO } from "./lib/app.mjs";
import { Cdp, sleep } from "./lib/cdp.mjs";

const WS = process.env.RLM_DOGFOOD_WS || path.resolve(REPO, "..", "dogfood-webapp");
const DESKTOP = path.join(REPO, "apps/desktop");
const ELECTRON = path.join(DESKTOP, "node_modules/electron/dist/electron.exe");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dir = path.join(REPO, "evals/results", `mcp-skills-pipeline-${stamp}`);
mkdirSync(dir, { recursive: true });

const checks = [];
const check = (name, ok, detail = "") => {
  checks.push({ name, ok: !!ok, detail: String(detail ?? "").slice(0, 900) });
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${String(detail).replace(/\s+/g, " ").slice(0, 280)}` : ""}`);
};

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === "string" ? p : p?.text || "")).join("\n");
  return "";
}

function sse(res, text) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
  res.end("data: [DONE]\n\n");
}

/** Multi-step stub that drives the real REPL tools (skills + MCP + fs). Uses PIPE_STEP_* markers only. */
function replyFor(messages) {
  const visible = messages
    .filter((m) => m.role !== "system")
    .map((m) => textOf(m.content))
    .join("\n");

  if (visible.includes("PIPE_STEP_DONE")) {
    return "Northwind Desk is complete. Skills and MCP tools were used; see PROGRESS.md.";
  }

  if (visible.includes("PIPE_STEP_FS_OK")) {
    return [
      "```repl",
      'body = """# Progress\\n\\n- skills.read / skills.read_file used\\n- mcp.list + mcp.call used (memory + filesystem)\\n- artifacts written\\n\\nPIPE_STEP_DONE\\n"""',
      'print(fs.write_file(path="PROGRESS.md", content=body))',
      'print("PIPE_STEP_DONE")',
      "```",
    ].join("\n");
  }

  if (visible.includes("PIPE_STEP_FILES_OK")) {
    return [
      "```repl",
      "listed = mcp.list()",
      'print("MCP_AGAIN", listed)',
      "fs_server = None",
      "fs_tool = None",
      "for s in listed:",
      "    tools = s.get('tools') if isinstance(s, dict) else []",
      "    for t in tools:",
      "        n = t.get('name') if isinstance(t, dict) else None",
      "        if n == 'list_directory':",
      "            fs_server = s.get('name')",
      "            fs_tool = n",
      "if fs_server and fs_tool:",
      '    out = mcp.call(server=fs_server, name=fs_tool, arguments={"path": "."})',
      '    print("PIPE_STEP_FS_OK", out)',
      "else:",
      '    print("PIPE_STEP_FS_OK", "missing list_directory", listed)',
      "```",
    ].join("\n");
  }

  if (visible.includes("PIPE_STEP_SKILLS_OK")) {
    return [
      "```repl",
      'index = """<!doctype html><html lang=\\"en\\"><head><meta charset=\\"utf-8\\"/><meta name=\\"viewport\\" content=\\"width=device-width, initial-scale=1\\"/><title>Northwind Desk</title><link rel=\\"stylesheet\\" href=\\"styles.css\\"/></head><body><header class=\\"site-header\\"><a class=\\"brand\\" href=\\"index.html\\">Northwind Desk</a><nav><a href=\\"index.html\\">Home</a><a href=\\"features.html\\">Features</a><a href=\\"contact.html\\">Contact</a></nav></header><main><section class=\\"hero\\"><h1>Plan the day. Ship the work.</h1><p>A calm desk for tasks, notes, and focus blocks.</p><a class=\\"cta\\" href=\\"features.html\\">Explore features</a></section></main><footer>Northwind Desk</footer><script src=\\"app.js\\"></script></body></html>"""',
      'features = """<!doctype html><html lang=\\"en\\"><head><meta charset=\\"utf-8\\"/><title>Features</title><link rel=\\"stylesheet\\" href=\\"styles.css\\"/></head><body><header class=\\"site-header\\"><a class=\\"brand\\" href=\\"index.html\\">Northwind Desk</a><nav><a href=\\"index.html\\">Home</a><a href=\\"features.html\\">Features</a><a href=\\"contact.html\\">Contact</a></nav></header><main><h1>Features</h1><ul><li>Focus timer</li><li>Task lanes</li><li>Daily notes</li></ul><button id=\\"toggle-theme\\" type=\\"button\\">Toggle dusk mode</button></main><script src=\\"app.js\\"></script></body></html>"""',
      'contact = """<!doctype html><html lang=\\"en\\"><head><meta charset=\\"utf-8\\"/><title>Contact</title><link rel=\\"stylesheet\\" href=\\"styles.css\\"/></head><body><header class=\\"site-header\\"><a class=\\"brand\\" href=\\"index.html\\">Northwind Desk</a><nav><a href=\\"index.html\\">Home</a><a href=\\"features.html\\">Features</a><a href=\\"contact.html\\">Contact</a></nav></header><main><h1>Contact</h1><form id=\\"contact-form\\"><label>Name <input name=\\"name\\" required/></label><label>Message <textarea name=\\"message\\" required></textarea></label><button type=\\"submit\\">Send</button></form><p id=\\"form-status\\" hidden></p></main><script src=\\"app.js\\"></script></body></html>"""',
      'css = """:root{--bg:#0f1c18;--ink:#f4f1ea;--accent:#c4a35a;--font:Segoe UI,system-ui,sans-serif}*{box-sizing:border-box}body{margin:0;font-family:var(--font);background:radial-gradient(circle at top left,#1f3b32,var(--bg));color:var(--ink);min-height:100vh}.site-header{display:flex;justify-content:space-between;align-items:center;padding:1rem 1.5rem}.brand{font-weight:700;color:var(--accent);text-decoration:none}nav a{color:var(--ink);margin-left:1rem;text-decoration:none}.hero{padding:4rem 1.5rem;max-width:40rem}.cta{display:inline-block;margin-top:1rem;padding:.75rem 1.2rem;background:var(--accent);color:#111;text-decoration:none;border-radius:8px}main{padding:1.5rem}form{display:grid;gap:.75rem;max-width:24rem}input,textarea,button{font:inherit;padding:.6rem;border-radius:8px;border:1px solid #355}body.dusk{filter:hue-rotate(20deg)}"""',
      'js = """document.addEventListener(\'DOMContentLoaded\',()=>{const t=document.getElementById(\'toggle-theme\');if(t)t.addEventListener(\'click\',()=>document.body.classList.toggle(\'dusk\'));const f=document.getElementById(\'contact-form\');if(f)f.addEventListener(\'submit\',(e)=>{e.preventDefault();const s=document.getElementById(\'form-status\');if(s){s.hidden=false;s.textContent=\'Thanks — message queued locally.\';}f.reset();});});"""',
      'print(fs.write_file(path="index.html", content=index))',
      'print(fs.write_file(path="features.html", content=features))',
      'print(fs.write_file(path="contact.html", content=contact))',
      'print(fs.write_file(path="styles.css", content=css))',
      'print(fs.write_file(path="app.js", content=js))',
      'print("PIPE_STEP_FILES_OK")',
      "```",
    ].join("\n");
  }

  if (visible.includes("PIPE_STEP_MCP_OK")) {
    return [
      "```repl",
      'se = skills.read(name="software-engineering")',
      'print("SKILL_SE", se["description"] if isinstance(se, dict) else se)',
      'fe = skills.read(name="frontend-html")',
      'print("SKILL_FE", (fe.get("body") or "")[:160] if isinstance(fe, dict) else fe)',
      'print(skills.read_file(name="frontend-html", path="examples/layout.md")[:100])',
      'print(skills.read_file(name="software-engineering", path="checklists/delivery.md")[:100])',
      'print("PIPE_STEP_SKILLS_OK")',
      "```",
    ].join("\n");
  }

  // Step 1: discover skills + MCP, seed memory
  return [
    "```repl",
    "listed_skills = skills.list()",
    'print("SKILL_LIST", listed_skills)',
    "servers = mcp.list()",
    'print("MCP_SERVERS", servers)',
    "mem = None",
    "tool = None",
    "for s in servers:",
    "    ts = s.get('tools') if isinstance(s, dict) else []",
    "    for t in ts:",
    "        n = t.get('name') if isinstance(t, dict) else None",
    "        if n == 'create_entities':",
    "            mem = s.get('name')",
    "            tool = n",
    "if mem and tool:",
    '    r = mcp.call(server=mem, name=tool, arguments={"entities":[{"name":"Northwind_Desk","entityType":"project","observations":["Dogfood web app for MCP+skills pipeline"]}]})',
    '    print("MCP_MEMORY", r)',
    "else:",
    '    print("MCP_MEMORY", "skipped", servers)',
    'print("PIPE_STEP_MCP_OK")',
    "```",
  ].join("\n");
}

const stub = createServer((req, res) => {
  if (req.url === "/v1/models") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data: [{ id: "pipeline-agent", max_model_len: 128000 }] }));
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
    let messages = [];
    try {
      messages = JSON.parse(Buffer.concat(chunks).toString("utf8")).messages ?? [];
    } catch {
      /* empty */
    }
    sse(res, replyFor(messages));
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const stubPort = stub.address().port;

// Isolated profile below. Do not kill every electron.exe: that is also the editor.

const userData = path.join(dir, "userdata");
mkdirSync(userData, { recursive: true });

// Settings for this profile only — MCP entries are normal settings rows (not compiled into the app).
function mcpEntry(pkg, envName) {
  if (process.env[envName]) return process.env[envName];
  const root = execSync("npm root -g", { encoding: "utf8", windowsHide: true }).trim();
  const entry = path.join(root, pkg, "dist", "index.js");
  if (!existsSync(entry)) throw new Error(`missing ${pkg}. Install it globally or set ${envName}.`);
  return entry;
}
const memJs = mcpEntry("@modelcontextprotocol/server-memory", "RLM_MCP_MEMORY");
const fsJs = mcpEntry("@modelcontextprotocol/server-filesystem", "RLM_MCP_FILESYSTEM");
const settingsPatch = {
  providers: [
    { id: "builtin", kind: "local_onnx", label: "Built-in (local)", baseUrl: "", hasKey: false },
    { id: "pipeline", kind: "openai_compat", label: "Pipeline stub", baseUrl: `http://127.0.0.1:${stubPort}/v1`, hasKey: true },
  ],
  models: [
    { id: "builtin:bge-m3", providerId: "builtin", name: "bge-m3", label: "bge-m3 (local)", kind: "embed", contextLength: 8192, maxOutputTokens: null, dim: 1024 },
    { id: "pipeline:pipeline-agent", providerId: "pipeline", name: "pipeline-agent", label: "pipeline-agent", kind: "chat", contextLength: 128000, maxOutputTokens: 8192, dim: null },
  ],
  roles: { agent: "pipeline:pipeline-agent", summarizer: "", embed: "builtin:bge-m3", agentFallbacks: [] },
  tools: {
    approvalMode: "workspace",
    autoApplyEdits: true,
    workspaceAllow: ["shell.run", "fs.write_file", "fs.edit_file", "fs.delete", "mcp.call"],
  },
  skills: [
    {
      id: "web-app-delivery",
      name: "web-app-delivery",
      description: "Ship a small complete web app using project skills and any connected MCP servers.",
      body: "Call skills.list/read for software-engineering and frontend-html. Call mcp.list/call using discovered tool names. Write the app and PROGRESS.md.",
      enabled: true,
    },
  ],
  mcp: [
    {
      id: "memory",
      name: "memory",
      command: "node",
      args: memJs,
      env: `MEMORY_FILE_PATH=${path.join(WS, ".rlm", "mcp-memory.jsonl")}`,
      enabled: true,
    },
    {
      id: "filesystem",
      name: "filesystem",
      command: "node",
      args: `${fsJs} ${WS}`,
      env: "",
      enabled: true,
    },
  ],
  autoUpdate: false,
  failover: { enabled: false },
};
process.env.RLM_API_KEY = "sk-pipeline";
process.env.RLM_API_PROVIDER = "pipeline";

const port = 9700 + Math.floor(Math.random() * 200);
const proc = spawn(ELECTRON, [".", `--remote-debugging-port=${port}`], {
  cwd: DESKTOP,
  env: {
    ...process.env,
    RLM_USER_DATA: userData,
    RLM_OPEN_WORKSPACE: WS,
    RLM_SETTINGS_JSON: JSON.stringify(settingsPatch),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
const log = createWriteStream(path.join(dir, "app.log"));
proc.stdout.pipe(log);
proc.stderr.pipe(log);
console.log(`stub :${stubPort}  cdp :${port}`);

let cdp;
try {
  // Rebuild so mcp:refresh / status fixes are live
  cdp = await Cdp.connect(port, "index.html", 120000);
  await cdp.send("Runtime.enable");
  for (let i = 0; i < 150; i++) {
    const ok = await cdp.eval("!!document.getElementById('composer') && !document.getElementById('composer').disabled").catch(() => false);
    if (ok) break;
    await sleep(400);
    if (i === 149) throw new Error("IDE did not become ready");
  }

  const s = await cdp.invoke("settings:get", {});
  check("pipeline agent bound for dogfood", s.roles?.agent === "pipeline:pipeline-agent", s.roles?.agent);
  check("mcp servers still from settings (dynamic)", (s.mcp || []).filter((m) => m.enabled).length >= 2, JSON.stringify((s.mcp || []).map((m) => ({ name: m.name, command: m.command }))));

  await cdp.invoke("mcp:refresh", {}).catch(() => cdp.invoke("mcp:status", {}));
  let mcpStatus = [];
  for (let i = 0; i < 25; i++) {
    mcpStatus = await cdp.invoke("mcp:status", {}).catch(() => []);
    if ((mcpStatus || []).filter((m) => !m.error && (m.tools || []).length).length >= 2) break;
    await sleep(800);
  }
  check(
    "memory + filesystem MCP live",
    (mcpStatus || []).filter((m) => !m.error && (m.tools || []).length).length >= 2,
    JSON.stringify((mcpStatus || []).map((m) => ({ name: m.name, error: m.error, tools: (m.tools || []).length }))),
  );

  const skills = await cdp.invoke("skills:list", {});
  const names = (skills || []).map((x) => x.name).sort();
  check("dynamic skills loaded", names.includes("frontend-html") && names.includes("software-engineering"), names.join(","));

  // Clean previous artifacts except .rlm and README
  for (const f of ["index.html", "styles.css", "app.js", "features.html", "contact.html", "PROGRESS.md"]) {
    try {
      const { unlinkSync } = await import("node:fs");
      unlinkSync(path.join(WS, f));
    } catch {
      /* missing */
    }
  }

  await cdp.click('button[title^="New chat"]').catch(() => undefined);
  await sleep(400);

  const prompt = [
    "Build the complete Northwind Desk web application in this workspace.",
    "Follow software-engineering and frontend-html skills completely.",
    "Use mcp.list / mcp.call with whatever servers are connected (discover tools dynamically).",
    "Deliver index.html, features.html, contact.html, styles.css, app.js, and PROGRESS.md.",
  ].join(" ");

  const t0 = Date.now();
  await cdp.typeInto("#composer", prompt, { enter: true });

  let chatId = null;
  let turnId = null;
  for (let i = 0; i < 80 && !turnId; i++) {
    await sleep(400);
    const chats = await cdp.invoke("chat:list");
    chatId = chats[0]?.id ?? null;
    if (chatId) turnId = await cdp.invoke("chat:activeTurn", { chatId });
  }
  check("turn started", !!turnId, `chatId=${chatId}`);

  const toolHits = { skills: new Set(), mcpList: 0, mcpCall: 0, writes: 0 };
  const handled = new Set();
  while (turnId) {
    const active = await cdp.invoke("chat:activeTurn", { chatId });
    if (!active) break;
    const evs = await cdp.invoke("chat:subscribe", { turnId, lastSeq: -1 });
    for (const e of evs) {
      if (e.type === "tool_call") {
        const id = e.call?.toolId || "";
        if (String(id).startsWith("skills.")) toolHits.skills.add(String(id));
        if (id === "mcp.list") toolHits.mcpList++;
        if (id === "mcp.call") toolHits.mcpCall++;
        if (String(id).startsWith("fs.")) toolHits.writes++;
      }
      if (e.type === "approval_request" && !handled.has(e.approvalId)) {
        handled.add(e.approvalId);
        await cdp.invoke("chat:approve", { approvalId: e.approvalId, approved: true, remember: "workspace" });
      }
    }
    if (Date.now() - t0 > 10 * 60 * 1000) {
      await cdp.invoke("chat:stop", { turnId }).catch(() => undefined);
      break;
    }
    await sleep(800);
  }

  await sleep(800);
  const msgs = await cdp.invoke("chat:messages", { chatId });
  const assistant = [...msgs].reverse().find((m) => m.role === "assistant");
  writeFileSync(path.join(dir, "assistant.txt"), assistant?.text || "");
  writeFileSync(path.join(dir, "toolHits.json"), JSON.stringify({ ...toolHits, skills: [...toolHits.skills] }, null, 2));

  check("skills.read used", toolHits.skills.has("skills.read"), [...toolHits.skills].join(","));
  check("skills.read_file used", toolHits.skills.has("skills.read_file"), [...toolHits.skills].join(","));
  check("mcp.list used", toolHits.mcpList > 0, String(toolHits.mcpList));
  check("mcp.call used", toolHits.mcpCall > 0, String(toolHits.mcpCall));
  check("fs writes used", toolHits.writes > 0, String(toolHits.writes));

  for (const f of ["index.html", "styles.css", "app.js", "features.html", "contact.html", "PROGRESS.md"]) {
    const p = path.join(WS, f);
    check(`artifact ${f}`, existsSync(p), existsSync(p) ? `${readFileSync(p, "utf8").length} bytes` : "missing");
  }
  if (existsSync(path.join(WS, "index.html"))) {
    check("index has brand", /Northwind Desk/.test(readFileSync(path.join(WS, "index.html"), "utf8")));
  }
  if (existsSync(path.join(WS, ".rlm", "mcp-memory.jsonl"))) {
    check("memory MCP persisted graph", readFileSync(path.join(WS, ".rlm", "mcp-memory.jsonl"), "utf8").includes("Northwind"), "memory file present");
  } else {
    check("memory MCP persisted graph", false, "no memory file");
  }

  try {
    const png = await cdp.send("Page.captureScreenshot", { format: "png" });
    if (png?.data) writeFileSync(path.join(dir, "ui.png"), Buffer.from(png.data, "base64"));
  } catch {
    /* optional */
  }
} catch (e) {
  check("pipeline ran", false, e instanceof Error ? e.message : String(e));
} finally {
  writeFileSync(path.join(dir, "summary.json"), JSON.stringify({ checks, dir, ws: WS }, null, 2));
  const pass = checks.filter((c) => c.ok).length;
  console.log(`\n${pass}/${checks.length} PASS — ${dir}`);
  try {
    proc.kill();
  } catch {
    /* ignore */
  }
  stub.close();
  // Reopen the real installed/AppData profile on the dogfood workspace for manual inspection.
  const installed = process.env.RLM_EXE || path.resolve(REPO, "..", "RLM IDE", "RLM IDE.exe");
  if (process.env.RLM_REOPEN === "1" && existsSync(installed)) {
    spawn(installed, [], {
      cwd: path.dirname(installed),
      detached: true,
      stdio: "ignore",
      env: { ...process.env, RLM_OPEN_WORKSPACE: WS },
    }).unref();
  }
}

process.exit(checks.some((c) => !c.ok) ? 1 : 0);
