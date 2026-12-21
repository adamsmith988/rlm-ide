/** The plan file: `<workspace>/.RLMcode/plans/<slug>.plan.md`, a markdown document with a small YAML header.
 * The markdown text on disk is the single source of truth; the agent, the editor and the Build step all read it. */

export type PlanTodoStatus = "pending" | "in_progress" | "completed" | "cancelled";
export const PLAN_TODO_STATUSES: readonly PlanTodoStatus[] = ["pending", "in_progress", "completed", "cancelled"];

export interface PlanTodo {
  id: string;
  content: string;
  status: PlanTodoStatus;
  /** Files or folders this step may change (workspace-relative). Parallel Build claims stay inside them; empty means unrestricted. */
  files?: string[];
}

/** A question the agent asked and what the user answered; kept in the header so the file explains itself. */
export interface PlanDecision {
  question: string;
  answer: string;
}

export interface PlanDoc {
  name: string;
  overview: string;
  todos: PlanTodo[];
  decisions: PlanDecision[];
  /** Markdown below the header. */
  body: string;
}

/** Folder inside a project that holds what RLM keeps for that project (plans, debug logs, chat exports). */
export const RLMCODE_DIR = ".RLMcode";
export const PLAN_DIR = `${RLMCODE_DIR}/plans`;
export const PLAN_EXT = ".plan.md";

export function isPlanPath(p: string): boolean {
  return p.toLowerCase().endsWith(PLAN_EXT);
}

/** File-name part of a plan title: letters, digits and dashes of any script; never empty. */
export function slugifyPlan(title: string): string {
  const s = title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return s || "plan";
}

/** `slug`, `slug-2`, `slug-3`, ... : the first one `taken` does not contain. */
export function uniqueSlug(slug: string, taken: (candidate: string) => boolean): string {
  if (!taken(slug)) return slug;
  for (let n = 2; n < 10000; n++) if (!taken(`${slug}-${n}`)) return `${slug}-${n}`;
  return `${slug}-${Date.now()}`;
}

const q = (v: string): string => JSON.stringify(v);

export function normalizeStatus(v: unknown): PlanTodoStatus {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (s === "done" || s === "complete" || s === "completed") return "completed";
  if (s === "doing" || s === "in_progress" || s === "inprogress" || s === "active") return "in_progress";
  if (s === "cancelled" || s === "canceled" || s === "skipped") return "cancelled";
  return "pending";
}

/** Cleans a todo's files list (JSON array text or array). */
export function normalizeFiles(v: unknown): string[] {
  let raw: unknown = v;
  if (typeof raw === "string") {
    const s = raw.trim();
    if (s.startsWith("[")) {
      try {
        raw = JSON.parse(s);
      } catch {
        raw = [];
      }
    } else raw = s ? [s] : [];
  }
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const f of raw) {
    const p = String(f ?? "").trim().replace(/\\/g, "/").replace(/^(\.\/)+/, "");
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

/** Makes todo ids unique and non-empty. */
export function normalizeTodos(todos: Array<{ id?: unknown; content?: unknown; status?: unknown; files?: unknown }>): PlanTodo[] {
  const seen = new Set<string>();
  const out: PlanTodo[] = [];
  for (const t of todos) {
    const content = String(t.content ?? "").replace(/\s+/g, " ").trim();
    if (!content) continue;
    let id = String(t.id ?? "").trim().replace(/[^\w.-]+/g, "-") || `todo-${out.length + 1}`;
    for (let n = 2; seen.has(id); n++) id = `${id}-${n}`;
    seen.add(id);
    const files = normalizeFiles(t.files);
    out.push({ id, content, status: normalizeStatus(t.status), ...(files.length ? { files } : {}) });
  }
  return out;
}

export function serializePlan(doc: PlanDoc): string {
  const lines = ["---", `name: ${q(doc.name)}`, `overview: ${q(doc.overview)}`];
  if (doc.todos.length) {
    lines.push("todos:");
    for (const t of doc.todos) lines.push(`  - id: ${q(t.id)}`, `    content: ${q(t.content)}`, `    status: ${t.status}`, ...(t.files?.length ? [`    files: ${JSON.stringify(t.files)}`] : []));
  } else lines.push("todos: []");
  if (doc.decisions.length) {
    lines.push("decisions:");
    for (const d of doc.decisions) lines.push(`  - question: ${q(d.question)}`, `    answer: ${q(d.answer)}`);
  } else lines.push("decisions: []");
  lines.push("---", "");
  return `${lines.join("\n")}\n${doc.body.replace(/^\s*\n/, "").replace(/\s+$/, "")}\n`;
}

function scalar(raw: string): string {
  const v = raw.trim();
  if (v.startsWith('"')) {
    try {
      return String(JSON.parse(v));
    } catch {
      return v.replace(/^"|"$/g, "");
    }
  }
  if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

/** Reads the header subset written by `serializePlan`, plus the plain forms a person types by hand (unquoted text,
 * single quotes). A file without a header is all body. */
export function parsePlan(text: string): PlanDoc {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const doc: PlanDoc = { name: "", overview: "", todos: [], decisions: [], body: src };
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(src);
  if (!m) return doc;
  doc.body = src.slice(m[0].length).replace(/^\n+/, "").replace(/\s+$/, "");
  let section: "todos" | "decisions" | null = null;
  let cur: Record<string, string> | null = null;
  const flush = () => {
    if (!cur) return;
    if (section === "todos") doc.todos.push({ id: cur.id ?? "", content: cur.content ?? "", status: normalizeStatus(cur.status), files: normalizeFiles(cur.files) });
    if (section === "decisions") doc.decisions.push({ question: cur.question ?? "", answer: cur.answer ?? "" });
    cur = null;
  };
  for (const line of m[1]!.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const top = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/.exec(line);
    if (top) {
      flush();
      const key = top[1]!;
      const val = top[2]!;
      section = null;
      if (key === "name") doc.name = scalar(val);
      else if (key === "overview") doc.overview = scalar(val);
      else if (key === "todos") section = val.trim() === "[]" ? null : "todos";
      else if (key === "decisions") section = val.trim() === "[]" ? null : "decisions";
      continue;
    }
    if (!section) continue;
    const item = /^\s+-\s+([A-Za-z_][\w-]*):[ \t]*(.*)$/.exec(line);
    if (item) {
      flush();
      cur = { [item[1]!]: scalar(item[2]!) };
      continue;
    }
    const field = /^\s+([A-Za-z_][\w-]*):[ \t]*(.*)$/.exec(line);
    if (field && cur) cur[field[1]!] = scalar(field[2]!);
  }
  flush();
  doc.todos = normalizeTodos(doc.todos);
  doc.decisions = doc.decisions.filter((d) => d.question || d.answer);
  return doc;
}

/** Stable identity of a plan's text. Todo status is left out: the host writes that while a build runs. */
export function planFingerprint(doc: PlanDoc): string {
  return JSON.stringify({
    name: doc.name,
    overview: doc.overview,
    decisions: doc.decisions.map((d) => ({ question: d.question, answer: d.answer })),
    body: doc.body,
    todos: doc.todos.map((t) => ({ id: t.id, content: t.content, files: t.files ?? [] })),
  });
}

/** True when both strings name the same plan file, including a workspace-relative path beside an absolute one. */
export function samePlanFile(a: string, b: string): boolean {
  const tail = (p: string) => p.replace(/\\/g, "/").replace(/^\.?\//, "");
  const x = tail(a);
  const y = tail(b);
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

export type PlanAction = "draft" | "build" | "building" | "continue" | "rebuild" | "done";

/** Which build control the plan editor and the chat card show. */
export function planAction(input: {
  ready: boolean;
  running: boolean;
  /** Latest run for this file. An empty fingerprint is an older run and does not count as an edit. */
  run: { status: "running" | "done" | "error" | "cancelled"; fingerprint: string } | null;
  currentFingerprint: string;
  todos: Array<{ status: PlanTodoStatus }>;
}): PlanAction {
  if (!input.ready) return "draft";
  if (input.running) return "building";
  if (!input.run) return "build";
  const edited = input.run.fingerprint !== "" && input.run.fingerprint !== input.currentFingerprint;
  if (edited) return "rebuild";
  const open = input.todos.some((t) => t.status === "pending" || t.status === "in_progress");
  return open ? "continue" : "done";
}

export type PlanBuildKind = "build" | "continue" | "rebuild";

/** The user sentence for a Build click, and whether finished steps should be discarded. */
export function planBuildIntent(input: {
  name: string;
  path: string;
  doc: PlanDoc;
  previous: { path: string; status: string; fingerprint: string } | null;
}): { kind: PlanBuildKind; fresh: boolean; text: string } {
  const fp = planFingerprint(input.doc);
  const prev = input.previous && samePlanFile(input.previous.path, input.path) ? input.previous : null;
  const edited = !!prev && prev.fingerprint !== "" && prev.fingerprint !== fp;
  const open = input.doc.todos.find((t) => t.status === "pending" || t.status === "in_progress");
  if (edited) {
    return {
      kind: "rebuild",
      fresh: true,
      text: `Rebuild plan: ${input.name} (${input.path}). The plan changed since the last build. The attached file is the new source of truth. Implement it again from the start; earlier completed steps no longer count.`,
    };
  }
  if (prev && open) {
    const settled = input.doc.todos.filter((t) => t.status === "completed" || t.status === "cancelled").map((t) => t.id);
    return {
      kind: "continue",
      fresh: false,
      text: `Continue plan: ${input.name} (${input.path}). The previous run ended as ${prev.status}. Settled todos (${settled.join(", ") || "none"}) stay settled. Resume from the first unfinished todo ${open.id}: ${open.content}.`,
    };
  }
  return { kind: "build", fresh: false, text: `Build plan: ${input.name} (${input.path})` };
}

export function planTitle(doc: PlanDoc, fallbackPath: string): string {
  if (doc.name.trim()) return doc.name.trim();
  const h = /^#\s+(.+)$/m.exec(doc.body);
  if (h) return h[1]!.trim();
  return (fallbackPath.split("/").pop() ?? fallbackPath).replace(/\.plan\.md$/i, "");
}
