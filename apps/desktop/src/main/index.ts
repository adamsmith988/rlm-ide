import { app, BrowserWindow, clipboard, dialog, ipcMain, net, protocol, screen, shell } from "electron";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { BUILTIN, IpcSchemas, mergeWorkspaceSettings, searchExcludeDirs, type HubDeployRequest, type IpcChannel, type LocalModelStatus, type Settings } from "@rlm/contracts";
import { bytesOnDisk, downloadModel, importModel, isInstalled, loadManifest, totalBytes, type ModelManifest } from "@rlm/inference/src/model_manager";
import { FsService } from "./fs_service";
import { InferenceHost } from "./inference_host";
import { LocalHistory } from "./local_history";
import { OrchestratorHost, type OrchestratorEvent } from "./orchestrator_host";
import { BrowserService } from "./browser_service";
import { checkPage, type PageCheckArgs } from "./page_check";
import { PreviewService } from "./preview_service";
import { paths } from "./paths";
import { PtyService } from "./pty_service";
import { mcpHeadersKey, mergeMcpHeaders, splitMcpHeaders } from "./mcp_headers";
import { SecretStore, SettingsStore } from "./settings_store";
import { canonicalFolder, FolderLocks, folderFromArgv, secondarySessionDir } from "./instance";
import { TeamManager } from "./team_manager";
import { HubService, OmniRouteService } from "@rlm/hub";
import { parseCliMode } from "./cli_argv";
import { runCli } from "./cli";

// Renderer was OOMing (white empty window) under Soft/Mist + workbench; give V8 more headroom.
app.commandLine.appendSwitch("js-flags", "--max-old-space-size=8192");
// WebGPU for the built-in model (Linux needs Vulkan enabled explicitly).
app.commandLine.appendSwitch("enable-unsafe-webgpu");
if (process.platform === "linux") {
  app.commandLine.appendSwitch("enable-features", "Vulkan,VulkanFromANGLE,DefaultANGLEVulkan");
  // Dawn hides shader-f16 on NVIDIA Vulkan by default; the q4f16 model needs it.
  app.commandLine.appendSwitch("enable-dawn-features", "vulkan_enable_f16_on_nvidia");
}
if (process.platform === "win32") {
  // shader-f16 on D3D12 needs the DXC compiler (dxcompiler.dll ships with Electron); without it the q4f16 model
  // cannot run on the GPU and falls back to the CPU.
  app.commandLine.appendSwitch("enable-dawn-features", "use_dxc");
}
// The built-in model runs in a hidden window. Chromium lowers the priority of hidden and occluded windows and throttles
// their task queue, and every generated token waits on a GPU readback delivered through that queue.
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
// setPath throws on a relative or drive-less path (a Unix-style path on Windows); resolve it against the current drive.
if (process.env.RLM_USER_DATA) app.setPath("userData", path.resolve(process.env.RLM_USER_DATA));
// Any number of copies may run on one profile. The first runs the shared services (OmniRoute, Models Hub
// deployments, team hosting); each later copy gets its own Chromium session folder, which Windows locks per process.
const primary = app.requestSingleInstanceLock();
if (!primary) app.setPath("sessionData", secondarySessionDir(app.getPath("userData")));
const folderLocks = new FolderLocks(path.join(app.getPath("userData"), "locks"));
folderLocks.sweepDead();

protocol.registerSchemesAsPrivileged([
  { scheme: "rlm-model", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  ...PreviewService.registerSchemes(),
]);

let mainWindow: BrowserWindow | null = null;
const settings = new SettingsStore(path.join(app.getPath("userData"), "settings.json"));
const secrets = new SecretStore(path.join(app.getPath("userData"), "secrets.json"));
const send = (channel: string, payload: unknown) => {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  try {
    if (win.webContents.isDestroyed()) return;
    win.webContents.send(channel, payload);
  } catch {
    /* renderer gone (reload / crash) — ignore */
  }
};
const fsService = new FsService((p) => send("fs:changed", { path: p }));
const localHistory = new LocalHistory();
const pty = new PtyService(
  (id, data) => send("pty:data", { id, data }),
  (id, code) => send("pty:exit", { id, code }),
);
let status: Record<string, unknown> = { memory: "online", kernel: "idle", model: "", contextLength: null };
let manifest: ModelManifest = {};
const argvFolder = folderFromArgv(process.argv, process.cwd(), app.getAppPath());
const cliMode = parseCliMode(process.argv, process.execPath);
let autoOpen: string | null = process.env.RLM_OPEN_WORKSPACE || argvFolder;
const downloads = new Map<string, AbortController>();
const preview = new PreviewService(path.join(app.getPath("userData"), "attachments"));
const browser = new BrowserService(
  () => mainWindow,
  preview,
  (st) => send("browser:state", st),
  () => fsService.current(),
);
const team = new TeamManager(app.getPath("userData"), secrets, send, (msg) => console.warn(`[team] ${msg}`));
const hub = new HubService({
  dir: path.join(app.getPath("userData"), "hub"),
  scriptsDir: paths.hubScripts,
  basePythons: () => paths.pythonCandidates(),
  settings: () => settings.get(),
  updateSettings: (patch) => settings.update(patch as Record<string, unknown>),
  secrets,
  emit: (s) => send("hub:state", s),
  log: (msg) => console.warn(`[hub] ${msg}`),
});
const omniroute = new OmniRouteService({
  dir: path.join(app.getPath("userData"), "omniroute"),
  settings: () => settings.get(),
  updateSettings: (patch) => settings.update(patch as Record<string, unknown>),
  follower: () => !primary,
  secrets,
  emit: (s) => send("omniroute:state", s),
  log: (msg) => console.warn(`[omniroute] ${msg}`),
  keysChanged: () => pushSettingsToOrchestrator(settings.get()),
  agentPrompt: () => {
    try {
      return readFileSync(path.join(paths.prompts, "rlm", "system.md"), "utf8");
    } catch {
      return null;
    }
  },
});

function needWorkspace(): string {
  const root = fsService.current();
  if (!root) throw new Error("open a folder first");
  return root;
}

const orchListeners = new Set<(e: OrchestratorEvent) => void>();
const orch = new OrchestratorHost((e: OrchestratorEvent) => {
  if (e.kind === "turn-event") send("turn:event", e.ev);
  else if (e.kind === "task-board") send("task:board", e.board);
  else if (e.kind === "status") {
    status = { ...status, ...e.status };
    send("status", status);
  } else if (e.kind === "need-inference") void inference.ensure();
  else if (e.kind === "settings-patch") settings.update(e.patch);
  else if (e.kind === "host-request") {
    const reply = (ok: boolean, value: unknown, error?: string) => orch.post({ kind: "host-response", id: e.id, ok, value, error });
    let work: Promise<unknown>;
    if (e.type === "check-page") work = checkPage(e.args as unknown as PageCheckArgs);
    else if (e.type === "history-snapshot") {
      const root = fsService.current();
      work = root ? localHistory.snapshot(root, String(e.args.path ?? ""), String(e.args.content ?? "")) : Promise.resolve(null);
    } else if (e.type === "mcp-save-image") {
      const b64 = String(e.args.pngBase64 ?? "");
      work = Promise.resolve(preview.saveImage(Buffer.from(b64, "base64")));
    } else if (e.type.startsWith("browser:")) {
      work = browser.agent(e.type.slice("browser:".length), e.args);
    } else return reply(false, null, `unknown host request ${e.type}`);
    work.then(
      (v) => reply(true, v),
      (err: unknown) => reply(false, null, err instanceof Error ? err.message : String(err)),
    );
  }
  for (const l of orchListeners) l(e);
});

const inference = new InferenceHost(
  orch,
  () => settings.get(),
  (s) => {
    status = { ...status, inference: s };
    send("status", status);
  },
  (win) => loadPage(win, "inference.html"),
);

function loadPage(win: BrowserWindow, page: string): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devUrl) void win.loadURL(`${devUrl}/${page}`);
  else void win.loadFile(path.join(__dirname, "../renderer", page));
}

/** Model files, deployments and runtimes belong to the first copy of the IDE; two copies writing them would collide. */
function primaryOnly(what: string): void {
  if (!primary) throw new Error(`${what} are managed by the first RLM IDE window that was opened. Use that window for this.`);
}

/** Starts another copy of the IDE with the same arguments (minus a debugging port and a folder), on `root` if given. */
function openNewWindow(root: string | null): void {
  const args = process.argv
    .slice(1)
    .filter((a) => !a.startsWith("--remote-debugging-port") && !(argvFolder && !a.startsWith("-") && path.resolve(a) === argvFolder));
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.RLM_OPEN_WORKSPACE;
  if (root) env.RLM_OPEN_WORKSPACE = root;
  const child = spawn(process.execPath, args, { cwd: process.cwd(), env, detached: true, stdio: "ignore", windowsHide: false });
  child.on("error", (e) => console.warn(`[app] new window failed: ${String(e)}`));
  child.unref();
}

function rememberMcpHeaders(rows: { id: string; headers: string }[]): void {
  for (const row of rows) secrets.set(mcpHeadersKey(row.id), row.headers);
}

function mcpHeaderBundle(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of settings.get().mcp) {
    const v = secrets.get(mcpHeadersKey(m.id));
    if (v) out[mcpHeadersKey(m.id)] = v;
  }
  return out;
}

function settingsForUi(s: Settings): Settings {
  return mergeMcpHeaders(s, (id) => secrets.get(mcpHeadersKey(id)));
}

/** One-time: headers already sitting in settings.json move into the secret store and the file copy is cleared. */
function migrateMcpHeadersFromDisk(): void {
  const cur = settings.get();
  const split = splitMcpHeaders(cur);
  if (!split.headers.length) return;
  rememberMcpHeaders(split.headers);
  settings.update({ mcp: split.settings.mcp });
}

function pushSettingsToOrchestrator(s: Settings): void {
  orch.post({ kind: "settings", settings: splitMcpHeaders(s).settings, keys: { ...secrets.all(), ...mcpHeaderBundle() } });
}

/** When RLM_DISPLAY=secondary, place the window on a non-primary monitor before show (test harness). */
function secondaryBounds(): { x: number; y: number; width: number; height: number } | null {
  if (process.env.RLM_DISPLAY !== "secondary") return null;
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const other = displays.find((d) => d.id !== primary.id) ?? null;
  if (!other) return null;
  const a = other.workArea;
  const width = Math.min(1440, a.width);
  const height = Math.min(900, a.height);
  return {
    x: a.x + Math.max(0, Math.floor((a.width - width) / 2)),
    y: a.y + Math.max(0, Math.floor((a.height - height) / 2)),
    width,
    height,
  };
}

function createWindow(): void {
  const s = settings.get();
  const bounds = secondaryBounds();
  mainWindow = new BrowserWindow({
    width: bounds?.width ?? 1440,
    height: bounds?.height ?? 900,
    x: bounds?.x,
    y: bounds?.y,
    minWidth: 1100,
    minHeight: 700,
    frame: false,
    titleBarStyle: "hidden",
    backgroundColor: s.theme === "dark" ? "#0B0B0C" : "#F2F2F0",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  mainWindow.once("ready-to-show", () => {
    if (bounds) mainWindow?.setBounds(bounds);
    mainWindow?.show();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(process.env.ELECTRON_RENDERER_URL ?? "file:")) e.preventDefault();
  });
  mainWindow.on("closed", () => (mainWindow = null));
  loadPage(mainWindow, "index.html");
}

function registerModelProtocol(): void {
  protocol.handle("rlm-model", async (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, "");
    let file: string | null = null;
    if (u.host === "models") {
      for (const root of paths.modelDirs) {
        const p = path.resolve(root, rel);
        if (p.startsWith(path.resolve(root)) && existsSync(p) && statSync(p).isFile()) {
          file = p;
          break;
        }
      }
    } else if (u.host === "ort") {
      const dist = paths.ortWebDist();
      if (dist) {
        const p = path.resolve(dist, rel);
        if (p.startsWith(dist) && existsSync(p)) file = p;
      }
    }
    if (!file) return new Response("not found", { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Content-Length", String(statSync(file).size));
    if (file.endsWith(".wasm")) headers.set("Content-Type", "application/wasm");
    if (file.endsWith(".mjs") || file.endsWith(".js")) headers.set("Content-Type", "text/javascript");
    return new Response(res.body, { status: 200, headers });
  });
}

async function modelStatus(): Promise<LocalModelStatus[]> {
  const out: LocalModelStatus[] = [];
  for (const [id, entry] of Object.entries(manifest)) {
    const root = paths.modelDirs.find((r) => isInstalled(r, entry));
    out.push({
      id,
      installed: !!root,
      bytesOnDisk: root ? totalBytes(entry) : bytesOnDisk(paths.downloadDir, entry),
      expectedBytes: totalBytes(entry),
      runtime: id === BUILTIN.agentModelId ? (inference.state.device === "none" ? "unavailable" : inference.state.device) : "cpu",
      detail: id === BUILTIN.agentModelId ? `${inference.state.status}${inference.state.detail ? `: ${inference.state.detail}` : ""}` : root ? `installed in ${root}` : "not installed",
    });
  }
  return out;
}

function gitInfo(): { branch: string | null; dirty: number } {
  const root = fsService.current();
  if (!root) return { branch: null, dirty: 0 };
  const r = spawnSync("git", ["status", "--porcelain", "--branch"], { cwd: root, encoding: "utf8", timeout: 5000 });
  if (r.status !== 0) return { branch: null, dirty: 0 };
  const lines = r.stdout.trim().split("\n");
  const branch = (lines[0] ?? "").replace(/^## /, "").split("...")[0] ?? null;
  return { branch, dirty: Math.max(0, lines.length - 1) };
}

function gitStatus(): Array<{ path: string; code: string }> {
  const root = fsService.current();
  if (!root) return [];
  const r = spawnSync("git", ["status", "--porcelain=v1", "-uall"], { cwd: root, encoding: "utf8", timeout: 5000 });
  if (r.status !== 0) return [];
  return r.stdout
    .split("\n")
    .filter(Boolean)
    .map((l) => ({ code: l.slice(0, 2), path: l.slice(3).split(" -> ").pop()!.replace(/^"|"$/g, "") }));
}

/** Channels the orchestrator process answers; main forwards them after validation. */
const ORCH_CHANNELS = new Set<IpcChannel>([
  "chat:list",
  "chat:create",
  "chat:rename",
  "chat:delete",
  "chat:messages",
  "chat:export",
  "chat:send",
  "chat:answer",
  "chat:debugContinue",
  "plan:get",
  "plan:build",
  "rlmcode:copyPlan",
  "rlmcode:copyChat",
  "chat:stop",
  "chat:subscribe",
  "chat:activeTurn",
  "chat:approve",
  "chat:feedback",
  "chat:checkpoint",
  "task:board",
  "task:cancelWakeup",
  "pinned:list",
  "pinned:upsert",
  "pinned:delete",
  "memory:list",
  "memory:update",
  "memory:add",
  "memory:delete",
  "memory:forgetAll",
  "memory:export",
  "memory:import",
  "memory:stats",
  "edits:list",
  "edits:resolve",
  "models:detect",
  "models:test",
  "models:listProvider",
  "skills:list",
  "mcp:status",
  "mcp:activity",
  "mcp:clearActivity",
  "mcp:refresh",
  "mcp:outputDir",
]);

async function handle(channel: IpcChannel, payload: Record<string, unknown>): Promise<unknown> {
  if (ORCH_CHANNELS.has(channel)) return orch.call(channel, payload);
  switch (channel) {
    case "app:info":
      return {
        version: app.getVersion(),
        platform: process.platform,
        userDataDir: app.getPath("userData"),
        sandbox: await orch.call("kernel:sandbox", {}).catch(() => ({ mode: "none", detail: "unknown" })),
        secretsBackend: secrets.backend(),
      };
    case "app:takeAutoOpen": {
      const root = autoOpen;
      autoOpen = null;
      return root;
    }
    case "dialog:openFolder": {
      const opts: Electron.OpenDialogOptions = { title: "Open folder", properties: ["openDirectory", "createDirectory"] };
      const r = mainWindow ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts);
      return r.canceled ? null : (r.filePaths[0] ?? null);
    }
    case "app:newWindow": {
      openNewWindow(payload.root ? String(payload.root) : null);
      return true;
    }
    case "workspace:open": {
      const asked = path.resolve(String(payload.root));
      if (!existsSync(asked) || !statSync(asked).isDirectory()) throw new Error(`not a folder: ${asked}`);
      const root = canonicalFolder(asked);
      const other = folderLocks.acquire(root);
      if (other !== null) throw new Error(`${root} is already open in another RLM IDE window (process ${other}). Switch to that window, or close the folder there first.`);
      fsService.open(root);
      await orch.call("workspace:set", { root });
      const recent = [root, ...settings.get().recentWorkspaces.filter((r) => r !== root)].slice(0, 10);
      settings.update({ recentWorkspaces: recent });
      // Apply whitelisted `.rlm/settings.json` on top of user settings for this session.
      try {
        const raw = JSON.parse(readFileSync(path.join(root, ".rlm", "settings.json"), "utf8"));
        const merged = mergeWorkspaceSettings(settings.get(), raw);
        pushSettingsToOrchestrator(merged);
        send("settings", settingsForUi(merged));
      } catch {
        /* no workspace settings file */
      }
      return { root, name: path.basename(root) };
    }
    case "fs:readDir":
      return fsService.readDir(String(payload.path));
    case "fs:readFile":
      return fsService.readFile(String(payload.path));
    case "fs:writeFile":
      return fsService.writeFile(String(payload.path), String(payload.content));
    case "fs:create":
      return fsService.create(String(payload.path), payload.kind as "file" | "dir");
    case "fs:rename":
      return fsService.rename(String(payload.from), String(payload.to));
    case "fs:delete":
      return fsService.delete(String(payload.path));
    case "fs:search":
      return fsService.search(String(payload.query), Number(payload.maxResults), {
        caseSensitive: !!payload.caseSensitive,
        wholeWord: !!payload.wholeWord,
        regex: !!payload.regex,
        excludeDirs: searchExcludeDirs(payload.excludePreset === "hideRlm" ? "hideRlm" : "default"),
      });
    case "fs:replaceInFiles":
      return fsService.replaceInFiles(payload.edits as Array<{ path: string; line: number; from: string; to: string }>);
    case "fs:listFiles":
      return fsService.listFiles(Number(payload.limit));
    case "history:snapshot": {
      const root = fsService.current();
      if (!root) return null;
      return localHistory.snapshot(root, String(payload.path), String(payload.content));
    }
    case "history:list": {
      const root = fsService.current();
      if (!root) return [];
      return localHistory.list(root, String(payload.path));
    }
    case "history:restore": {
      const root = fsService.current();
      if (!root) throw new Error("no workspace");
      return localHistory.restore(root, String(payload.path), String(payload.id));
    }
    case "pty:create":
      return pty.create(fsService.current() ?? "", Number(payload.cols), Number(payload.rows), payload.profileId ? String(payload.profileId) : undefined);
    case "pty:profiles":
      return pty.profiles();
    case "pty:write":
      return pty.write(String(payload.id), String(payload.data));
    case "pty:resize":
      return pty.resize(String(payload.id), Number(payload.cols), Number(payload.rows));
    case "pty:kill":
      return pty.kill(String(payload.id));
    case "settings:get": {
      const user = settingsForUi(settings.get());
      const root = fsService.current();
      if (!root) return user;
      try {
        const raw = JSON.parse(readFileSync(path.join(root, ".rlm", "settings.json"), "utf8"));
        return mergeWorkspaceSettings(user, raw);
      } catch {
        return user;
      }
    }
    case "settings:update": {
      const patch = { ...(payload.patch as Record<string, unknown>) };
      if (Array.isArray(patch.mcp)) {
        const rows = patch.mcp as Array<{ id?: string; headers?: string }>;
        const live = new Set(rows.map((m) => String(m.id ?? "")));
        for (const old of settings.get().mcp) if (!live.has(old.id)) secrets.set(mcpHeadersKey(old.id), "");
        rememberMcpHeaders(rows.filter((m) => m.id).map((m) => ({ id: String(m.id), headers: String(m.headers ?? "") })));
        patch.mcp = rows.map((m) => ({ ...m, headers: "" }));
      }
      const next = settingsForUi(settings.update(patch));
      const root = fsService.current();
      if (!root) return next;
      try {
        const raw = JSON.parse(readFileSync(path.join(root, ".rlm", "settings.json"), "utf8"));
        return mergeWorkspaceSettings(next, raw);
      } catch {
        return next;
      }
    }
    case "secrets:setKey": {
      const s = settings.get();
      const key = String(payload.key ?? "").trim();
      if (!s.providers.some((p) => p.id === payload.providerId && p.kind === "openai_compat")) {
        if (key) throw new Error("unknown provider");
        return true;
      }
      secrets.set(`provider:${String(payload.providerId)}`, key);
      settings.update({ providers: s.providers.map((p) => (p.id === payload.providerId ? { ...p, hasKey: !!key } : p)) });
      return true;
    }
    case "git:info":
      return gitInfo();
    case "git:status":
      return gitStatus();
    case "git:show": {
      const root = fsService.current();
      if (!root) return "";
      const rel = String(payload.path).replace(/\\/g, "/");
      const r = spawnSync("git", ["show", `HEAD:./${rel}`], { cwd: root, encoding: "utf8", timeout: 5000, maxBuffer: 32 * 1024 * 1024 });
      return r.status === 0 ? r.stdout : "";
    }
    case "git:commit": {
      const root = fsService.current();
      if (!root) throw new Error("no workspace");
      const files = (payload.paths as string[]).length ? ["--", ...(payload.paths as string[])] : ["-A"];
      const add = spawnSync("git", ["add", ...files], { cwd: root, encoding: "utf8", timeout: 15000 });
      if (add.status !== 0) throw new Error(add.stderr.trim() || "git add failed");
      // Fall back to the team profile when git has no identity configured.
      const hasIdentity = spawnSync("git", ["config", "user.email"], { cwd: root, encoding: "utf8" }).stdout.trim();
      const profile = team.state().profile;
      const ident = hasIdentity || !profile.email ? [] : ["-c", `user.name=${profile.name}`, "-c", `user.email=${profile.email}`];
      const c = spawnSync("git", [...ident, "commit", "-m", String(payload.message)], { cwd: root, encoding: "utf8", timeout: 30000 });
      if (c.status !== 0) throw new Error((c.stderr || c.stdout).trim() || "git commit failed");
      return c.stdout.trim();
    }
    case "git:branches": {
      const root = fsService.current();
      if (!root) return [];
      const r = spawnSync("git", ["for-each-ref", "--sort=-committerdate", "--format=%(HEAD)\x1f%(refname:short)\x1f%(upstream:short)\x1f%(upstream:track,nobracket)", "refs/heads"], { cwd: root, encoding: "utf8", timeout: 5000 });
      if (r.status !== 0) return [];
      return r.stdout
        .split("\n")
        .filter(Boolean)
        .map((l) => {
          const [head, name, upstream, track] = l.split("\x1f");
          return { name, current: head === "*", upstream: upstream || null, ahead: Number(/ahead (\d+)/.exec(track ?? "")?.[1] ?? 0), behind: Number(/behind (\d+)/.exec(track ?? "")?.[1] ?? 0) };
        });
    }
    case "git:checkout": {
      const root = needWorkspace();
      const branch = String(payload.branch);
      const r = spawnSync("git", payload.create ? ["checkout", "-b", branch] : ["checkout", branch], { cwd: root, encoding: "utf8", timeout: 30000 });
      if (r.status !== 0) throw new Error(r.stderr.trim() || "git checkout failed");
      return true;
    }
    case "hub:state":
      return hub.view();
    case "hub:lookup":
      return hub.lookup(String(payload.repo), String(payload.revision ?? ""));
    case "hub:download":
      primaryOnly("Model downloads");
      return hub.download(String(payload.repo), String(payload.revision ?? ""), payload.files as string[]);
    case "hub:job":
      primaryOnly("Download jobs");
      return hub.jobAction(String(payload.id), payload.action as "pause" | "resume" | "cancel" | "remove");
    case "hub:deleteModel":
      primaryOnly("Deleting models");
      return hub.deleteModel(String(payload.modelId));
    case "hub:targets":
      return hub.targets(String(payload.modelId));
    case "hub:deploy":
      primaryOnly("Deployments");
      return hub.deploy(payload as unknown as HubDeployRequest);
    case "hub:deployment": {
      const id = String(payload.id);
      if (payload.action !== "test") primaryOnly("Deployments");
      if (payload.action === "start") return hub.start(id);
      if (payload.action === "stop") return hub.stop(id);
      if (payload.action === "test") return hub.test(id);
      return hub.removeDeployment(id);
    }
    case "hub:tools":
      if (payload.action !== "probe") primaryOnly("Installing runtimes");
      return hub.toolsAction(payload.action as "probe", payload.packages as string[], payload.backend as "cpu" | "cuda", payload.env as "main" | "onnx");
    case "hub:setToken":
      return hub.setToken(String(payload.token));
    case "hub:log":
      return hub.readLog(String(payload.id));
    case "omniroute:state":
      return omniroute.state();
    case "omniroute:install":
      return omniroute.install();
    case "omniroute:service":
      if (payload.action === "stop") return omniroute.stop();
      if (payload.action === "restart") await omniroute.stop();
      return omniroute.start();
    case "omniroute:catalog":
      return omniroute.refreshCatalog();
    case "omniroute:connect":
      return omniroute.connect(String(payload.provider), String(payload.key ?? "").trim());
    case "omniroute:disconnect":
      return omniroute.disconnect(String(payload.connectionId));
    case "omniroute:probe":
      return omniroute.probe(payload.models as string[]);
    case "omniroute:setup":
      return omniroute.setup(payload.models as string[]);
    case "omniroute:dashboard": {
      const password = secrets.get("omniroute:dashboard");
      if (password) clipboard.writeText(password);
      await shell.openExternal(omniroute.state().dashboardUrl);
      return { copied: !!password };
    }
    case "team:state":
      return team.state();
    case "team:profile":
      return team.setProfile(payload as { name: string; email: string });
    case "team:host":
      return team.setHost(payload as never);
    case "team:connect":
      return team.connect(payload as never);
    case "team:disconnect":
      return team.disconnect(String(payload.connId));
    case "team:reconnect":
      return team.reconnect(String(payload.connId));
    case "team:call":
      return team.call(String(payload.connId), String(payload.method), String(payload.path), payload.body);
    case "team:git":
      return team.git(needWorkspace(), payload.op as "push" | "pull" | "fetch", { branch: payload.branch as string | undefined });
    case "team:workspaceProject": {
      const root = fsService.current();
      return root ? team.workspaceProject(root) : null;
    }
    case "team:clone":
      return team.clone(String(payload.connId), String(payload.group), String(payload.project), String(payload.parent));
    case "team:share":
      return team.share(needWorkspace(), String(payload.connId), String(payload.group), { name: String(payload.name), description: payload.description as string | undefined });
    case "team:reportBug":
      return team.reportBug(fsService.current(), payload as never);
    case "models:status":
      return modelStatus();
    case "models:install": {
      const id = String(payload.modelId);
      const entry = manifest[id];
      if (!entry) throw new Error(`unknown model ${id}`);
      if (downloads.has(id)) return "already downloading";
      const ac = new AbortController();
      downloads.set(id, ac);
      void downloadModel(id, entry, paths.downloadDir, (p) => send("models:progress", p), ac.signal)
        .catch((e: unknown) => send("models:progress", { modelId: id, received: 0, total: totalBytes(entry), file: "", done: true, error: String(e) }))
        .finally(() => {
          downloads.delete(id);
          inference.stop();
          orch.post({ kind: "models-changed" });
        });
      return "started";
    }
    case "preview:create":
      return preview.create(String(payload.source), payload.kind as "html" | "svg" | "canvas");
    case "shell:reveal": {
      const p = path.resolve(String(payload.path));
      if (!existsSync(p)) throw new Error(`path not found: ${p}`);
      shell.showItemInFolder(p);
      return true;
    }
    case "shell:openPath": {
      const p = path.resolve(String(payload.path));
      if (!existsSync(p)) throw new Error(`path not found: ${p}`);
      const err = await shell.openPath(p);
      if (err) throw new Error(err);
      return true;
    }
    case "shell:openExternal": {
      const url = String(payload.url);
      if (!/^https?:\/\//i.test(url)) throw new Error("only http(s) URLs are allowed");
      await shell.openExternal(url);
      return true;
    }
    case "browser:navigate":
      return browser.navigate(String(payload.url));
    case "browser:state":
      return browser.state();
    case "browser:screenshot":
      return browser.screenshot();
    case "browser:pick":
      return browser.pickElement();
    case "dialog:openFiles": {
      const images = payload.images === true;
      const r = mainWindow
        ? await dialog.showOpenDialog(mainWindow, {
            title: String(payload.title ?? "Attach files"),
            properties: ["openFile", "multiSelections"],
            filters: images ? [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp"] }] : undefined,
          })
        : { canceled: true, filePaths: [] as string[] };
      if (r.canceled) return [];
      const out: Array<{ kind: "image" | "file"; name: string; path: string; image?: string; text?: string }> = [];
      for (const file of r.filePaths.slice(0, 8)) {
        const st = statSync(file);
        if (!st.isFile() || st.size > 8_000_000) continue;
        const name = path.basename(file);
        const image = images || /\.(png|jpe?g|gif|webp|bmp)$/i.test(name);
        if (image) {
          const ext = path.extname(name).slice(1).toLowerCase().replace("jpg", "jpeg");
          out.push({ kind: "image", name, path: file, image: `data:image/${ext};base64,${readFileSync(file).toString("base64")}` });
        } else {
          const buf = readFileSync(file);
          out.push({ kind: "file", name, path: file, text: buf.includes(0) ? "(binary file, not inlined)" : buf.toString("utf8").slice(0, 80_000) });
        }
      }
      return out;
    }
    case "browser:tab": {
      const action = String(payload.action);
      const id = payload.id ? String(payload.id) : "";
      if (action === "new") return browser.openTab(payload.url ? String(payload.url) : undefined);
      if (action === "select" && id) return browser.selectTab(id);
      if (action === "close" && id) return browser.closeTab(id);
      return browser.state();
    }
    case "browser:console":
      return browser.state().console;
    case "browser:command": {
      const cmd = String(payload.cmd);
      if (cmd === "back") browser.back();
      else if (cmd === "forward") browser.forward();
      else if (cmd === "reload") browser.reload();
      else if (cmd === "stop") browser.stop();
      else if (cmd === "devtools") browser.toggleDevtools();
      else if (cmd === "close") browser.close();
      else if (cmd === "external") browser.openExternal();
      else if (cmd === "cancelPick") browser.cancelPick();
      return browser.state();
    }
    case "models:import": {
      const id = String(payload.modelId);
      const entry = manifest[id];
      if (!entry) throw new Error(`unknown model ${id}`);
      await importModel(entry, String(payload.sourceDir), paths.downloadDir);
      orch.post({ kind: "models-changed" });
      return true;
    }
    default:
      throw new Error(`unhandled channel ${channel}`);
  }
}

function registerIpc(): void {
  ipcMain.handle("rpc", async (_e, channel: string, payload: unknown) => {
    if (!(channel in IpcSchemas)) throw new Error(`unknown channel ${channel}`);
    const parsed = IpcSchemas[channel as IpcChannel].parse(payload ?? {});
    return handle(channel as IpcChannel, parsed as Record<string, unknown>);
  });
  ipcMain.on("editor:state", (_e, state: unknown) => orch.post({ kind: "editor-state", state }));
  ipcMain.on("browser:bounds", (_e, b: unknown, visible: unknown) => {
    const r = b as { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null;
    if (!r || ![r.x, r.y, r.width, r.height].every((n) => typeof n === "number" && Number.isFinite(n))) return;
    browser.setBounds(r as { x: number; y: number; width: number; height: number }, visible === true);
  });
  ipcMain.on("window:minimize", () => mainWindow?.minimize());
  ipcMain.on("window:maximize", () => (mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow?.maximize()));
  ipcMain.on("window:close", () => {
    // Ask the renderer whether dirty tabs block close; it replies with window:close-ok.
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("window:close-ask");
    else mainWindow?.close();
  });
  ipcMain.on("window:close-ok", () => mainWindow?.close());
  ipcMain.on("window:set-zoom", (_e, factor: unknown) => {
    const f = typeof factor === "number" && Number.isFinite(factor) ? factor : 1;
    mainWindow?.webContents.setZoomFactor(Math.min(3, Math.max(0.5, f)));
  });
}

app.whenReady().then(async () => {
  manifest = await loadManifest(paths.manifest).catch(() => ({}));
  registerModelProtocol();
  preview.register();
  registerIpc();
  migrateMcpHeadersFromDisk();
  orch.start({
    dbPath: paths.db,
    snapshotsDir: paths.snapshots,
    taskBoardsDir: path.join(paths.userData, "task-boards"),
    promptsDir: paths.prompts,
    workerScript: paths.workerScript,
    pythonCandidates: paths.pythonCandidates(),
    modelDirs: paths.modelDirs,
    vecExtension: paths.vecExtension(),
    settings: splitMcpHeaders(settings.get()).settings,
    keys: { ...secrets.all(), ...mcpHeaderBundle() },
    recoverTurns: primary,
  });
  await Promise.race([
    orch.waitReady(),
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("orchestrator did not start")), 30_000);
    }),
  ]);
  let devices = JSON.stringify([settings.get().local.preferredDevice, settings.get().local.cpuThreads]);
  settings.onChange((s) => {
    const now = JSON.stringify([s.local.preferredDevice, s.local.cpuThreads]);
    if (now !== devices) {
      devices = now;
      inference.devicesChanged();
      orch.post({ kind: "models-changed" });
    }
    secrets.pruneProviders(s.providers.map((p) => p.id));
    pushSettingsToOrchestrator(s);
    send("settings", settingsForUi(s));
  });
  settings.watch();
  void team.boot({ host: primary });
  void hub.boot({ follower: !primary }).catch((e: unknown) => console.warn(`[hub] boot failed: ${String(e)}`));
  void omniroute.boot().catch((e: unknown) => console.warn(`[omniroute] boot failed: ${String(e)}`));
  if (cliMode.kind === "cli") {
    try {
      const code = await runCli(
        {
          version: app.getVersion(),
          cwd: process.cwd(),
          invoke: (channel, payload) => handle(channel, payload),
          onOrchEvent: (cb) => {
            orchListeners.add(cb);
            return () => orchListeners.delete(cb);
          },
        },
        cliMode.args,
      );
      stopServices();
      app.exit(code);
    } catch (e) {
      process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
      stopServices();
      app.exit(1);
    }
    return;
  }
  createWindow();
  if (app.isPackaged && settings.get().autoUpdate) {
    import("electron-updater")
      .then(({ autoUpdater }) => {
        autoUpdater.channel = settings.get().updateChannel === "beta" ? "beta" : "latest";
        void autoUpdater.checkForUpdatesAndNotify();
      })
      .catch(() => undefined);
  }
});

let stopped = false;
function stopServices(): void {
  if (stopped) return;
  stopped = true;
  pty.killAll();
  orch.stop();
  inference.stop();
  hub.close();
  omniroute.close();
  void team.close();
  folderLocks.releaseAll();
}

// Closing the window stops the orchestrator and services, so the app quits on macOS too rather than staying in the
// dock with nothing behind a new window.
app.on("window-all-closed", () => {
  if (cliMode.kind === "cli") return;
  stopServices();
  app.quit();
});
app.on("will-quit", stopServices);
for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(sig, () => app.quit());
