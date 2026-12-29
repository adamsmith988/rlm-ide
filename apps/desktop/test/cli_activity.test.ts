import { describe, expect, it } from "vitest";
import { cliActivity } from "../src/main/cli_activity";

describe("cliActivity", () => {
  it("prints a tool line from whatever string arg is present, not a hard-coded field", () => {
    expect(cliActivity({ type: "tool_call", turnId: "t", seq: 1, call: { callId: "c", toolId: "fs.read_file", args: { path: "NOTES.md" } }, agentPath: [] })).toBe("⏺ fs.read_file NOTES.md");
    expect(cliActivity({ type: "tool_result", turnId: "t", seq: 2, callId: "c", ok: true, result: null, durationMs: 3 })).toBe("  ⎿  done (3ms)");
  });

  it("prints the first line of a repl cell", () => {
    expect(cliActivity({ type: "code_cell", turnId: "t", seq: 1, cellId: "k", code: 'print(fs.list_dir("."))\nprint(2)', agentPath: [] })).toBe('⏺ print(fs.list_dir("."))');
  });
});
