import { describeRanges, isSmallFixByRewrite, rewriteStats } from "../../domain/line_diff";

/** Executable cells are fenced as ```repl. Other fences (```python, ```ts) are shown, not run.
 * The closing fence must start a line, so backticks inside strings do not end a cell. */
const CELL_RE = /```repl[^\n]*\n([\s\S]*?)(?:^|\n)```[ \t]*(?=\n|$)/g;
const OPEN = "```repl";

/** Wire envelopes some chat models emit instead of ```repl. Tag names are protocol shapes, not model ids. */
const ENVELOPE_TAGS = ["tool_call", "function_call", "tool_request"] as const;
const ENVELOPE_OPENERS = [OPEN, ...ENVELOPE_TAGS.map((t) => `<${t}`), "<function="];

export function extractCells(text: string): string[] {
  const cells: string[] = [];
  for (const m of rewriteEnvelopes(text).matchAll(CELL_RE)) {
    const code = (m[1] ?? "").replace(/\s+$/, "");
    if (code.trim()) cells.push(code);
  }
  return cells;
}

export function stripCells(text: string): string {
  return rewriteEnvelopes(text).replace(CELL_RE, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** A ```repl fence or action envelope that was opened but never closed, typically because the reply hit the output
 * limit. Returns the index of the fence, or -1. */
export function unclosedCellAt(text: string): number {
  const rest = rewriteEnvelopes(text).replace(CELL_RE, (m) => " ".repeat(m.length));
  let best = rest.indexOf(OPEN);
  for (const tag of ENVELOPE_TAGS) {
    const open = rest.indexOf(`<${tag}`);
    if (open >= 0 && (best < 0 || open < best)) best = open;
  }
  const fn = rest.indexOf("<function=");
  if (fn >= 0 && (best < 0 || fn < best)) best = fn;
  return best;
}

/** Turn XML/JSON action envelopes into ```repl fences so the rest of the engine stays fence-only. */
export function rewriteEnvelopes(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const next = nextEnvelope(text, i);
    if (!next) {
      out += text.slice(i);
      break;
    }
    out += text.slice(i, next.start);
    const blocks = envelopeToPythonBlocks(text.slice(next.innerStart, next.innerEnd), next.nameHint);
    for (const code of blocks) {
      if (code.trim()) out += `\n${OPEN}\n${code.replace(/\s+$/, "")}\n\`\`\`\n`;
    }
    i = next.end;
  }
  return out;
}

type EnvelopeHit = { start: number; end: number; innerStart: number; innerEnd: number; nameHint: string };

function nextEnvelope(text: string, from: number): EnvelopeHit | null {
  let best: EnvelopeHit | null = null;
  for (const tag of ENVELOPE_TAGS) {
    const openTok = `<${tag}`;
    const start = text.indexOf(openTok, from);
    if (start < 0) continue;
    const gt = text.indexOf(">", start);
    if (gt < 0) continue;
    const closeTok = `</${tag}>`;
    const close = text.indexOf(closeTok, gt + 1);
    if (close < 0) continue;
    const hit = { start, end: close + closeTok.length, innerStart: gt + 1, innerEnd: close, nameHint: "" };
    if (!best || hit.start < best.start) best = hit;
  }
  const fn = text.indexOf("<function=", from);
  if (fn >= 0 && (!best || fn < best.start)) {
    const gt = text.indexOf(">", fn);
    const close = gt >= 0 ? text.indexOf("</function>", gt + 1) : -1;
    if (gt >= 0 && close >= 0) {
      const name = (text.slice(fn + "<function=".length, gt).match(/^[^\s>]+/)?.[0] ?? "").trim();
      best = { start: fn, end: close + "</function>".length, innerStart: gt + 1, innerEnd: close, nameHint: xmlUnescape(name) };
    }
  }
  return best;
}

function envelopeToPythonBlocks(inner: string, nameHint: string): string[] {
  const fnRe = /<function\s*=\s*([^>\s]+)[^>]*>([\s\S]*?)<\/function>|<function\s+name\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/function>/gi;
  const fns = [...inner.matchAll(fnRe)];
  if (fns.length > 1) {
    return fns.map((fn) => callToPython(xmlUnescape((fn[1] ?? fn[3] ?? "").trim()), parseParams(fn[2] ?? fn[4] ?? "")));
  }
  const parsed = parseEnvelopeBody(inner, nameHint);
  if (parsed) return [callToPython(parsed.name, parsed.args)];
  const trimmed = inner.trim();
  return trimmed && !trimmed.startsWith("<") ? [trimmed] : [];
}

function parseEnvelopeBody(inner: string, nameHint: string): { name: string; args: Record<string, string> } | null {
  const fn = /<function\s*=\s*([^>\s]+)[^>]*>([\s\S]*?)<\/function>/i.exec(inner) ?? /<function\s+name\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/function>/i.exec(inner);
  if (fn) return { name: xmlUnescape(fn[1]!.trim()), args: parseParams(fn[2] ?? "") };
  const invoke = /<invoke\s+name\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/invoke>/i.exec(inner);
  if (invoke) return { name: xmlUnescape(invoke[1]!.trim()), args: parseParams(invoke[2] ?? "") };
  const json = tryJsonObject(inner.trim());
  if (json) {
    const rec = json;
    const name = pickString(rec, ["name", "tool", "function", "tool_name", "toolName"]) ?? nameHint;
    const argsVal = pickRecord(rec, ["arguments", "parameters", "args", "input", "kwargs", "params"]);
    if (name) return { name, args: stringifyArgs(argsVal ?? restWithout(rec, ["name", "tool", "function", "tool_name", "toolName"])) };
  }
  if (nameHint) return { name: nameHint, args: parseParams(inner) };
  const params = parseParams(inner);
  if (Object.keys(params).length) return { name: nameHint, args: params };
  return null;
}

function parseParams(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /<parameter\s*=\s*([^>\s]+)[^>]*>([\s\S]*?)<\/parameter>|<parameter\s+name\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/parameter>|<param\s+name\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/param>/gi;
  for (const m of xml.matchAll(re)) {
    const key = xmlUnescape((m[1] ?? m[3] ?? m[5] ?? "").trim());
    const val = xmlUnescape((m[2] ?? m[4] ?? m[6] ?? "").replace(/^\n/, "").replace(/\n$/, ""));
    if (key) out[key] = val;
  }
  if (Object.keys(out).length) return out;
  const tagged = xml.matchAll(/<([a-zA-Z_][\w.]*)>([\s\S]*?)<\/\1>/g);
  for (const m of tagged) {
    const key = m[1]!;
    if (/^(function|invoke|parameter|param)$/i.test(key)) continue;
    out[key] = xmlUnescape(m[2] ?? "");
  }
  return out;
}

const BODY_ARG = /^(code|python|source|script|cell|expression|command|cmd|input|text|query|body)$/i;
const KERNEL_NAME = /^(repl|python|py|code|execute|eval)$/i;

function looksLikeSource(v: string): boolean {
  return v.includes("\n") || /\b(print|import|def |class |fs\.|shell\.|git\.|plan\.|task\.)\b/.test(v);
}

function pickSource(args: Record<string, string>): string | null {
  const entries = Object.entries(args);
  if (!entries.length) return null;
  const named = entries.find(([k]) => BODY_ARG.test(k));
  if (named) return named[1]!;
  if (entries.length === 1) return entries[0]![1]!;
  const codeish = entries.find(([, v]) => looksLikeSource(v));
  return codeish ? codeish[1]! : null;
}

function callToPython(name: string, args: Record<string, string>): string {
  const n = name.trim();
  if (!n) return pickSource(args) ?? "";
  if (KERNEL_NAME.test(n)) return pickSource(args) ?? "";
  const bodyKey = Object.keys(args).find((k) => BODY_ARG.test(k));
  if (bodyKey && !n.includes(".")) return args[bodyKey] ?? "";
  const kwargs = Object.entries(args)
    .map(([k, v]) => `${pythonIdent(k)}=${pythonLiteral(v)}`)
    .join(", ");
  const call = kwargs ? `${n}(${kwargs})` : `${n}()`;
  return `print(${call})`;
}

function pythonIdent(k: string): string {
  if (/^[A-Za-z_][\w]*$/.test(k)) return k;
  const cleaned = k.replace(/[^\w]/g, "_").replace(/^(\d)/, "_$1");
  return cleaned || "arg";
}

function pythonLiteral(v: string): string {
  const t = v.trim();
  if (t === "true" || t === "True") return "True";
  if (t === "false" || t === "False") return "False";
  if (t === "null" || t === "None") return "None";
  if (/^-?\d+(\.\d+)?$/.test(t)) return t;
  if (!v.includes("\n") && !v.includes('"') && v.length < 200) return JSON.stringify(v);
  const q = v.includes('"""') ? "'''" : '"""';
  return `${q}${v}${q}`;
}

function xmlUnescape(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

function tryJsonObject(s: string): Record<string, unknown> | null {
  const t = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (!t.startsWith("{")) return null;
  try {
    const v = JSON.parse(t) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function pickString(rec: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = rec[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

function pickRecord(rec: Record<string, unknown>, keys: string[]): Record<string, unknown> | null {
  for (const k of keys) {
    const v = rec[k];
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    if (typeof v === "string") {
      try {
        const p = JSON.parse(v) as unknown;
        if (p && typeof p === "object" && !Array.isArray(p)) return p as Record<string, unknown>;
      } catch {
        /* not json */
      }
    }
  }
  return null;
}

function restWithout(rec: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const skip = new Set(keys);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) if (!skip.has(k)) out[k] = v;
  return out;
}

function stringifyArgs(rec: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (v == null) continue;
    out[k] = typeof v === "string" ? v : JSON.stringify(v);
  }
  return out;
}

const BARE_CALL_RE = /^\s*(?:(?:[a-zA-Z_]\w*\s*=\s*)|(?:print\s*\(\s*))?([a-zA-Z_]\w*\.[a-zA-Z_]\w*|spawn_agents)\s*\(/;

/** Detects when a model wrote a tool call (e.g. `plan.write(...)`) as plain text or inside a non-`repl`
 * fence so it did not execute. Returns the first matching tool name, or null. */
export function findUnfencedToolCall(text: string, toolIds: ReadonlySet<string>, allowSpawn: boolean): string | null {
  for (const line of text.split("\n")) {
    const m = BARE_CALL_RE.exec(line);
    if (!m) continue;
    const name = m[1]!;
    if (name === "spawn_agents" ? allowSpawn : toolIds.has(name)) return name;
  }
  return null;
}

/** Appended when a cell hits the time limit, so the model changes approach instead of retrying the same cell. */
export function timeoutHint(limitSec: number): string {
  return [
    `[cell timed out after ${limitSec}s] repl cells are for quick steps; this work needs longer than the cell limit, and running the same cell again will time out again.`,
    "[hint] Write the long-running work (downloads, training, builds, pipelines) to a script that logs its progress to a file, start it with shell.run(command=..., background=True), then wait for it with shell.wait(pid=...) (one call per cell, repeat while running is True) or read the log, until it finishes. Make the script resumable (skip steps whose outputs already exist).",
  ].join("\n");
}

export interface FailedCell {
  code: string;
  error: string;
}

export interface CellRetry {
  changed: number;
  total: number;
  where: string;
}

/** A long cell sent again with small changes after it failed, i.e. a fix made by re-sending everything. */
export function retriedCell(prev: FailedCell | undefined, code: string): CellRetry | null {
  if (!prev) return null;
  const st = rewriteStats(prev.code, code);
  return isSmallFixByRewrite(st) ? { changed: st.changedLines, total: st.afterLines, where: describeRanges(st.ranges) } : null;
}

export function retriedCellText(r: CellRetry, refused: boolean): string {
  const what = `this cell repeats the previous failing cell with only ${r.changed} of ${r.total} lines changed (lines ${r.where})`;
  const how = 'Put the code in a file once with fs.write_file(path=..., content=...), run the file (shell.run(command="python file.py") or exec(open("file.py").read())), and fix errors in it with fs.edit_file so the parts that work stay as they are.';
  return refused ? `[not run] ${what}. Long cells are not re-sent to fix them. ${how}` : `[IDE] ${what}. Do not re-send long cells to fix them. ${how} The next re-sent copy of a failing long cell will not be run.`;
}

const lastLine = (s: string) =>
  s
    .trim()
    .split("\n")
    .filter((l) => l.trim())
    .pop()
    ?.trim() ?? "";

/** Appended when a cell fails with the same error as the previous failure. */
export function sameErrorHint(prevError: string, error: string): string {
  const a = lastLine(prevError);
  if (!a || a !== lastLine(error)) return "";
  return `[hint] Same error as the previous attempt (${a.slice(0, 200)}); that change did not fix it. Read the whole error and the code it points at, work out the cause, and change that.`;
}

/** A hint appended to a failed cell's output when the model wrote another language as Python. */
export function syntaxHint(code: string, error: string): string {
  if (!/SyntaxError/.test(error)) return "";
  if (/^\s*(const|let|var|function|import .* from|export )\b|console\.log\(|require\(|=>/m.test(code)) {
    return "[hint] repl blocks run Python. Run JavaScript with shell.run(command=\"node file.js\") or write it to a file with fs.write_file first.";
  }
  if (/unterminated string literal/.test(error) && /content\s*=\s*["'](?!["'])/.test(code)) {
    return '[hint] Pass file contents as a triple-quoted string: content="""...""".';
  }
  return "";
}

/** Removes reasoning a model wrote inline: closed blocks, a close tag whose opener was in the prompt template, and a
 * block the output limit cut off before it closed. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/^[\s\S]*?<\/think>/, "")
    .replace(/<think>[\s\S]*$/, "")
    .trim();
}

/** Streaming filter: passes prose through, swallows ```repl fences and action envelopes (they run
 * as code cells instead). Holds back a small tail so a marker split across chunks is detected. */
export class CellFenceFilter {
  private buf = "";
  private mode: "text" | "repl" | "env" = "text";
  private envClose = "";
  private static readonly CLOSE = /(?:^|\n)```[ \t]*(?=\n|$)/;

  push(chunk: string): string {
    this.buf += chunk;
    let out = "";
    for (;;) {
      if (this.mode === "text") {
        const hit = this.nextOpener(this.buf);
        if (!hit) {
          const hold = this.partialAny(this.buf);
          out += this.buf.slice(0, this.buf.length - hold);
          this.buf = this.buf.slice(this.buf.length - hold);
          return out;
        }
        out += this.buf.slice(0, hit.at);
        this.buf = this.buf.slice(hit.at + hit.open.length);
        if (hit.kind === "repl") this.mode = "repl";
        else {
          this.mode = "env";
          this.envClose = hit.close;
        }
      } else if (this.mode === "repl") {
        const nl = this.buf.indexOf("\n");
        if (nl === -1) return out;
        const m = CellFenceFilter.CLOSE.exec(this.buf.slice(nl));
        if (!m) return out;
        const end = nl + m.index + m[0].length;
        if (end >= this.buf.length) return out;
        this.buf = this.buf.slice(end);
        this.mode = "text";
      } else {
        const c = this.buf.indexOf(this.envClose);
        if (c === -1) {
          const hold = this.partialSuffix(this.buf, this.envClose);
          this.buf = this.buf.slice(this.buf.length - hold);
          return out;
        }
        this.buf = this.buf.slice(c + this.envClose.length);
        this.mode = "text";
        this.envClose = "";
      }
    }
  }

  /** The code of the cell currently being streamed, or null when outside a cell. */
  draft(): string | null {
    if (this.mode === "repl") {
      const nl = this.buf.indexOf("\n");
      return nl === -1 ? "" : this.buf.slice(nl + 1);
    }
    if (this.mode === "env") return this.buf;
    return null;
  }

  flush(): string {
    const rest = this.mode === "text" ? this.buf : "";
    this.buf = "";
    this.mode = "text";
    this.envClose = "";
    return rest;
  }

  private nextOpener(s: string): { kind: "repl" | "env"; at: number; open: string; close: string } | null {
    let best: { kind: "repl" | "env"; at: number; open: string; close: string } | null = null;
    const consider = (kind: "repl" | "env", tok: string, close: string) => {
      const at = s.indexOf(tok);
      if (at < 0) return;
      if (!best || at < best.at) best = { kind, at, open: tok, close };
    };
    consider("repl", OPEN, "```");
    for (const tag of ENVELOPE_TAGS) consider("env", `<${tag}`, `</${tag}>`);
    consider("env", "<function=", "</function>");
    return best;
  }

  private partialAny(s: string): number {
    let hold = 0;
    for (const tok of ENVELOPE_OPENERS) hold = Math.max(hold, this.partialSuffix(s, tok));
    return hold;
  }

  private partialSuffix(s: string, token: string): number {
    for (let n = Math.min(token.length - 1, s.length); n > 0; n--) {
      if (token.startsWith(s.slice(s.length - n))) return n;
    }
    return 0;
  }
}
