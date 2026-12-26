import path from "node:path";
import { IpcSchemas, type IpcChannel } from "@rlm/contracts";
import type { ZodType } from "zod";

export type CliMode = { kind: "gui" } | { kind: "cli"; args: string[] };

export type CliFlags = {
  root: string | null;
  json: boolean;
  yes: boolean;
  rest: string[];
};

/** Electron and the packaged binary inject their own flags; the CLI only sees what is left. */
export function parseCliMode(argv: string[], execPath: string): CliMode {
  const base = path.basename(execPath).replace(/\.exe$/i, "").toLowerCase();
  const skipExec = argv[0] === execPath || path.basename(argv[0] ?? "") === path.basename(execPath);
  const raw = skipExec ? argv.slice(1) : argv.slice();
  const withoutApp = stripAppPath(raw.filter((a) => !isHostFlag(a)));
  if (base === "rlm") return { kind: "cli", args: withoutApp };
  const i = withoutApp.indexOf("--cli");
  if (i >= 0) return { kind: "cli", args: [...withoutApp.slice(0, i), ...withoutApp.slice(i + 1)].filter((a) => a !== "--cli") };
  return { kind: "gui" };
}

function stripAppPath(args: string[]): string[] {
  const a = args[0];
  if (!a) return args;
  if (a === "." || a.endsWith("index.js") || /[/\\]apps[/\\]desktop$/.test(a)) return args.slice(1);
  return args;
}

function isHostFlag(a: string): boolean {
  return /^(--no-sandbox|--disable-gpu|--inspect(-brk)?(=.*)?|--remote-debugging-port=.*)$/.test(a);
}

export function parseCliFlags(args: string[]): CliFlags {
  let root: string | null = null;
  let json = false;
  let yes = false;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--json") json = true;
    else if (a === "--yes" || a === "-y") yes = true;
    else if (a === "--root" || a === "-C") {
      root = args[++i] ?? null;
    } else if (a.startsWith("--root=")) root = a.slice("--root=".length);
    else rest.push(a);
  }
  return { root, json, yes, rest };
}

export function isIpcChannel(name: string): name is IpcChannel {
  return Object.prototype.hasOwnProperty.call(IpcSchemas, name);
}

export function ipcChannelNames(): IpcChannel[] {
  return Object.keys(IpcSchemas) as IpcChannel[];
}

/** Build an IPC payload from JSON or `--field value` flags whose names come from the channel schema. */
export function payloadFromArgs(schema: ZodType, args: string[]): Record<string, unknown> {
  if (args.length === 1 && args[0]!.startsWith("{")) {
    const v = JSON.parse(args[0]!) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("payload JSON must be an object");
    return v as Record<string, unknown>;
  }
  const shape = objectShape(schema);
  const keys = Object.keys(shape);
  const out: Record<string, unknown> = {};
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!a.startsWith("--")) {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const key = (eq >= 0 ? a.slice(2, eq) : a.slice(2)).replace(/-/g, "");
    const matched = keys.find((k) => k.toLowerCase() === key.toLowerCase() || k.toLowerCase().replace(/_/g, "") === key.toLowerCase());
    if (!matched) throw new Error(`unknown field --${eq >= 0 ? a.slice(2, eq) : a.slice(2)}; this channel accepts: ${keys.join(", ") || "(none)"}`);
    let raw: string;
    if (eq >= 0) raw = a.slice(eq + 1);
    else if (args[i + 1] !== undefined && !args[i + 1]!.startsWith("--")) raw = args[++i]!;
    else raw = "true";
    out[matched] = coerce(raw);
  }
  if (positional.length) {
    const missing = keys.filter((k) => isRequiredString(shape[k]!) && out[k] === undefined);
    if (missing.length !== 1) throw new Error(`unexpected arguments: ${positional.join(" ")}. Pass --field value (fields: ${keys.join(", ") || "none"}).`);
    out[missing[0]!] = positional.join(" ");
  }
  return out;
}

function objectShape(schema: ZodType): Record<string, ZodType> {
  const inner = unwrap(schema);
  const def = inner as unknown as { shape?: Record<string, ZodType> };
  return def.shape ?? {};
}

function unwrap(schema: ZodType): ZodType {
  let cur: ZodType = schema;
  for (let i = 0; i < 8; i++) {
    const d = cur as unknown as { typeName?: string; innerType?: ZodType; schema?: ZodType };
    const t = (cur as unknown as { _def?: { typeName?: string; innerType?: ZodType; schema?: ZodType } })._def;
    const name = t?.typeName ?? d.typeName;
    if (name === "ZodOptional" || name === "ZodDefault" || name === "ZodNullable") {
      cur = (t?.innerType ?? t?.schema ?? d.innerType ?? d.schema)!;
      continue;
    }
    break;
  }
  return cur;
}

function isRequiredString(schema: ZodType): boolean {
  const d = (schema as unknown as { _def?: { typeName?: string } })._def;
  if (d?.typeName === "ZodOptional" || d?.typeName === "ZodDefault") return false;
  const inner = unwrap(schema);
  return (inner as unknown as { _def?: { typeName?: string } })._def?.typeName === "ZodString";
}

function coerce(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (raw.startsWith("{") || raw.startsWith("[")) return JSON.parse(raw) as unknown;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
}
