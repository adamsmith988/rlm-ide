import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(__filename);

/** First existing of: Windows PowerShell, PowerShell 7 on PATH, then the command processor. A bare "powershell.exe"
 * fails with "File not found" when PATH is trimmed or PowerShell is not installed (e.g. Server Core, Wine). */
export function windowsShell(env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): string {
  const root = env.SystemRoot ?? env.windir ?? "C:\\Windows";
  const onPath = (exe: string) => (env.PATH ?? env.Path ?? "").split(";").filter(Boolean).map((d) => path.win32.join(d, exe));
  const candidates = [path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ...onPath("pwsh.exe"), ...onPath("powershell.exe"), env.ComSpec ?? "", path.win32.join(root, "System32", "cmd.exe")];
  return candidates.find((c) => c && exists(c)) ?? "cmd.exe";
}

interface IPty {
  pid: number;
  write(d: string): void;
  resize(c: number, r: number): void;
  kill(): void;
  onData(cb: (d: string) => void): void;
  onExit(cb: (e: { exitCode: number }) => void): void;
}

/** Integrated terminal sessions (node-pty). */
export class PtyService {
  private readonly ptys = new Map<string, IPty>();
  private n = 0;

  constructor(
    private readonly onData: (id: string, data: string) => void,
    private readonly onExit: (id: string, code: number) => void,
  ) {}

  /** Discovered shells the user may pick (closed catalog of what exists on this machine). */
  profiles(): Array<{ id: string; label: string; path: string }> {
    if (process.platform !== "win32") {
      const sh = process.env.SHELL || "/bin/bash";
      return [{ id: "default", label: path.basename(sh), path: sh }];
    }
    const root = process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows";
    const candidates: Array<{ id: string; label: string; path: string }> = [
      { id: "powershell", label: "Windows PowerShell", path: path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe") },
      { id: "cmd", label: "Command Prompt", path: process.env.ComSpec || path.win32.join(root, "System32", "cmd.exe") },
    ];
    for (const d of (process.env.PATH ?? process.env.Path ?? "").split(";").filter(Boolean)) {
      const pwsh = path.win32.join(d, "pwsh.exe");
      if (existsSync(pwsh) && !candidates.some((c) => c.id === "pwsh")) candidates.splice(1, 0, { id: "pwsh", label: "PowerShell 7", path: pwsh });
    }
    return candidates.filter((c) => existsSync(c.path));
  }

  create(cwd: string, cols: number, rows: number, profileId?: string): string {
    const pty = require("node-pty") as { spawn(file: string, args: string[], opts: Record<string, unknown>): IPty };
    const profiles = this.profiles();
    const picked = profileId ? profiles.find((p) => p.id === profileId) : null;
    const shell = picked?.path ?? (process.platform === "win32" ? windowsShell() : process.env.SHELL || "/bin/bash");
    const p = pty.spawn(shell, [], { name: "xterm-256color", cols, rows, cwd: cwd || os.homedir(), env: { ...process.env, TERM: "xterm-256color" } });
    const id = `pty${++this.n}`;
    this.ptys.set(id, p);
    p.onData((d) => this.onData(id, d));
    p.onExit((e) => {
      this.ptys.delete(id);
      this.onExit(id, e.exitCode);
    });
    return id;
  }

  write(id: string, data: string): void {
    this.ptys.get(id)?.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    this.ptys.get(id)?.resize(cols, rows);
  }

  kill(id: string): void {
    this.ptys.get(id)?.kill();
    this.ptys.delete(id);
  }

  killAll(): void {
    for (const p of this.ptys.values()) p.kill();
    this.ptys.clear();
  }
}
