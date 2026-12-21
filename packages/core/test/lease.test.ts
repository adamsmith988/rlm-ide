import { describe, expect, it } from "vitest";
import { findLeaseConflict, leaseCovers, leasesOverlap, normalizeLeasePath, relatedKey, relativeToRoot, resolveToolPolicy, type ToolDescriptor } from "../src";

describe("lease paths", () => {
  it("normalizes separators, dot segments, trailing slashes and case", () => {
    expect(normalizeLeasePath("./Src\\App//main.TS")).toBe("src/app/main.ts");
    expect(normalizeLeasePath("src/lib/")).toBe("src/lib");
    expect(normalizeLeasePath("src/../lib/x.ts")).toBe("lib/x.ts");
    expect(normalizeLeasePath("")).toBe("");
  });

  it("turns an absolute path inside the project into a relative one", () => {
    expect(relativeToRoot("D:\\proj", "D:\\proj\\src\\a.ts")).toBe("src/a.ts");
    expect(relativeToRoot("/work/p", "/work/p/src/a.ts")).toBe("src/a.ts");
    expect(relativeToRoot("/work/p", "src/a.ts")).toBe("src/a.ts");
  });

  it("overlaps: same path, folder and its content, and paired source/test files", () => {
    expect(leasesOverlap("src/a.ts", "src/a.ts")).toBe(true);
    expect(leasesOverlap("src", "src/deep/a.ts")).toBe(true);
    expect(leasesOverlap("src/deep/a.ts", "src")).toBe(true);
    expect(leasesOverlap("src/a.ts", "src/a.test.ts")).toBe(true);
    expect(leasesOverlap("src/a.tsx", "src/a.spec.ts")).toBe(true);
    expect(leasesOverlap("src/a.ts", "src/__tests__/a.test.ts")).toBe(true);
    expect(leasesOverlap("pkg/mod.py", "pkg/test_mod.py")).toBe(true);
    expect(leasesOverlap("pkg/mod.py", "pkg/tests/test_mod.py")).toBe(true);
  });

  it("does not treat unrelated names as overlapping", () => {
    expect(leasesOverlap("src/a.ts", "src/ab.ts")).toBe(false);
    expect(leasesOverlap("src/a.ts", "src/a.css")).toBe(false);
    expect(leasesOverlap("src/lib", "src/library/x.ts")).toBe(false);
    expect(leasesOverlap("src/a.ts", "other/a.ts")).toBe(false);
    expect(relatedKey("makefile")).toBeNull();
  });

  it("covers: an entry, anything under a folder entry, and the paired file of an entry file", () => {
    expect(leaseCovers(["src/a.ts"], "src/a.ts")).toBe(true);
    expect(leaseCovers(["src/a.ts"], "src/a.test.ts")).toBe(true);
    expect(leaseCovers(["src/"], "src/x/y.ts")).toBe(true);
    expect(leaseCovers(["src/a.ts"], "src/b.ts")).toBe(false);
    expect(leaseCovers([], "src/a.ts")).toBe(false);
  });

  it("finds a conflict with another owner and ignores the owner's own leases", () => {
    const held = [
      { owner: "c1/agent-1", label: "todo 'one'", files: ["src/a.ts"] },
      { owner: "c2/main", label: "todo 'two'", files: ["docs/"] },
    ];
    expect(findLeaseConflict(["src/a.test.ts"], held, "c2/agent-9")?.label).toBe("todo 'one'");
    expect(findLeaseConflict(["docs/guide.md"], held, "c1/agent-1")?.label).toBe("todo 'two'");
    expect(findLeaseConflict(["src/a.ts"], held, "c1/agent-1")).toBeNull();
    expect(findLeaseConflict(["src/b.ts"], held, "c3/main")).toBeNull();
  });
});

describe("tool policy during a plan run", () => {
  const tool = (id: string, group: string): ToolDescriptor => ({ id, group, description: "", parameters: { type: "object" }, returns: "", sideEffects: false, timeoutSec: 5 });
  const all = [tool("fs.read_file", "fs"), tool("plan.claim", "planrun"), tool("plan.write", "plan")];

  it("offers the claim tools to the agent and its sub-agents only while a run is active", () => {
    const idle = resolveToolPolicy("agent", all);
    expect(idle.toolIds.has("plan.claim")).toBe(false);
    expect(idle.subagentToolIds.has("plan.claim")).toBe(false);
    const running = resolveToolPolicy("agent", all, null, { planRun: true });
    expect(running.toolIds.has("plan.claim")).toBe(true);
    expect(running.subagentToolIds.has("plan.claim")).toBe(true);
    expect(running.toolIds.has("plan.write")).toBe(false);
  });

  it("keeps the claim tools out of every other mode", () => {
    for (const mode of ["ask", "plan", "debug", "multitask"] as const) {
      expect(resolveToolPolicy(mode, all, null, { planRun: true }).toolIds.has("plan.claim")).toBe(false);
    }
  });
});
