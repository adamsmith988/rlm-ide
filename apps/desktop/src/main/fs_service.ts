import { promises as fs, watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { IGNORED_DIRS, isProbablyBinary, relPath, resolveInside, walk } from "@rlm/adapters";
import type { DirEntry, SearchHit } from "@rlm/contracts";

/** File access for the renderer, always confined to the open workspace. */
export class FsService {
  private root: string | null = null;
  private watcher: FSWatcher | null = null;
  private debounce = new Map<string, NodeJS.Timeout>();

  constructor(private readonly onChanged: (p: string) => void) {}

  open(root: string): void {
    this.root = path.resolve(root);
    this.watcher?.close();
    this.watcher = null;
    try {
      this.watcher = watch(this.root, { recursive: true }, (_ev, file) => {
        if (!file) return;
        const rel = file.toString().split(path.sep).join("/");
        if (rel.split("/").some((seg) => IGNORED_DIRS.has(seg))) return;
        const dir = path.posix.dirname(rel);
        clearTimeout(this.debounce.get(dir));
        this.debounce.set(
          dir,
          setTimeout(() => this.onChanged(rel), 150),
        );
      });
      // Linux recursive watches throw EACCES later (onchange) for dirs like /tmp/systemd-private-*.
      // Without a listener that becomes an uncaught main-process exception.
      this.watcher.on("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "EACCES" || err.code === "EPERM" || err.code === "ENOENT") return;
        this.watcher?.close();
        this.watcher = null;
      });
    } catch {
      this.watcher = null;
    }
  }

  current(): string | null {
    return this.root;
  }

  private abs(p: string): string {
    if (!this.root) throw new Error("no workspace open");
    return resolveInside(this.root, p);
  }

  async readDir(p: string): Promise<DirEntry[]> {
    const abs = this.abs(p);
    const entries = await fs.readdir(abs, { withFileTypes: true });
    return entries
      .filter((e) => e.name !== ".git")
      .map((e) => ({ name: e.name, path: relPath(this.root!, path.join(abs, e.name)), kind: e.isDirectory() ? ("dir" as const) : ("file" as const) }))
      .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1));
  }

  async readFile(p: string): Promise<{ content: string; binary: boolean; size: number }> {
    const abs = this.abs(p);
    const st = await fs.stat(abs);
    if (st.size > 20_000_000 || (await isProbablyBinary(abs))) return { content: "", binary: true, size: st.size };
    return { content: await fs.readFile(abs, "utf8"), binary: false, size: st.size };
  }

  async writeFile(p: string, content: string): Promise<void> {
    const abs = this.abs(p);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, content, "utf8");
  }

  async create(p: string, kind: "file" | "dir"): Promise<void> {
    const abs = this.abs(p);
    if (kind === "dir") await fs.mkdir(abs, { recursive: true });
    else {
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, "", { flag: "wx" });
    }
  }

  async rename(from: string, to: string): Promise<void> {
    await fs.rename(this.abs(from), this.abs(to));
  }

  async delete(p: string): Promise<void> {
    const abs = this.abs(p);
    if (abs === this.root) throw new Error("refusing to delete the workspace root");
    await fs.rm(abs, { recursive: true });
  }

  async listFiles(limit: number): Promise<string[]> {
    if (!this.root) return [];
    const out: string[] = [];
    for await (const f of walk(this.root, this.root, { n: limit })) out.push(relPath(this.root, f));
    return out;
  }

  async search(
    query: string,
    maxResults: number,
    opts?: {
      caseSensitive?: boolean;
      wholeWord?: boolean;
      regex?: boolean;
      excludeDirs?: string[];
    },
  ): Promise<SearchHit[]> {
    if (!this.root || !query) return [];
    const exclude = new Set(opts?.excludeDirs ?? ["node_modules", "dist", ".git"]);
    const match = buildLineMatcher(query, opts);
    if (!match) return [];

    const hits: SearchHit[] = [];
    const limit = { n: 20000 };
    for await (const f of walkFiltered(this.root, this.root, limit, exclude)) {
      const st = await fs.stat(f).catch(() => null);
      if (!st || st.size > 2_000_000) continue;
      if (await isProbablyBinary(f).catch(() => true)) continue;
      const lines = (await fs.readFile(f, "utf8")).split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (match(lines[i]!)) {
          hits.push({ path: relPath(this.root, f), line: i + 1, text: lines[i]!.trim().slice(0, 240) });
          if (hits.length >= maxResults) return hits;
        }
      }
    }
    return hits;
  }

  async replaceInFiles(edits: Array<{ path: string; line: number; from: string; to: string }>): Promise<number> {
    if (!this.root || edits.length === 0) return 0;
    const byPath = new Map<string, Array<{ line: number; from: string; to: string }>>();
    for (const e of edits) {
      const list = byPath.get(e.path) ?? [];
      list.push(e);
      byPath.set(e.path, list);
    }
    let written = 0;
    for (const [p, fileEdits] of byPath) {
      const abs = this.abs(p);
      let text: string;
      try {
        text = await fs.readFile(abs, "utf8");
      } catch {
        continue;
      }
      const lines = text.split("\n");
      let changed = false;
      for (const e of fileEdits) {
        const i = e.line - 1;
        if (i < 0 || i >= lines.length) continue;
        const line = lines[i]!;
        const idx = line.indexOf(e.from);
        if (idx >= 0) lines[i] = line.slice(0, idx) + e.to + line.slice(idx + e.from.length);
        else lines[i] = e.to;
        changed = true;
      }
      if (changed) {
        await fs.writeFile(abs, lines.join("\n"), "utf8");
        written++;
      }
    }
    return written;
  }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildLineMatcher(
  query: string,
  opts?: { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean },
): ((line: string) => boolean) | null {
  const caseSensitive = opts?.caseSensitive ?? false;
  const wholeWord = opts?.wholeWord ?? false;
  let source = opts?.regex ? query : escapeRe(query);
  if (wholeWord) source = `\\b(?:${source})\\b`;
  try {
    const re = new RegExp(source, caseSensitive ? undefined : "i");
    return (line) => re.test(line);
  } catch {
    return null;
  }
}

async function* walkFiltered(
  root: string,
  dir: string,
  limit: { n: number },
  exclude: Set<string>,
): AsyncGenerator<string> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    if (limit.n <= 0) return;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (exclude.has(e.name)) continue;
      yield* walkFiltered(root, full, limit, exclude);
    } else if (e.isFile()) {
      limit.n--;
      yield full;
    }
  }
}

