import { describe, expect, it } from "vitest";
import { PLAN_DIR, isPlanPath, parsePlan, serializePlan, slugifyPlan, uniqueSlug, type PlanDoc } from "@rlm/contracts";
import { isReadOnlySurface, modeRefusal, parseMode, resolveToolPolicy } from "../src";
import type { ToolDescriptor } from "../src";

const d = (id: string, group: string, sideEffects = false): ToolDescriptor => ({ id, group, description: id, parameters: { type: "object", properties: {} }, returns: "str", sideEffects, timeoutSec: 5 });

const ALL: ToolDescriptor[] = [
  d("fs.read_file", "fs"),
  d("fs.list_dir", "fs"),
  d("fs.write_file", "fs", true),
  d("fs.edit_file", "fs", true),
  d("shell.run", "shell", true),
  d("search.grep", "search"),
  d("git.status", "git"),
  d("git.commit", "git", true),
  d("mcp.call", "mcp", true),
  d("task.add", "task"),
  d("plan.write", "plan"),
  d("plan.ask", "plan"),
  d("plan.ready", "plan"),
  d("debug.note", "debug"),
  d("debug.wait_repro", "debug"),
];

describe("resolveToolPolicy", () => {
  it("Ask has only read tools and cannot spawn", () => {
    const p = resolveToolPolicy("ask", ALL);
    expect([...p.toolIds].sort()).toEqual(["fs.list_dir", "fs.read_file", "git.status", "search.grep"]);
    expect(p.spawn).toBe(false);
    expect(p.subagentToolIds.size).toBe(0);
    expect(isReadOnlySurface(p.toolIds)).toBe(true);
  });

  it("Plan is the Ask set plus the plan tools", () => {
    const p = resolveToolPolicy("plan", ALL);
    const ask = resolveToolPolicy("ask", ALL);
    for (const id of ask.toolIds) expect(p.toolIds.has(id)).toBe(true);
    for (const id of ["plan.write", "plan.ask", "plan.ready"]) expect(p.toolIds.has(id)).toBe(true);
    expect(p.toolIds.has("fs.write_file")).toBe(false);
    expect(p.toolIds.has("shell.run")).toBe(false);
    expect(p.toolIds.has("debug.note")).toBe(false);
    expect(p.spawn).toBe(false);
    expect(isReadOnlySurface(p.toolIds)).toBe(true);
  });

  it("Debug has the full set plus the debug tools, without plan tools or spawn", () => {
    const p = resolveToolPolicy("debug", ALL);
    for (const id of ["fs.write_file", "shell.run", "debug.note", "debug.wait_repro", "task.add"]) expect(p.toolIds.has(id)).toBe(true);
    expect(p.toolIds.has("plan.write")).toBe(false);
    expect(p.spawn).toBe(false);
    expect(isReadOnlySurface(p.toolIds)).toBe(false);
  });

  it("Multitask: the coordinator reads and delegates; sub-agents get the full tools without sharing", () => {
    const p = resolveToolPolicy("multitask", ALL);
    expect(p.spawn).toBe(true);
    expect(p.toolIds.has("fs.read_file")).toBe(true);
    expect(p.toolIds.has("task.add")).toBe(true);
    expect(p.toolIds.has("fs.write_file")).toBe(false);
    expect(p.toolIds.has("shell.run")).toBe(false);
    expect(isReadOnlySurface(p.toolIds)).toBe(true);
    expect(p.subagentToolIds.has("fs.write_file")).toBe(true);
    expect(p.subagentToolIds.has("shell.run")).toBe(true);
    expect(p.subagentToolIds.has("task.add")).toBe(false);
    expect(p.subagentToolIds.has("plan.write")).toBe(false);
  });

  it("Agent keeps the full set minus the mode-only groups and may spawn", () => {
    const p = resolveToolPolicy("agent", ALL);
    expect(p.spawn).toBe(true);
    expect(p.toolIds.has("fs.write_file")).toBe(true);
    expect(p.toolIds.has("plan.write")).toBe(false);
    expect(p.toolIds.has("debug.note")).toBe(false);
  });

  it("the chat's group filter narrows the full set only", () => {
    expect(resolveToolPolicy("agent", ALL, ["fs"]).toolIds.has("shell.run")).toBe(false);
    expect(resolveToolPolicy("ask", ALL, ["fs"]).toolIds.has("search.grep")).toBe(true);
  });

  it("unknown modes fall back to agent", () => {
    expect(parseMode("nonsense")).toBe("agent");
    expect(parseMode("plan")).toBe("plan");
  });
});

describe("modeRefusal", () => {
  it("explains each restricted mode", () => {
    expect(modeRefusal("ask", "fs.write_file")).toMatch(/read-only/);
    expect(modeRefusal("plan", "shell.run")).toMatch(/Plan mode/);
    expect(modeRefusal("multitask", "fs.write_file")).toMatch(/spawn_agents/);
    expect(modeRefusal("agent", "x.y")).toBe("tool 'x.y' is not available in this session");
  });
});

describe("plan file", () => {
  const doc: PlanDoc = {
    name: 'Fix "login": flow',
    overview: "Line one\nline two",
    todos: [
      { id: "a", content: "Read the code", status: "completed" },
      { id: "b", content: "Write: the fix", status: "in_progress" },
    ],
    decisions: [{ question: "Which DB?", answer: "Postgres; with: colons" }],
    body: "# Plan\n\n- step\n",
  };

  it("round-trips through markdown", () => {
    const back = parsePlan(serializePlan(doc));
    expect(back.name).toBe(doc.name);
    expect(back.overview).toBe(doc.overview);
    expect(back.todos).toEqual(doc.todos);
    expect(back.decisions).toEqual(doc.decisions);
    expect(back.body.trim()).toBe(doc.body.trim());
  });

  it("treats a file without a header as body", () => {
    const p = parsePlan("# Just notes\n\ntext");
    expect(p.todos).toEqual([]);
    expect(p.body).toContain("Just notes");
  });

  it("makes safe unique slugs and recognises plan paths", () => {
    expect(slugifyPlan("Fix the Login Flow!")).toBe("fix-the-login-flow");
    expect(slugifyPlan("  ")).toBeTruthy();
    expect(uniqueSlug("a", (c) => c === "a")).not.toBe("a");
    expect(isPlanPath(`${PLAN_DIR}/x.plan.md`)).toBe(true);
    expect(isPlanPath("README.md")).toBe(false);
  });
});
