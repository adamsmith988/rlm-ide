import type { TurnEvent } from "@rlm/contracts";

/** Claude Code-style stderr lines for a turn. JSON/CLI stdout stays the final answer only. */
export function cliActivity(ev: TurnEvent): string | null {
  switch (ev.type) {
    case "tool_call":
      return `⏺ ${ev.call.toolId}${hint(ev.call.args)}`;
    case "tool_result":
      return ev.ok ? `  ⎿  done${ms(ev.durationMs)}` : `  ⎿  failed${ms(ev.durationMs)}`;
    case "code_cell":
      return `⏺ ${firstLine(ev.code)}`;
    case "cell_done":
      return ev.ok ? `  ⎿  ok${ms(ev.durationMs)}` : `  ⎿  ${firstLine(ev.error ?? "error")}`;
    case "status":
      return ev.text ? `  ${ev.text}` : null;
    default:
      return null;
  }
}

function hint(args: Record<string, unknown>): string {
  const v = Object.values(args).find((x) => typeof x === "string" && x.length > 0 && x.length < 120 && !x.includes("\n"));
  return typeof v === "string" ? ` ${v}` : "";
}

function firstLine(s: string): string {
  const line = s.trim().split("\n").find((l) => l.trim()) ?? "";
  return line.length > 88 ? `${line.slice(0, 85)}...` : line;
}

function ms(n: number | undefined): string {
  return n == null ? "" : ` (${n}ms)`;
}
