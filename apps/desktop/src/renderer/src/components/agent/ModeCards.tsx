import { useState } from "react";
import { planAction, samePlanFile, type PlanAnswer } from "@rlm/contracts";
import { call, errText } from "../../api";
import type { Block } from "../../chat/model";
import { useApp } from "../../store";
import { IBug, ICheck, IPlan } from "../../ui/icons";
import { PLAN_ACTION_LABEL, PLAN_ACTION_TITLE, PlanTodoMark } from "../PlanTodoMark";
import "../../styles/plan-editor.css";

type QuestionBlock = Extract<Block, { kind: "question" }>;
type PlanBlock = Extract<Block, { kind: "plan" }>;
type DebugBlock = Extract<Block, { kind: "debug_wait" }>;

/** `plan.ask`: the agent's questions with options and free text; the turn waits until they are answered. */
export function QuestionCard({ b }: { b: QuestionBlock }) {
  const toast = useApp((s) => s.toast);
  const chatId = useApp((s) => s.chatId);
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [free, setFree] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const closed = !!b.resolved;

  const toggle = (qid: string, oid: string, multiple: boolean) => {
    if (closed) return;
    setPicked((p) => {
      const cur = p[qid] ?? [];
      if (!multiple) return { ...p, [qid]: cur[0] === oid ? [] : [oid] };
      return { ...p, [qid]: cur.includes(oid) ? cur.filter((x) => x !== oid) : [...cur, oid] };
    });
  };
  const answered = (qid: string) => (picked[qid]?.length ?? 0) > 0 || !!free[qid]?.trim();
  const ready = b.questions.every((q) => answered(q.id));

  const submit = async () => {
    if (closed || busy || !ready) return;
    setBusy(true);
    const answers: PlanAnswer[] = b.questions.map((q) => ({ questionId: q.id, optionIds: picked[q.id] ?? [], text: free[q.id]?.trim() || undefined }));
    try {
      await call("chat:answer", { chatId, questionId: b.questionId, answers });
    } catch (e) {
      toast(errText(e), "error");
      setBusy(false);
    }
  };

  const shown = (qid: string): PlanAnswer | undefined => b.answers?.find((a) => a.questionId === qid);

  return (
    <div className="rounded-md border border-stroke-strong p-3" style={{ borderColor: closed ? "var(--border)" : "var(--text)" }} data-testid="plan-question">
      <div className="flex items-center gap-2">
        <IPlan size={13} style={{ color: "#d9a441" }} />
        <span className="smallcaps" style={{ color: "var(--text)" }}>
          Questions from the plan
        </span>
      </div>
      <div className="mt-3 flex flex-col gap-4">
        {b.questions.map((q, qi) => {
          const done = shown(q.id);
          return (
            <div key={q.id} data-testid="plan-question-item">
              <div className="text-[13px] font-medium">
                {qi + 1}. {q.text}
              </div>
              {q.options.length > 0 && (
                <div className="mt-2 flex flex-col gap-1.5">
                  {q.options.map((o) => {
                    const on = closed ? !!done?.optionIds.includes(o.id) : !!picked[q.id]?.includes(o.id);
                    return (
                      <button
                        key={o.id}
                        type="button"
                        disabled={closed}
                        data-testid="plan-option"
                        aria-pressed={on}
                        className="flex items-center gap-2 rounded-sm border px-3 py-[6px] text-left text-[12.5px]"
                        style={{ borderColor: on ? "var(--text)" : "var(--border)", background: on ? "var(--surface-2)" : undefined, opacity: closed && !on ? 0.5 : 1 }}
                        onClick={() => toggle(q.id, o.id, !!q.multiple)}
                      >
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center border" style={{ borderRadius: q.multiple ? 3 : 999, borderColor: on ? "var(--text)" : "var(--border-strong, var(--border))" }}>
                          {on && <ICheck size={10} />}
                        </span>
                        <span className="min-w-0 flex-1">{o.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {q.allowFreeText &&
                (closed ? (
                  done?.text && <div className="selectable mt-2 whitespace-pre-wrap rounded-sm bg-surface-2 px-3 py-2 text-[12.5px]">{done.text}</div>
                ) : (
                  <textarea
                    data-testid="plan-free-text"
                    rows={1}
                    className="input mt-2 min-h-[34px] w-full resize-y text-[12.5px]"
                    placeholder={q.options.length ? "Or write your own answer…" : "Your answer…"}
                    value={free[q.id] ?? ""}
                    onChange={(e) => setFree((f) => ({ ...f, [q.id]: e.target.value }))}
                  />
                ))}
            </div>
          );
        })}
      </div>
      {closed ? (
        <div className="mt-3 text-[12px]" style={{ color: b.skipped ? "var(--text-dim)" : "var(--ok)" }}>
          {b.skipped ? "Skipped" : "Answered"}
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-2">
          <button className="btn btn-primary btn-sm" data-testid="plan-answer-send" disabled={busy || !ready} onClick={() => void submit()}>
            Send answers
          </button>
          {!ready && <span className="text-[11.5px] text-faint">Answer every question to continue.</span>}
        </div>
      )}
    </div>
  );
}

/** The plan file the agent wrote: open it in the editor or build it. */
export function PlanCard({ b }: { b: PlanBlock }) {
  const openFile = useApp((s) => s.openFile);
  const buildPlan = useApp((s) => s.buildPlan);
  const [busy, setBusy] = useState(false);
  const info = useApp((s) => (s.chatId ? s.plans[s.chatId] : null));
  const live = info && samePlanFile(info.path, b.path) ? info : null;
  const todos = live?.todos ?? [];
  const action = planAction({
    ready: live ? live.ready : b.ready,
    running: live?.run?.status === "running",
    run: live?.run ? { status: live.run.status, fingerprint: live.run.fingerprint } : null,
    currentFingerprint: live?.fingerprint ?? "",
    todos,
  });
  const running = action === "building";
  const done = todos.filter((t) => t.status === "completed").length;
  const overview = live?.overview?.trim();
  const stateLabel = running ? "Building" : b.ready ? "Ready" : "Draft";
  return (
    <div
      className="min-w-0 max-w-full overflow-hidden rounded-md border border-stroke-strong bg-surface p-3.5"
      style={{ borderColor: running ? "#d9a441" : "var(--border-strong, var(--border))" }}
      data-testid="plan-card"
    >
      <div className="flex items-center gap-2">
        <IPlan size={13} style={{ color: "#d9a441" }} />
        <span className="text-[11px] font-medium text-faint">{running ? "Building Plan" : b.ready ? "Created Plan" : "Draft Plan"}</span>
        <span
          className="ml-auto rounded-full border px-2 py-[1px] text-[10.5px]"
          style={{
            borderColor: running ? "#d9a441" : "var(--border)",
            color: running ? "#d9a441" : "var(--text-dim)",
          }}
          data-testid="plan-state"
        >
          {stateLabel}
        </span>
      </div>
      <div className="mt-1 truncate text-[13.5px] font-semibold" dir="auto">
        {live?.name || b.name}
      </div>
      {overview && (
        <div className="mt-1.5 line-clamp-3 text-[12px] leading-[1.55] text-dim" dir="auto" data-testid="plan-overview">
          {overview}
        </div>
      )}
      <div className="mono mt-1.5 truncate text-[10.5px] text-faint" title={b.path}>
        {b.path}
      </div>
      {todos.length > 0 && (
        <div className="mt-2.5 border-t border-line pt-2" data-testid="plan-todos">
          <div className="flex items-center justify-between text-[11px] text-dim" data-testid="plan-progress">
            <span>
              {done} of {todos.length} done{live?.run && live.run.status !== "running" ? ` · run ${live.run.status}` : ""}
            </span>
          </div>
          <ul className="mt-1.5 flex min-w-0 flex-col gap-[3px]">
            {todos.map((t) => (
              <li key={t.id} className="flex min-w-0 items-start gap-2 text-[12px]" data-testid="plan-todo" data-todo-id={t.id} data-status={t.status}>
                <PlanTodoMark status={t.status} />
                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]" dir="auto" style={{ textDecoration: t.status === "cancelled" ? "line-through" : undefined }} title={t.content}>
                  {t.content}
                </span>
                {t.status === "in_progress" && t.agentId && <span className="mono shrink-0 text-[10.5px] text-faint">{t.agentId === "main" ? "main" : t.agentId.slice(0, 12)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 flex items-center justify-end gap-2">
        <button type="button" className="btn btn-sm" data-testid="plan-open" onClick={() => void openFile(b.path)}>
          View Plan
        </button>
        <button
          type="button"
          className="btn btn-sm font-semibold"
          data-testid="plan-build"
          disabled={busy || action === "draft" || action === "building" || action === "done"}
          data-action={action}
          style={
            (action === "build" || action === "continue" || action === "rebuild") && !busy
              ? { background: "#d9a441", borderColor: "#d9a441", color: "#141415" }
              : undefined
          }
          title={PLAN_ACTION_TITLE[action]}
          onClick={() => {
            setBusy(true);
            void buildPlan(b.path).finally(() => setBusy(false));
          }}
        >
          {PLAN_ACTION_LABEL[action]}
        </button>
      </div>
    </div>
  );
}

/** `debug.wait_repro`: the agent waits while you reproduce the problem. */
export function DebugWaitCard({ b }: { b: DebugBlock }) {
  const toast = useApp((s) => s.toast);
  const chatId = useApp((s) => s.chatId);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const closed = !!b.resolved;
  const go = async (outcome: "reproduced" | "fixed" | "skipped") => {
    if (closed || busy) return;
    setBusy(true);
    try {
      await call("chat:debugContinue", { chatId, waitId: b.waitId, outcome, note: note.trim() || undefined });
    } catch (e) {
      toast(errText(e), "error");
      setBusy(false);
    }
  };
  const label = { reproduced: "Reproduced", fixed: "Confirmed fixed", skipped: "Skipped" } as const;
  return (
    <div className="rounded-md border border-stroke-strong p-3" style={{ borderColor: closed ? "var(--border)" : "var(--text)" }} data-testid="debug-wait">
      <div className="flex items-center gap-2">
        <IBug size={13} style={{ color: "#d46a6a" }} />
        <span className="smallcaps" style={{ color: "var(--text)" }}>
          Debug: waiting for you
        </span>
      </div>
      <div className="selectable mt-2 whitespace-pre-wrap text-[12.5px]">{b.message}</div>
      {closed ? (
        <div className="mt-2 text-[12px]" style={{ color: b.outcome === "skipped" ? "var(--text-dim)" : "var(--ok)" }}>
          {label[b.outcome ?? "skipped"]}
          {b.note ? ` · ${b.note}` : ""}
        </div>
      ) : (
        <>
          <input className="input mt-2 h-[32px] w-full text-[12.5px]" placeholder="Add a note (optional): what you saw" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" data-testid="debug-reproduced" disabled={busy} onClick={() => void go("reproduced")}>
              I reproduced it
            </button>
            <button className="btn btn-sm" data-testid="debug-fixed" disabled={busy} onClick={() => void go("fixed")}>
              Fixed, continue
            </button>
            <button className="btn btn-sm ml-auto" disabled={busy} onClick={() => void go("skipped")}>
              Skip
            </button>
          </div>
        </>
      )}
    </div>
  );
}
