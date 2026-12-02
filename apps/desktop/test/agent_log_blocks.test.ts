import { describe, expect, it } from "vitest";
import { filterAgentLogBlocks, parseAgentLog } from "../src/renderer/src/components/terminal/agentLogBlocks";

describe("parseAgentLog", () => {
  it("splits code cells into blocks", () => {
    const log = "\n\n$ python\nprint(1)\n1\n\n$ python\nprint(2)\n2";
    const blocks = parseAgentLog(log);
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    expect(blocks[0]!.text).toContain("print(1)");
    expect(blocks[1]!.text).toContain("print(2)");
  });

  it("filters by query", () => {
    const blocks = parseAgentLog("\n\n$ python\nfoo\n\n$ python\nbar");
    expect(filterAgentLogBlocks(blocks, "bar")).toHaveLength(1);
    expect(filterAgentLogBlocks(blocks, "")).toHaveLength(blocks.length);
  });
});
