import { existsSync, mkdirSync, readFileSync, rmSync, cpSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { app } from "electron";
import {
  HOST_SUPPORTED_API_VERSIONS,
  isApiVersionSupported,
  PluginManifestSchema,
  type McpCatalogEntry,
  type McpPluginApi,
  type McpServerConfig,
  type McpStateView,
  type McpToolContribution,
  type PluginContext,
  type RlmPluginModule,
} from "@rlm/plugin-api";
import type { Settings } from "@rlm/contracts";
import type { SecretStore } from "./settings_store";

const require = createRequire(import.meta.url);

export interface PluginHostDeps {
  userData: string;
  settings: () => Settings;
  updateSettings: (patch: Record<string, unknown>) => void;
  secrets: SecretStore;
  emit: (view: McpStateView) => void;
  log: (msg: string) => void;
  /** Push tool contributions to the orchestrator and invalidate kernels. */
  syncTools: (tools: McpToolContribution[]) => void;
  /** Bundled / workspace plugin entry candidates (absolute paths to index). */
  bundledCandidates: () => string[];
  fetch?: typeof fetch;
}

function emptyState(packageSpec: string, error: string | null = null): McpStateView {
  return {
    pluginPhase: error ? "error" : "not_loaded",
    pluginVersion: null,
    apiVersion: null,
    packageSpec,
    busy: null,
    error,
    servers: [],
  };
}

export class McpPluginHost {
  private api: McpPluginApi | null = null;
  private unsub: (() => void) | null = null;
  private loading: Promise<void> | null = null;
  private lastView: McpStateView;

  constructor(private readonly deps: PluginHostDeps) {
    this.lastView = emptyState(deps.settings().plugins.mcp.packageSpec || "bundled");
  }

  state(): McpStateView {
    if (this.api) {
      this.lastView = this.api.getState();
      return this.lastView;
    }
    return this.lastView;
  }

  private push(view: McpStateView): void {
    this.lastView = view;
    this.deps.emit(view);
  }

  private syncFromPlugin(): void {
    if (!this.api) return;
    this.push(this.api.getState());
    this.deps.syncTools(this.api.listToolContributions());
  }

  async ensureLoaded(): Promise<McpPluginApi | null> {
    if (!this.deps.settings().plugins.mcp.enabled) {
      this.push(emptyState(this.deps.settings().plugins.mcp.packageSpec || "bundled", null));
      return null;
    }
    if (this.api) return this.api;
    if (this.loading) {
      await this.loading;
      return this.api;
    }
    this.loading = this.load().finally(() => {
      this.loading = null;
    });
    await this.loading;
    return this.api;
  }

  private resolveEntry(): string {
    const spec = this.deps.settings().plugins.mcp.packageSpec.trim();
    const installDir = path.join(this.deps.userData, "plugins", "mcp");
    const installedMain = path.join(installDir, "node_modules", "@rlm", "mcp", "src", "index.ts");
    const installedPkg = path.join(installDir, "node_modules", "@rlm", "mcp", "package.json");
    if (spec && !spec.startsWith(".") && !path.isAbsolute(spec) && existsSync(installedPkg)) {
      try {
        const pkg = JSON.parse(readFileSync(installedPkg, "utf8")) as { main?: string };
        const main = path.join(path.dirname(installedPkg), pkg.main ?? "src/index.ts");
        if (existsSync(main)) return main;
      } catch {
        /* fall through */
      }
      if (existsSync(installedMain)) return installedMain;
    }
    if (spec && (path.isAbsolute(spec) || spec.startsWith("."))) {
      const abs = path.isAbsolute(spec) ? spec : path.resolve(spec);
      if (existsSync(abs)) return abs;
    }
    for (const c of this.deps.bundledCandidates()) {
      if (existsSync(c)) return c;
    }
    throw new Error("MCP plugin entry not found. Set plugins.mcp.packageSpec or install the plugin.");
  }

  private async importPlugin(): Promise<RlmPluginModule> {
    // Dev / monorepo: resolve the workspace package through the bundler.
    try {
      const ws = (await import("@rlm/mcp")) as unknown as RlmPluginModule & { default?: RlmPluginModule; MANIFEST?: RlmPluginModule["manifest"]; activate: RlmPluginModule["activate"] };
      if (ws.default?.manifest) return ws.default;
      if (ws.manifest) return ws;
      if (ws.MANIFEST && ws.activate) return { manifest: ws.MANIFEST, activate: ws.activate, deactivate: ws.deactivate };
    } catch (e) {
      this.deps.log(`workspace @rlm/mcp import failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    const entry = this.resolveEntry();
    this.deps.log(`loading MCP plugin from ${entry}`);
    const mod = (await import(pathToFileURL(entry).href)) as unknown as RlmPluginModule & { default?: RlmPluginModule };
    return mod.default?.manifest ? mod.default : mod;
  }

  private async load(): Promise<void> {
    this.push({ ...this.lastView, pluginPhase: "loading", busy: "Loading MCP plugin", error: null });
    try {
      const plugin = await this.importPlugin();
      const manifest = PluginManifestSchema.parse(plugin.manifest);
      if (!isApiVersionSupported(manifest.apiVersion)) {
        throw new Error(`MCP plugin apiVersion ${manifest.apiVersion} unsupported (host supports ${HOST_SUPPORTED_API_VERSIONS.join(", ")})`);
      }
      const dataDir = path.join(this.deps.userData, "plugins", "mcp-data");
      mkdirSync(dataDir, { recursive: true });
      const ctx: PluginContext = {
        dataDir,
        log: (m) => this.deps.log(m),
        fetch: this.deps.fetch ?? globalThis.fetch.bind(globalThis),
        secrets: {
          get: (n) => this.deps.secrets.get(n),
          set: (n, v) => this.deps.secrets.set(n, v),
          delete: (n) => this.deps.secrets.set(n, ""),
        },
        getServers: () => this.deps.settings().mcp.servers as McpServerConfig[],
        patchServers: (servers) => this.deps.updateSettings({ mcp: { ...this.deps.settings().mcp, servers } }),
        getCatalogUrl: () => this.deps.settings().mcp.catalogUrl,
        notifyToolsChanged: () => this.syncFromPlugin(),
        proxyUrl: () => this.deps.settings().network.proxyUrl,
      };
      this.unsub?.();
      this.api = await plugin.activate(ctx);
      this.unsub = this.api.onState((v) => {
        this.push(v);
        this.deps.syncTools(this.api!.listToolContributions());
      });
      this.syncFromPlugin();
      this.deps.log(`MCP plugin ready v${manifest.version} api=${manifest.apiVersion}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.api = null;
      this.push(emptyState(this.deps.settings().plugins.mcp.packageSpec || "bundled", msg));
      this.deps.log(`MCP plugin load failed: ${msg}`);
      throw e;
    }
  }

  async installPlugin(packageSpec?: string): Promise<McpStateView> {
    const spec = (packageSpec || this.deps.settings().plugins.mcp.packageSpec || "@rlm/mcp@latest").trim();
    this.deps.updateSettings({ plugins: { mcp: { ...this.deps.settings().plugins.mcp, packageSpec: spec } } });
    const dir = path.join(this.deps.userData, "plugins", "mcp");
    mkdirSync(dir, { recursive: true });
    this.push({ ...this.state(), pluginPhase: "loading", busy: `Installing ${spec}` });
    // Prefer workspace copy when developing
    const workspace = this.deps.bundledCandidates().find((c) => c.includes(`${path.sep}packages${path.sep}mcp${path.sep}`));
    if (workspace && (spec.includes("@rlm/mcp") || spec === "" || spec.startsWith("workspace:"))) {
      const pkgRoot = path.resolve(workspace, "..", "..");
      const dest = path.join(dir, "node_modules", "@rlm", "mcp");
      mkdirSync(path.dirname(dest), { recursive: true });
      if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
      cpSync(pkgRoot, dest, { recursive: true, filter: (src) => !src.includes("node_modules") });
      this.deps.log(`copied workspace MCP plugin to ${dest}`);
    } else {
      await runNpm(["install", "--prefix", dir, spec], this.deps.log);
    }
    await this.unload();
    await this.ensureLoaded();
    return this.state();
  }

  async updatePlugin(): Promise<McpStateView> {
    return this.installPlugin(this.deps.settings().plugins.mcp.packageSpec);
  }

  async unload(): Promise<void> {
    this.unsub?.();
    this.unsub = null;
    this.api = null;
    this.deps.syncTools([]);
    this.push(emptyState(this.deps.settings().plugins.mcp.packageSpec || "bundled"));
  }

  private async withApi<T>(fn: (api: McpPluginApi) => Promise<T>): Promise<T> {
    const api = await this.ensureLoaded();
    if (!api) throw new Error("MCP plugin is disabled or not loaded");
    return fn(api);
  }

  catalog(query = ""): Promise<McpCatalogEntry[]> {
    return this.withApi((a) => a.listCatalog(query));
  }
  refreshCatalog(): Promise<void> {
    return this.withApi((a) => a.refreshCatalog());
  }
  add(config: McpServerConfig, env: Record<string, string>, headers: Record<string, string>): Promise<void> {
    return this.withApi(async (a) => {
      await a.addServer(config);
      for (const [k, v] of Object.entries(env)) if (v) await a.setServerSecret?.(config.id, "env", k, v);
      for (const [k, v] of Object.entries(headers)) if (v) await a.setServerSecret?.(config.id, "header", k, v);
    });
  }
  update(id: string, patch: Partial<McpServerConfig>, env?: Record<string, string>, headers?: Record<string, string>): Promise<void> {
    return this.withApi(async (a) => {
      await a.updateServer(id, patch);
      if (env) for (const [k, v] of Object.entries(env)) if (v) await a.setServerSecret?.(id, "env", k, v);
      if (headers) for (const [k, v] of Object.entries(headers)) if (v) await a.setServerSecret?.(id, "header", k, v);
    });
  }
  remove(id: string): Promise<void> {
    return this.withApi((a) => a.removeServer(id));
  }
  installEntry(entryId: string): Promise<{ serverId: string }> {
    return this.withApi((a) => a.installCatalogEntry(entryId));
  }
  connect(id: string): Promise<void> {
    return this.withApi((a) => a.connect(id));
  }
  disconnect(id: string): Promise<void> {
    return this.withApi((a) => a.disconnect(id));
  }
  restart(id: string): Promise<void> {
    return this.withApi((a) => a.restart(id));
  }
  setSecret(id: string, kind: "env" | "header", key: string, value: string): Promise<void> {
    return this.withApi(async (a) => {
      if (!a.setServerSecret) throw new Error("plugin does not support secrets");
      await a.setServerSecret(id, kind, key, value);
    });
  }
  callTool(contributionId: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    return this.withApi((a) => a.callTool(contributionId, args, signal));
  }
  logTail(id: string): string {
    return this.state().servers.find((s) => s.id === id)?.logTail ?? "";
  }
}

function runNpm(args: string[], log: (m: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    log(`$ ${npm} ${args.join(" ")}`);
    const child = spawn(npm, args, { shell: true, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout?.on("data", (d: Buffer) => log(d.toString().trimEnd()));
    child.stderr?.on("data", (d: Buffer) => log(d.toString().trimEnd()));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`npm exited ${code}`))));
  });
}

/** Dev + packaged locations for the in-repo MCP plugin. */
export function defaultMcpCandidates(): string[] {
  const devRoot = path.resolve(__dirname, "../../../..");
  const packaged = app.isPackaged ? path.join(process.resourcesPath, "plugins", "mcp", "src", "index.js") : "";
  return [
    path.join(devRoot, "packages", "mcp", "src", "index.ts"),
    path.join(devRoot, "packages", "mcp", "src", "index.js"),
    packaged,
  ].filter(Boolean);
}

void require;
