import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { paths } from "./paths";

const MAX_BYTES = 256 * 1024;
const MAX_ENTRIES = 50;

export interface LocalHistoryEntry {
  id: string;
  ts: number;
  bytes: number;
}

function workspaceHash(workspaceRoot: string): string {
  return createHash("sha1").update(path.resolve(workspaceRoot)).digest("hex").slice(0, 20);
}

function fileDir(workspaceRoot: string, relPath: string): string {
  const safe = relPath.split(/[/\\]/).filter((p) => p && p !== "." && p !== "..");
  return path.join(paths.userData, "local-history", workspaceHash(workspaceRoot), ...safe);
}

function stampName(ts: number): string {
  return new Date(ts).toISOString().replace(/:/g, "-") + ".json";
}

/** Per-file content snapshots under userData, capped by size and count. */
export class LocalHistory {
  async snapshot(workspaceRoot: string, relPath: string, content: string): Promise<string | null> {
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > MAX_BYTES) return null;

    const dir = fileDir(workspaceRoot, relPath);
    await fs.mkdir(dir, { recursive: true });

    const ts = Date.now();
    const id = stampName(ts);
    await fs.writeFile(path.join(dir, id), JSON.stringify({ ts, content }), "utf8");

    const entries = await this.list(workspaceRoot, relPath);
    for (const old of entries.slice(MAX_ENTRIES)) {
      await fs.unlink(path.join(dir, old.id)).catch(() => {});
    }
    return id;
  }

  async list(workspaceRoot: string, relPath: string): Promise<LocalHistoryEntry[]> {
    const dir = fileDir(workspaceRoot, relPath);
    let names: string[];
    try {
      names = await fs.readdir(dir);
    } catch {
      return [];
    }
    const out: LocalHistoryEntry[] = [];
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        const raw = JSON.parse(await fs.readFile(path.join(dir, name), "utf8")) as { ts?: number; content?: string };
        if (typeof raw.ts !== "number" || typeof raw.content !== "string") continue;
        out.push({ id: name, ts: raw.ts, bytes: Buffer.byteLength(raw.content, "utf8") });
      } catch {
        /* skip corrupt */
      }
    }
    return out.sort((a, b) => b.ts - a.ts);
  }

  async read(workspaceRoot: string, relPath: string, id: string): Promise<string> {
    const base = path.basename(id);
    if (base !== id || !id.endsWith(".json")) throw new Error("invalid history id");
    const raw = JSON.parse(await fs.readFile(path.join(fileDir(workspaceRoot, relPath), id), "utf8")) as { content?: string };
    if (typeof raw.content !== "string") throw new Error("corrupt history entry");
    return raw.content;
  }

  /** Alias for read — caller writes the file. */
  restore(workspaceRoot: string, relPath: string, id: string): Promise<string> {
    return this.read(workspaceRoot, relPath, id);
  }
}
