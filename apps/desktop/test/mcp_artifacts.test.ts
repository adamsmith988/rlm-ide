import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { extractSavedPaths, materializeMcpResult, mcpOutputDir } from "../src/orchestrator/mcp_artifacts";

const root = mkdtempSync(path.join(tmpdir(), "mcp-art-"));

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("mcp artifacts", () => {
  it("extracts saved paths from export JSON", () => {
    const p = path.join(root, "out.png");
    writeFileSync(p, Buffer.from([1, 2, 3]));
    expect(extractSavedPaths(JSON.stringify({ saved: [p], exported: ["png"] }))).toContain(p);
  });

  it("writes images under .rlm/mcp-output and returns attach url", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const r = await materializeMcpResult({
      workspaceRoot: root,
      server: "aiva-canva",
      tool: "view_screenshot",
      text: '{"ok":true}',
      images: [{ mimeType: "image/png", data: png.toString("base64") }],
      attach: async (buf) => ({ url: "rlm-attach://img/test.png", file: path.join(root, "attach.png") }),
    });
    expect(r.image).toBe("rlm-attach://img/test.png");
    expect(r.savedPath).toBeTruthy();
    expect(r.savedPath!.includes(`${path.sep}.rlm${path.sep}mcp-output${path.sep}`)).toBe(true);
    expect(readFileSync(r.savedPath!).length).toBeGreaterThan(10);
    expect(r.viewHint).toContain("Saved to");
    expect(mcpOutputDir(root, "aiva-canva")).toContain(path.join(".rlm", "mcp-output", "aiva-canva"));
  });
});
