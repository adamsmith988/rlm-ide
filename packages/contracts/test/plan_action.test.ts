import { describe, expect, it } from "vitest";
import { parsePlan, planAction, planBuildIntent, planFingerprint, serializePlan, type PlanDoc } from "../src/plan";

const doc = (patch: Partial<PlanDoc> = {}): PlanDoc => ({
  name: "Ship",
  overview: "Notes",
  todos: [
    { id: "t1", content: "Write", status: "completed" },
    { id: "t2", content: "Check", status: "pending" },
  ],
  decisions: [],
  body: "Body",
  ...patch,
});

describe("plan fingerprint and build action", () => {
  it("ignores todo status and changes when the text changes", () => {
    const base = doc();
    const same = doc({ todos: [{ id: "t1", content: "Write", status: "pending" }, { id: "t2", content: "Check", status: "in_progress" }] });
    expect(planFingerprint(base)).toBe(planFingerprint(same));
    expect(planFingerprint(doc({ body: "Other" }))).not.toBe(planFingerprint(base));
    expect(planFingerprint(doc({ todos: [{ id: "t1", content: "Write more", status: "completed" }, { id: "t2", content: "Check", status: "pending" }] }))).not.toBe(planFingerprint(base));
    expect(planFingerprint(parsePlan(serializePlan(base)))).toBe(planFingerprint(base));
  });

  it("picks the build control from readiness, the run, and leftover todos", () => {
    const fp = planFingerprint(doc());
    const run = { status: "done" as const, fingerprint: fp };
    expect(planAction({ ready: false, running: false, run, currentFingerprint: fp, todos: doc().todos })).toBe("draft");
    expect(planAction({ ready: true, running: true, run: { status: "running", fingerprint: fp }, currentFingerprint: fp, todos: doc().todos })).toBe("building");
    expect(planAction({ ready: true, running: false, run: null, currentFingerprint: fp, todos: doc().todos })).toBe("build");
    expect(planAction({ ready: true, running: false, run, currentFingerprint: fp, todos: doc().todos })).toBe("continue");
    expect(planAction({ ready: true, running: false, run, currentFingerprint: fp, todos: [{ status: "completed" }, { status: "cancelled" }] })).toBe("done");
    expect(planAction({ ready: true, running: false, run, currentFingerprint: planFingerprint(doc({ body: "Edited" })), todos: [{ status: "completed" }] })).toBe("rebuild");
    expect(planAction({ ready: true, running: false, run: { status: "done", fingerprint: "" }, currentFingerprint: "anything", todos: [{ status: "completed" }] })).toBe("done");
  });

  it("tells a continuation where to resume and a rebuild to start over", () => {
    const base = doc();
    const previous = { path: "p.plan.md", status: "error", fingerprint: planFingerprint(base) };
    const cont = planBuildIntent({ name: "Ship", path: "p.plan.md", doc: base, previous });
    expect(cont.kind).toBe("continue");
    expect(cont.fresh).toBe(false);
    expect(cont.text).toContain("unfinished todo t2");
    expect(cont.text).toContain("ended as error");
    expect(cont.text).toContain("t1");

    const edited = doc({ body: "Rewritten" });
    const again = planBuildIntent({ name: "Ship", path: "p.plan.md", doc: edited, previous });
    expect(again.kind).toBe("rebuild");
    expect(again.fresh).toBe(true);
    expect(again.text).toContain("changed since the last build");

    const first = planBuildIntent({ name: "Ship", path: "p.plan.md", doc: base, previous: null });
    expect(first).toMatchObject({ kind: "build", fresh: false });
    expect(first.text).toBe("Build plan: Ship (p.plan.md)");
  });
});
