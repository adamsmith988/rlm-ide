import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface McpImagePart {
  mimeType: string;
  data: string;
}

export interface McpNormalizedResult {
  text: string;
  image?: string;
  savedPath?: string;
  savedPaths: string[];
  server: string;
  tool: string;
  /** Compact note for the agent — never invent UI buttons. */
  viewHint: string;
}

export interface McpActivityEntry {
  id: string;
  at: number;
  server: string;
  tool: string;
  ok: boolean;
  durationMs: number;
  textPreview: string;
  savedPath: string | null;
  image: string | null;
  error: string | null;
  /** Compact JSON of request args for the MCP panel Request column. */
  argsPreview: string | null;
}

const MAX_ACTIVITY = 80;

/** Ring buffer of recent MCP calls for the bottom MCP panel. */
export class McpActivityLog {
  private entries: McpActivityEntry[] = [];

  push(e: McpActivityEntry): void {
    this.entries.push(e);
    if (this.entries.length > MAX_ACTIVITY) this.entries = this.entries.slice(-MAX_ACTIVITY);
  }

  list(): McpActivityEntry[] {
    return [...this.entries].reverse();
  }

  clear(): void {
    this.entries = [];
  }
}

function stamp(): string {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function safeSeg(s: string): string {
  return s.replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "mcp";
}

function extFor(mime: string): string {
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  if (mime.includes("gif")) return "gif";
  return "png";
}

/** Output root: <workspace>/.rlm/mcp-output/<server>/ */
export function mcpOutputDir(workspaceRoot: string, server: string): string {
  return path.join(workspaceRoot, ".rlm", "mcp-output", safeSeg(server));
}

function uniquePath(dir: string, base: string, ext: string): string {
  let file = path.join(dir, `${base}.${ext}`);
  if (!existsSync(file)) return file;
  for (let i = 2; i < 1000; i++) {
    file = path.join(dir, `${base}-${i}.${ext}`);
    if (!existsSync(file)) return file;
  }
  return path.join(dir, `${base}-${Date.now()}.${ext}`);
}

/** Pull filesystem paths mentioned in MCP text payloads (export_image `saved`, etc.). */
export function extractSavedPaths(text: string): string[] {
  if (!text) return [];
  const out: string[] = [];
  try {
    const parsed = JSON.parse(text) as unknown;
    collectPaths(parsed, out);
  } catch {
    /* not JSON */
  }
  const re = /(?:[A-Za-z]:\\|\/)[^\s"'\\]+?\.(?:png|jpe?g|webp|gif|pdf|json)/gi;
  for (const m of text.matchAll(re)) {
    if (m[0] && !out.includes(m[0])) out.push(m[0]);
  }
  return out;
}

function collectPaths(v: unknown, out: string[]): void {
  if (typeof v === "string") {
    if (/^(?:[A-Za-z]:\\|\/).+\.(?:png|jpe?g|webp|gif|pdf|json)$/i.test(v) && existsSync(v) && !out.includes(v)) out.push(v);
    return;
  }
  if (Array.isArray(v)) {
    for (const x of v) collectPaths(x, out);
    return;
  }
  if (v && typeof v === "object") {
    for (const x of Object.values(v as Record<string, unknown>)) collectPaths(x, out);
  }
}

/**
 * Persist image bytes + any exported files into the workspace MCP output folder.
 * `attach` turns PNG/JPEG bytes into an IDE-displayable `rlm-attach://` URL (no huge base64 in chat events).
 */
export async function materializeMcpResult(opts: {
  workspaceRoot: string | null;
  server: string;
  tool: string;
  text: string;
  images: McpImagePart[];
  attach: (buf: Buffer) => Promise<{ url: string; file: string } | null>;
}): Promise<McpNormalizedResult> {
  const savedPaths: string[] = [];
  let image: string | undefined;
  let primarySaved: string | undefined;

  const mentioned = extractSavedPaths(opts.text);
  if (opts.workspaceRoot) {
    const dir = mcpOutputDir(opts.workspaceRoot, opts.server);
    mkdirSync(dir, { recursive: true });
    const base = `${stamp()}-${safeSeg(opts.tool)}`;

    for (const src of mentioned) {
      try {
        if (!existsSync(src)) continue;
        const ext = path.extname(src).replace(/^\./, "") || "bin";
        const dest = uniquePath(dir, base, ext);
        copyFileSync(src, dest);
        savedPaths.push(dest);
      } catch {
        if (existsSync(src)) savedPaths.push(src);
      }
    }

    for (let i = 0; i < opts.images.length; i++) {
      const img = opts.images[i]!;
      const buf = Buffer.from(img.data, "base64");
      const ext = extFor(img.mimeType);
      const dest = uniquePath(dir, i === 0 ? base : `${base}-img${i + 1}`, ext);
      writeFileSync(dest, buf);
      savedPaths.push(dest);
      if (!image) {
        const attached = await opts.attach(buf);
        if (attached) {
          image = attached.url;
          primarySaved = dest;
        } else {
          /* fallback: data URL only if attach unavailable (tests) — keep small tools only */
          if (buf.length < 400_000) image = `data:${img.mimeType};base64,${img.data}`;
          primarySaved = dest;
        }
      }
    }
  } else {
    /* no workspace — still attach first image for chat preview */
    for (const img of opts.images) {
      const buf = Buffer.from(img.data, "base64");
      const attached = await opts.attach(buf);
      if (attached && !image) {
        image = attached.url;
        primarySaved = attached.file;
        savedPaths.push(attached.file);
      }
    }
    for (const src of mentioned) if (existsSync(src)) savedPaths.push(src);
  }

  if (!primarySaved && savedPaths[0]) primarySaved = savedPaths[0];

  const viewHint = primarySaved
    ? `Saved to ${primarySaved}. Open that file or the MCP panel (bottom → MCP) to verify. There is no View Screenshot button.`
    : opts.images.length
      ? "Image returned but could not be saved (open a workspace folder). Check the MCP panel."
      : "No image artifact. Use export_image / view_screenshot when you need a visual file.";

  return {
    text: opts.text,
    image,
    savedPath: primarySaved,
    savedPaths,
    server: opts.server,
    tool: opts.tool,
    viewHint,
  };
}
