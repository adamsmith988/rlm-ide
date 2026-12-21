import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { McpServerConfig } from "@rlm/contracts";

export interface McpToolInfo {
  server: string;
  name: string;
  description: string;
}

export type McpCallResult =
  | string
  | {
      text: string;
      images: Array<{ mimeType: string; data: string }>;
      raw?: unknown;
    };

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

type Frame = "ndjson" | "lsp";

interface ConnBase {
  cfg: McpServerConfig;
  tools: McpToolInfo[];
  error: string | null;
  next: number;
  wait: Map<number, Pending>;
  kind: "stdio" | "http" | "sse";
}

interface StdioConn extends ConnBase {
  kind: "stdio";
  child: ChildProcessWithoutNullStreams;
  buf: Buffer;
  frame: Frame;
}

interface HttpConn extends ConnBase {
  kind: "http";
  sessionId: string | null;
}

interface SseConn extends ConnBase {
  kind: "sse";
  abort: AbortController | null;
  postUrl: string;
  sessionId: string | null;
}

type Conn = StdioConn | HttpConn | SseConn;

/** Speaks MCP over stdio, HTTP POST, or classic SSE+POST with the servers in Settings. */
export class McpHub {
  private conns = new Map<string, Conn>();
  private generation = 0;

  constructor(
    private readonly log: (m: string) => void,
    private headerFor: (id: string) => string = () => "",
  ) {}

  /** Headers come from the main-process secret store, never from settings.json. */
  setHeaderSource(fn: (id: string) => string): void {
    this.headerFor = fn;
  }

  async sync(servers: McpServerConfig[]): Promise<void> {
    const gen = ++this.generation;
    const wanted = new Map(
      servers
        .filter((s) => s.enabled && (s.transport === "stdio" ? s.command.trim() : s.url.trim()))
        .map((s) => [s.id, normalizeCfg(s, this.headerFor(s.id))]),
    );
    for (const [id, conn] of this.conns) {
      if (!wanted.has(id) || JSON.stringify(publicCfg(wanted.get(id)!)) !== JSON.stringify(publicCfg(conn.cfg))) this.stop(id);
    }
    await Promise.all(
      [...wanted.values()].map(async (cfg) => {
        if (this.conns.has(cfg.id) || gen !== this.generation) return;
        try {
          const conn = await this.start(cfg);
          if (gen !== this.generation) {
            this.teardown(conn);
            return;
          }
          this.conns.set(cfg.id, conn);
        } catch (e) {
          this.log(`mcp ${cfg.name}: ${e instanceof Error ? e.message : String(e)}`);
          this.conns.set(cfg.id, dead(cfg, e instanceof Error ? e.message : String(e)));
        }
      }),
    );
  }

  status(): Array<{ id: string; name: string; error: string | null; tools: McpToolInfo[] }> {
    return [...this.conns.values()].map((c) => ({ id: c.cfg.id, name: c.cfg.name, error: c.error, tools: c.tools }));
  }

  async call(server: string, name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    const conn = [...this.conns.values()].find((c) => c.cfg.name === server || c.cfg.id === server);
    if (!conn) throw new Error(`no MCP server "${server}". Add one in Settings → Skills & MCP.`);
    if (conn.error) throw new Error(conn.error);
    if (conn.kind === "stdio" && !conn.child.stdin.writable) throw new Error(conn.error ?? `${conn.cfg.name} is not running`);
    const result = (await this.rpc(conn, "tools/call", { name, arguments: args })) as {
      content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string }>;
      isError?: boolean;
    };
    const text = (result.content ?? []).filter((p) => p.type === "text" || p.text).map((p) => p.text ?? "").join("\n");
    const images = (result.content ?? [])
      .filter((p) => p.type === "image" && p.data)
      .map((p) => ({ mimeType: p.mimeType || "image/png", data: String(p.data) }));
    if (result.isError) throw new Error(text || `${name} failed`);
    if (images.length) return { text, images, raw: result };
    return text || result;
  }

  stopAll(): void {
    for (const id of [...this.conns.keys()]) this.stop(id);
  }

  private stop(id: string): void {
    const conn = this.conns.get(id);
    this.conns.delete(id);
    if (!conn) return;
    for (const p of conn.wait.values()) p.reject(new Error("MCP server stopped"));
    this.teardown(conn);
  }

  private teardown(conn: Conn): void {
    if (conn.kind === "stdio") killMcpChild(conn.child);
    if (conn.kind === "sse") conn.abort?.abort();
  }

  private async start(cfg: McpServerConfig): Promise<Conn> {
    const transport = cfg.transport || "stdio";
    if (transport === "http") return this.startHttp(cfg);
    if (transport === "sse") return this.startSse(cfg);
    return this.startStdio(cfg);
  }

  private async startStdio(cfg: McpServerConfig): Promise<StdioConn> {
    const conn = this.openStdio(cfg);
    try {
      await this.initialize(conn);
      this.notify(conn, "notifications/initialized", {});
      const listed = (await this.rpc(conn, "tools/list", {})) as { tools?: Array<{ name: string; description?: string }> };
      conn.tools = (listed.tools ?? []).map((t) => ({ server: cfg.name, name: t.name, description: t.description ?? "" }));
      return conn;
    } catch (e) {
      this.abandonStdio(conn);
      throw e;
    }
  }

  private openStdio(cfg: McpServerConfig): StdioConn {
    const child = spawnMcpProcess(cfg.command, splitArgs(cfg.args), parseEnv(cfg.env));
    const conn: StdioConn = {
      kind: "stdio",
      cfg,
      child,
      tools: [],
      error: null,
      buf: Buffer.alloc(0),
      next: 1,
      wait: new Map(),
      frame: "ndjson",
    };
    child.stdout.on("data", (d: Buffer) => this.onData(conn, d));
    child.stderr.on("data", (d: Buffer) => this.log(`mcp ${cfg.name}: ${d.toString("utf8").trim().slice(0, 300)}`));
    child.on("error", (e) => {
      conn.error = e.message;
      for (const p of [...conn.wait.values()]) p.reject(e);
    });
    child.on("exit", () => {
      conn.error = conn.error ?? "server exited";
      for (const p of [...conn.wait.values()]) p.reject(new Error(`${cfg.name} exited`));
    });
    return conn;
  }

  private async startHttp(cfg: McpServerConfig): Promise<HttpConn> {
    const conn: HttpConn = {
      kind: "http",
      cfg,
      tools: [],
      error: null,
      next: 1,
      wait: new Map(),
      sessionId: null,
    };
    await this.initializeRemote(conn);
    this.notifyRemote(conn, "notifications/initialized", {});
    const listed = (await this.rpc(conn, "tools/list", {})) as { tools?: Array<{ name: string; description?: string }> };
    conn.tools = (listed.tools ?? []).map((t) => ({ server: cfg.name, name: t.name, description: t.description ?? "" }));
    return conn;
  }

  /**
   * Classic MCP remote: GET url → SSE stream of JSON-RPC responses;
   * POST to the same url (or endpoint event) for requests.
   * Also accepts servers that only speak HTTP POST JSON-RPC on the same URL
   * when the SSE handshake fails (fallback to http behaviour).
   */
  private async startSse(cfg: McpServerConfig): Promise<Conn> {
    const url = cfg.url.trim();
    const headers = parseEnv(this.headerFor(cfg.id));
    const abort = new AbortController();
    const conn: SseConn = {
      kind: "sse",
      cfg,
      tools: [],
      error: null,
      next: 1,
      wait: new Map(),
      abort,
      postUrl: url,
      sessionId: null,
    };

    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { Accept: "text/event-stream", ...headers },
        signal: abort.signal,
      });
      if (!res.ok || !res.body) throw new Error(`SSE ${res.status} ${res.statusText}`);
      void this.readSse(conn, res.body);
      await this.initializeRemote(conn);
      this.notifyRemote(conn, "notifications/initialized", {});
      const listed = (await this.rpc(conn, "tools/list", {})) as { tools?: Array<{ name: string; description?: string }> };
      conn.tools = (listed.tools ?? []).map((t) => ({ server: cfg.name, name: t.name, description: t.description ?? "" }));
      return conn;
    } catch (e) {
      abort.abort();
      this.log(`mcp ${cfg.name}: SSE failed (${e instanceof Error ? e.message : String(e)}); trying HTTP POST`);
      return this.startHttp(cfg);
    }
  }

  private async readSse(conn: SseConn, body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        for (;;) {
          const sep = buf.indexOf("\n\n");
          if (sep < 0) break;
          const block = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          this.handleSseBlock(conn, block);
        }
      }
    } catch (e) {
      if (!conn.abort?.signal.aborted) {
        conn.error = e instanceof Error ? e.message : String(e);
        for (const p of [...conn.wait.values()]) p.reject(new Error(conn.error));
      }
    }
  }

  private handleSseBlock(conn: SseConn, block: string): void {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    const data = dataLines.join("\n");
    if (!data) return;
    if (event === "endpoint") {
      try {
        conn.postUrl = new URL(data, conn.cfg.url).toString();
      } catch {
        conn.postUrl = data;
      }
      return;
    }
    try {
      const msg = JSON.parse(data) as { id?: number; result?: unknown; error?: { message?: string } };
      if (msg.id === undefined) return;
      const pending = conn.wait.get(msg.id);
      if (!pending) return;
      conn.wait.delete(msg.id);
      if (msg.error) pending.reject(new Error(msg.error.message ?? "MCP error"));
      else pending.resolve(msg.result);
    } catch {
      /* ignore malformed SSE payloads */
    }
  }

  /**
   * Prefer newline-delimited JSON (current MCP stdio). Only fall back to
   * Content-Length frames if NDJSON gets no reply — never send both at once,
   * which confuses NDJSON-only servers.
   */
  private async initialize(conn: StdioConn): Promise<unknown> {
    const params = { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "rlm-ide", version: "0.2.0" } };
    try {
      return await this.handshake(conn, "ndjson", params, 8000);
    } catch {
      return await this.handshake(conn, "lsp", params, 12000);
    }
  }

  private handshake(conn: StdioConn, frame: Frame, params: unknown, timeoutMs: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = conn.next++;
      const timer = setTimeout(() => {
        conn.wait.delete(id);
        reject(new Error(`${conn.cfg.name} initialize timed out (${frame})`));
      }, timeoutMs);
      conn.wait.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          conn.frame = frame;
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.writeFrame(conn, frame, { jsonrpc: "2.0", id, method: "initialize", params });
    });
  }

  private async initializeRemote(conn: HttpConn | SseConn): Promise<unknown> {
    const params = { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "rlm-ide", version: "0.2.0" } };
    return this.rpc(conn, "initialize", params);
  }

  private notify(conn: StdioConn, method: string, params: unknown): void {
    this.write(conn, { jsonrpc: "2.0", method, params });
  }

  private notifyRemote(conn: HttpConn | SseConn, method: string, params: unknown): void {
    void this.postRemote(conn, { jsonrpc: "2.0", method, params }).catch((e) =>
      this.log(`mcp ${conn.cfg.name}: notify ${method} failed: ${e instanceof Error ? e.message : String(e)}`),
    );
  }

  private rpc(conn: Conn, method: string, params: unknown): Promise<unknown> {
    if (conn.kind === "http" || conn.kind === "sse") return this.rpcRemote(conn, method, params);
    const id = conn.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        conn.wait.delete(id);
        reject(new Error(`${conn.cfg.name} ${method} timed out`));
      }, conn.cfg.timeoutMs || 20000);
      conn.wait.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.write(conn, { jsonrpc: "2.0", id, method, params });
    });
  }

  private rpcRemote(conn: HttpConn | SseConn, method: string, params: unknown): Promise<unknown> {
    const id = conn.next++;
    const payload = { jsonrpc: "2.0", id, method, params };
    if (conn.kind === "sse") {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          conn.wait.delete(id);
          reject(new Error(`${conn.cfg.name} ${method} timed out`));
        }, conn.cfg.timeoutMs || 20000);
        conn.wait.set(id, {
          resolve: (v) => {
            clearTimeout(timer);
            resolve(v);
          },
          reject: (e) => {
            clearTimeout(timer);
            reject(e);
          },
        });
        void this.postRemote(conn, payload).catch((e) => {
          clearTimeout(timer);
          conn.wait.delete(id);
          reject(e instanceof Error ? e : new Error(String(e)));
        });
      });
    }
    return this.postRemote(conn, payload).then((reply) => {
      if (!reply || typeof reply !== "object") return reply;
      const msg = reply as { result?: unknown; error?: { message?: string } };
      if (msg.error) throw new Error(msg.error.message ?? "MCP error");
      return msg.result;
    });
  }

  private async postRemote(conn: HttpConn | SseConn, body: unknown): Promise<unknown> {
    const url = conn.kind === "sse" ? conn.postUrl : conn.cfg.url.trim();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: conn.kind === "sse" ? "application/json, text/event-stream" : "application/json",
      ...parseEnv(this.headerFor(conn.cfg.id)),
    };
    if (conn.sessionId) headers["Mcp-Session-Id"] = conn.sessionId;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), conn.cfg.timeoutMs || 20000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const sid = res.headers.get("mcp-session-id");
      if (sid) conn.sessionId = sid;
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      if (!text.trim()) return {};
      return JSON.parse(text) as unknown;
    } finally {
      clearTimeout(timer);
    }
  }

  private abandonStdio(conn: StdioConn): void {
    for (const p of [...conn.wait.values()]) p.reject(new Error("MCP server stopped"));
    conn.wait.clear();
    killMcpChild(conn.child);
  }

  private write(conn: StdioConn, msg: unknown): void {
    this.writeFrame(conn, conn.frame, msg);
  }

  private writeFrame(conn: StdioConn, frame: Frame, msg: unknown): void {
    const body = Buffer.from(JSON.stringify(msg));
    if (frame === "ndjson") {
      conn.child.stdin.write(body);
      conn.child.stdin.write("\n");
      return;
    }
    conn.child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    conn.child.stdin.write(body);
  }

  private onData(conn: StdioConn, d: Buffer): void {
    conn.buf = Buffer.concat([conn.buf, d]);
    for (;;) {
      let i = 0;
      while (i < conn.buf.length && (conn.buf[i] === 0x20 || conn.buf[i] === 0x09 || conn.buf[i] === 0x0d || conn.buf[i] === 0x0a)) i++;
      if (i) conn.buf = conn.buf.subarray(i);
      if (!conn.buf.length) return;
      if (conn.buf[0] === 0x7b) {
        const nl = conn.buf.indexOf(0x0a);
        if (nl < 0) return;
        const line = conn.buf.subarray(0, nl).toString("utf8").replace(/\r$/, "");
        conn.buf = conn.buf.subarray(nl + 1);
        this.takeMessage(conn, line);
        continue;
      }
      const headerEnd = conn.buf.indexOf("\r\n\r\n");
      if (headerEnd < 0) {
        const nl = conn.buf.indexOf(0x0a);
        if (nl >= 0 && !conn.buf.subarray(0, nl).toString("utf8").includes("Content-Length")) {
          conn.buf = conn.buf.subarray(nl + 1);
          continue;
        }
        return;
      }
      const header = conn.buf.subarray(0, headerEnd).toString("utf8");
      const m = /Content-Length:\s*(\d+)/i.exec(header);
      if (!m) {
        conn.buf = conn.buf.subarray(headerEnd + 4);
        continue;
      }
      const len = Number(m[1]);
      const start = headerEnd + 4;
      if (conn.buf.length < start + len) return;
      const raw = conn.buf.subarray(start, start + len).toString("utf8");
      conn.buf = conn.buf.subarray(start + len);
      this.takeMessage(conn, raw);
    }
  }

  private takeMessage(conn: StdioConn, raw: string): void {
    let msg: { id?: number; result?: unknown; error?: { message?: string } };
    try {
      msg = JSON.parse(raw) as typeof msg;
    } catch {
      return;
    }
    if (msg.id === undefined) return;
    const pending = conn.wait.get(msg.id);
    if (!pending) return;
    conn.wait.delete(msg.id);
    if (msg.error) pending.reject(new Error(msg.error.message ?? "MCP error"));
    else pending.resolve(msg.result);
  }
}

function normalizeCfg(c: McpServerConfig, headers: string): McpServerConfig {
  return {
    id: c.id,
    name: c.name,
    transport: c.transport || "stdio",
    command: c.command ?? "",
    args: c.args ?? "",
    env: c.env ?? "",
    url: c.url ?? "",
    headers,
    timeoutMs: c.timeoutMs ?? 20000,
    enabled: c.enabled !== false,
  };
}

function dead(cfg: McpServerConfig, error: string): Conn {
  return {
    kind: "stdio",
    cfg,
    child: { stdin: { writable: false }, kill() {}, stdout: { on() {} }, stderr: { on() {} }, on() {} } as unknown as ChildProcessWithoutNullStreams,
    tools: [],
    error,
    buf: Buffer.alloc(0),
    next: 1,
    wait: new Map(),
    frame: "ndjson",
  };
}

function publicCfg(c: McpServerConfig): Omit<McpServerConfig, "id"> {
  return {
    name: c.name,
    transport: c.transport || "stdio",
    command: c.command ?? "",
    args: c.args ?? "",
    env: c.env ?? "",
    url: c.url ?? "",
    headers: c.headers ?? "",
    timeoutMs: c.timeoutMs ?? 20000,
    enabled: c.enabled !== false,
  };
}

/** Splits a command-line argument string, keeping quoted pieces together. */
export function splitArgs(text: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const m of text.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3] ?? "");
  return out.filter(Boolean);
}

export function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0) env[t.slice(0, i).trim()] = t.slice(i + 1);
  }
  return env;
}

/**
 * Spawn an MCP server command the way Settings stores it (direct argv, not a shell line).
 * On Windows, npm shims (`npx`, `*.cmd`, `*.bat`) are not valid CreateProcess images, so
 * those go through `cmd.exe /d /s /c`. Real binaries (node, python, …) are spawned directly
 * so stdin/stdout pipes reach the MCP process.
 */
export function spawnMcpProcess(command: string, args: string[], extraEnv: Record<string, string>): ChildProcessWithoutNullStreams {
  const env = { ...process.env, ...extraEnv };
  const opts = { stdio: ["pipe", "pipe", "pipe"] as Array<"pipe">, env, windowsHide: true };
  if (process.platform !== "win32" || !needsWinCmdShim(command)) {
    return spawn(command, args, opts) as ChildProcessWithoutNullStreams;
  }
  const line = [quoteWin(command), ...args.map(quoteWin)].join(" ");
  return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", line], opts) as ChildProcessWithoutNullStreams;
}

function needsWinCmdShim(command: string): boolean {
  const base = command.replace(/^"|"$/g, "").split(/[/\\]/).pop()?.toLowerCase() ?? "";
  return base === "npx" || base === "npm" || base === "pnpm" || base === "yarn" || base.endsWith(".cmd") || base.endsWith(".bat");
}

function quoteWin(s: string): string {
  if (!s) return '""';
  if (!/[\s"]/u.test(s)) return s;
  return `"${s.replace(/"/g, '\\"')}"`;
}

function killMcpChild(child: ChildProcessWithoutNullStreams): void {
  if (process.platform === "win32" && child.pid) {
    spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `taskkill /pid ${child.pid} /T /F`], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }
  child.kill();
}
