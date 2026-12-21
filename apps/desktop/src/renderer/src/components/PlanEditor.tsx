import { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { TableKit } from "@tiptap/extension-table";
import { Markdown } from "@tiptap/markdown";
import { PLAN_DIR, parsePlan, planAction, planFingerprint, planTitle, samePlanFile, serializePlan, type PlanDoc, type PlanTodoStatus } from "@rlm/contracts";
import { call, errText } from "../api";
import { useApp, type Tab } from "../store";
import { PLAN_ACTION_LABEL, PLAN_ACTION_TITLE, PlanTodoMark } from "./PlanTodoMark";
import "../styles/plan-editor.css";

const NEXT: Record<PlanTodoStatus, PlanTodoStatus> = { pending: "in_progress", in_progress: "completed", completed: "pending", cancelled: "pending" };
const LABEL: Record<PlanTodoStatus, string> = { pending: "Pending", in_progress: "In progress", completed: "Done", cancelled: "Cancelled" };

/** Editor for `*.plan.md`: the header (title, overview, todos) and a visual markdown body. The markdown text is the
 * source of truth: every change is written back into the tab as markdown, and Save writes that text to disk. */
export function PlanEditor({ tab }: { tab: Tab }) {
  const setTabContent = useApp((s) => s.setTabContent);
  const saveTab = useApp((s) => s.saveTab);
  const buildPlan = useApp((s) => s.buildPlan);
  const toast = useApp((s) => s.toast);
  const dirty = tab.content !== tab.saved;
  /** While a Build runs on this file the host owns the todo states: they are shown, not edited. */
  const linked = useApp((s) => {
    const p = s.chatId ? s.plans[s.chatId] : null;
    return p && samePlanFile(p.path, tab.path) ? p : null;
  });
  const doc = useMemo(() => parsePlan(tab.content), [tab.content]);
  const action = planAction({
    ready: !!linked?.ready,
    running: linked?.run?.status === "running",
    run: linked?.run ? { status: linked.run.status, fingerprint: linked.run.fingerprint } : null,
    currentFingerprint: planFingerprint(doc),
    todos: doc.todos,
  });
  const building = action === "building";
  const docRef = useRef<PlanDoc>(doc);
  docRef.current = doc;
  const tabId = useRef(tab.id);
  tabId.current = tab.id;
  /** The body markdown this editor last produced; a tab change that equals it came from here. */
  const emitted = useRef<string | null>(null);
  const [source, setSource] = useState(false);
  const [busy, setBusy] = useState(false);
  const inRlmcode = tab.path.replace(/\\/g, "/").startsWith(`${PLAN_DIR}/`);

  const write = (next: PlanDoc) => setTabContent(tabId.current, serializePlan(next));

  const editor = useEditor({
    extensions: [StarterKit, TaskList, TaskItem.configure({ nested: true }), TableKit, Markdown],
    content: doc.body,
    contentType: "markdown",
    immediatelyRender: true,
    onUpdate: ({ editor: ed }) => {
      const md = ed.getMarkdown();
      emitted.current = md.trim();
      write({ ...docRef.current, body: md });
    },
  });

  // The file changed from outside (the agent revised the plan, a reload): show the new body.
  useEffect(() => {
    if (!editor) return;
    const body = doc.body.trim();
    if (emitted.current === body) return;
    if (editor.getMarkdown().trim() === body) {
      emitted.current = body;
      return;
    }
    editor.commands.setContent(doc.body, { contentType: "markdown", emitUpdate: false });
    emitted.current = body;
  }, [doc.body, editor]);

  const title = planTitle(doc, tab.path);
  const done = doc.todos.filter((t) => t.status === "completed").length;

  const save = () => void saveTab(tabId.current);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
    }
  };

  const cycle = (id: string) => !building && write({ ...doc, todos: doc.todos.map((t) => (t.id === id ? { ...t, status: NEXT[t.status] } : t)) });

  const build = async () => {
    setBusy(true);
    try {
      // The store saves unsaved edits of this file first, so Build always reads what the editor shows.
      await buildPlan(tab.path);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      const r = await call<{ path: string; copied: boolean }>("rlmcode:copyPlan", { path: tab.path });
      toast(r.copied ? `Copied to ${r.path}` : `Already in ${PLAN_DIR}`);
      useApp.setState({ treeVersion: useApp.getState().treeVersion + 1 });
    } catch (e) {
      toast(errText(e), "error");
    }
  };

  return (
    <div className="plan-editor flex h-full min-w-0 flex-col overflow-hidden bg-bg" data-testid="plan-editor" onKeyDownCapture={onKeyDown}>
      <div className="flex min-w-0 shrink-0 items-center gap-2 overflow-x-auto border-b border-line px-3 py-2">
        <span className="smallcaps">Plan</span>
        <span className="min-w-0 flex-1 truncate text-[12px] text-faint">{tab.path}</span>
        {dirty && <span className="text-[11px] text-dim">Unsaved</span>}
        <button className="btn btn-sm" onClick={() => setSource((s) => !s)} data-testid="plan-source-toggle">
          {source ? "Visual" : "Markdown"}
        </button>
        {!inRlmcode && (
          <button className="btn btn-sm" onClick={() => void copy()} data-testid="plan-copy">
            Copy to .RLMcode
          </button>
        )}
        <button className="btn btn-sm" disabled={!dirty} onClick={save} data-testid="plan-save">
          Save
        </button>
        <button
          className="btn btn-primary btn-sm"
          disabled={busy || action === "draft" || action === "building" || action === "done"}
          onClick={() => void build()}
          data-testid="plan-editor-build"
          data-action={action}
          title={PLAN_ACTION_TITLE[action]}
        >
          {PLAN_ACTION_LABEL[action]}
        </button>
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="mx-auto w-full min-w-0 max-w-[820px] px-4 py-6">
          {source ? (
            <textarea className="plan-source" spellCheck={false} value={tab.content} onChange={(e) => setTabContent(tab.id, e.target.value)} data-testid="plan-source" />
          ) : (
            <>
          <input
            className="heading w-full bg-transparent font-semibold outline-none placeholder:text-faint"
            style={{ fontSize: 26, lineHeight: 1.25 }}
            value={doc.name}
            placeholder={title}
            data-testid="plan-title"
            onChange={(e) => write({ ...doc, name: e.target.value })}
          />
          <textarea
            className="mt-2 w-full resize-none bg-transparent text-[13.5px] text-dim outline-none placeholder:text-faint"
            rows={Math.max(1, Math.min(6, Math.ceil(doc.overview.length / 90)))}
            value={doc.overview}
            placeholder="Overview"
            data-testid="plan-overview"
            onChange={(e) => write({ ...doc, overview: e.target.value })}
          />
          {doc.todos.length > 0 && (
            <div className="mt-4 min-w-0 overflow-hidden rounded-md border border-line bg-surface" data-testid="plan-todos">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-line px-3 py-[6px] text-[11.5px] text-dim">
                <span className="font-semibold text-ink">Todos</span>
                <span className="min-w-0 break-words">
                  {done} of {doc.todos.length} done
                </span>
              </div>
              {doc.todos.map((t) => (
                <button key={t.id} type="button" className="flex w-full min-w-0 items-start gap-2.5 px-3 py-[7px] text-left text-[13px] hover:bg-surface-2" onClick={() => cycle(t.id)} title={building ? `${LABEL[t.status]} (set by the running Build)` : `${LABEL[t.status]} (click to change)`} data-testid="plan-todo" data-status={t.status}>
                  <PlanTodoMark status={t.status} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words [overflow-wrap:anywhere]" style={{ textDecoration: t.status === "completed" || t.status === "cancelled" ? "line-through" : undefined, color: t.status === "completed" || t.status === "cancelled" ? "var(--text-dim)" : undefined }}>
                      {t.content}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] text-faint">{LABEL[t.status]}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {doc.decisions.length > 0 && (
            <details className="mt-3 rounded-md border border-line bg-surface px-3 py-2 text-[12.5px]" data-testid="plan-decisions">
              <summary className="cursor-pointer text-dim">Decisions ({doc.decisions.length})</summary>
              <div className="mt-2 flex flex-col gap-2">
                {doc.decisions.map((d, i) => (
                  <div key={i}>
                    <div className="font-medium">{d.question}</div>
                    <div className="text-dim">{d.answer}</div>
                  </div>
                ))}
              </div>
            </details>
          )}
          <div className="mt-6">
            <EditorContent editor={editor} data-testid="plan-body" />
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
