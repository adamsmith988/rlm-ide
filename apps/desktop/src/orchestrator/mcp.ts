import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { McpServerConfig } from "@rlm/contracts";

export interface McpToolInfo {
  server: string;
  name: string;
  description: string;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

type Frame = "ndjson" | "lsp";

interface Conn {
  cfg: McpServerConfig;
  child: ChildProcessWithoutNullStreams;
  tools: McpToolInfo[];
  error: string | null;
  buf: Buffer;
  next: number;
  wait: Map<number, Pending>;
  /** New Python MCP servers write one JSON object per line. Older ones use Content-Length frames. */
  frame: Frame;
}

/** Speaks MCP over stdio with the servers in Settings. */
export class McpHub {
  private conns = new Map<string, Conn>();
  private generation = 0;

  constructor(private readonly log: (m: string) => void) {}

  async sync(servers: McpServerConfig[]): Promise<void> {
    const gen = ++this.generation;
    const wanted = new Map(servers.filter((s) => s.enabled && s.command.trim()).map((s) => [s.id, s]));
    for (const [id, conn] of this.conns) {
      if (!wanted.has(id) || JSON.stringify(publicCfg(wanted.get(id)!)) !== JSON.stringify(publicCfg(conn.cfg))) this.stop(id);
    }
    await Promise.all(
      [...wanted.values()].map(async (cfg) => {
        if (this.conns.has(cfg.id) || gen !== this.generation) return;
        try {
          const conn = await this.start(cfg);
          if (gen !== this.generation) {
            conn.child.kill();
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

  async call(server: string, name: string, args: Record<string, unknown>): Promise<unknown> {
    const conn = [...this.conns.values()].find((c) => c.cfg.name === server || c.cfg.id === server);
    if (!conn) throw new Error(`no MCP server "${server}". Add one in Settings → Skills & MCP.`);
    if (conn.error || !conn.child.stdin.writable) throw new Error(conn.error ?? `${conn.cfg.name} is not running`);
    const result = (await this.rpc(conn, "tools/call", { name, arguments: args })) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
    const text = (result.content ?? []).map((p) => p.text ?? "").join("\n");
    if (result.isError) throw new Error(text || `${name} failed`);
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
    killMcpChild(conn.child);
  }

  private open(cfg: McpServerConfig): Conn {
    const child = spawnMcpProcess(cfg.command, splitArgs(cfg.args), parseEnv(cfg.env));
    const conn: Conn = { cfg, child, tools: [], error: null, buf: Buffer.alloc(0), next: 1, wait: new Map(), frame: "ndjson" };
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

  private async start(cfg: McpServerConfig): Promise<Conn> {
    const conn = this.open(cfg);
    try {
      await this.initialize(conn);
      this.notify(conn, "notifications/initialized", {});
      const listed = (await this.rpc(conn, "tools/list", {})) as { tools?: Array<{ name: string; description?: string }> };
      conn.tools = (listed.tools ?? []).map((t) => ({ server: cfg.name, name: t.name, description: t.description ?? "" }));
      return conn;
    } catch (e) {
      this.abandon(conn);
      throw e;
    }
  }

  /**
   * Prefer newline-delimited JSON (current MCP stdio). Only fall back to
   * Content-Length frames if NDJSON gets no reply — never send both at once,
   * which confuses NDJSON-only servers.
   */
  private async initialize(conn: Conn): Promise<unknown> {
    const params = { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "rlm-ide", version: "0.2.0" } };
    try {
      return await this.handshake(conn, "ndjson", params, 8000);
    } catch {
      return await this.handshake(conn, "lsp", params, 12000);
    }
  }

  private handshake(conn: Conn, frame: Frame, params: unknown, timeoutMs: number): Promise<unknown> {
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

  private notify(conn: Conn, method: string, params: unknown): void {
    this.write(conn, { jsonrpc: "2.0", method, params });
  }

  private rpc(conn: Conn, method: string, params: unknown): Promise<unknown> {
    const id = conn.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        conn.wait.delete(id);
        reject(new Error(`${conn.cfg.name} ${method} timed out`));
      }, 20000);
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

  private abandon(conn: Conn): void {
    for (const p of [...conn.wait.values()]) p.reject(new Error("MCP server stopped"));
    conn.wait.clear();
    killMcpChild(conn.child);
  }

  private write(conn: Conn, msg: unknown): void {
    this.writeFrame(conn, conn.frame, msg);
  }

  private writeFrame(conn: Conn, frame: Frame, msg: unknown): void {
    const body = Buffer.from(JSON.stringify(msg));
    if (frame === "ndjson") {
      conn.child.stdin.write(body);
      conn.child.stdin.write("\n");
      return;
    }
    conn.child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    conn.child.stdin.write(body);
  }

  private onData(conn: Conn, d: Buffer): void {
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

  private takeMessage(conn: Conn, raw: string): void {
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

function dead(cfg: McpServerConfig, error: string): Conn {
  return {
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
  return { name: c.name, command: c.command, args: c.args, env: c.env, enabled: c.enabled };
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
 * On Windows, npm shims (`npx`, `*.cmd`) are not valid CreateProcess images, so we run
 * through `cmd.exe /d /s /c` with quoted argv — still dynamic for any user-added server.
 */
export function spawnMcpProcess(command: string, args: string[], extraEnv: Record<string, string>): ChildProcessWithoutNullStreams {
  const env = { ...process.env, ...extraEnv };
  const opts = { stdio: ["pipe", "pipe", "pipe"] as Array<"pipe">, env, windowsHide: true };
  if (process.platform !== "win32") {
    return spawn(command, args, opts) as ChildProcessWithoutNullStreams;
  }
  const line = [quoteWin(command), ...args.map(quoteWin)].join(" ");
  return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", line], opts) as ChildProcessWithoutNullStreams;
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
