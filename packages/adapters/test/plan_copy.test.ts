import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isUnderPlanDir, resolvedRel } from "../src/fs/confine";

describe("copy plan path", () => {
  it("treats a path that resolves into .RLMcode/plans as already stored", () => {
    const root = mkdtempSync(path.join(tmpdir(), "rlm-plan-copy-"));
    mkdirSync(path.join(root, ".RLMcode", "plans"), { recursive: true });
    mkdirSync(path.join(root, "subdir"), { recursive: true });
    writeFileSync(path.join(root, ".RLMcode", "plans", "a.plan.md"), "# a\n");
    writeFileSync(path.join(root, "subdir", "b.plan.md"), "# b\n");

    const inside = resolvedRel(root, "subdir/../.RLMcode/plans/a.plan.md");
    expect(inside).toBe(".RLMcode/plans/a.plan.md");
    expect(isUnderPlanDir(inside)).toBe(true);

    const outside = resolvedRel(root, "subdir/b.plan.md");
    expect(isUnderPlanDir(outside)).toBe(false);
  });
});
