import { useEffect, useMemo, useRef, useState } from "react";
import { agentPickerModels } from "@rlm/contracts";
import { call, errText } from "../../api";
import { selectAgentModel } from "../../models";
import type { UiMessage } from "../../chat/model";
import { baseName, useApp } from "../../store";
import { ICopy, IDown, IDownload, IFolder, IPlus, IUp } from "../../ui/icons";
import { PersonHeadphones } from "../../ui/LineArt";
import { Markdown } from "../../ui/Markdown";
import { BlockView, presentBlocks, SubAgent } from "./Blocks";
import { Composer, MODES } from "./Composer";
import { ContextMeter } from "./ContextMeter";
import { PlanCard } from "./ModeCards";
import { PinnedCard } from "./PinnedCard";
import { TaskCard } from "./TaskCard";

const EMPTY: UiMessage[] = [];

const STARTERS = [
  "Explain this codebase",
  "Find and fix a bug",
  "Write tests for the open file",
  "Build a small app from scratch",
];

export function AgentPanel() {
  const { chatId, chats, newChat, workspace, context, status, settings } = useApp();
  const messages = useApp((s) => (s.chatId ? (s.messages[s.chatId] ?? EMPTY) : EMPTY));
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const running = messages.some((m) => m.role === "assistant" && m.status === "running");
  const chat = chats.find((c) => c.id === chatId);
  const doneCount = messages.filter((m) => m.status !== "running").length;

  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Lazy-load transcript after paint so workspace chrome is not blocked (and avoid renderer OOM on huge chats).
  useEffect(() => {
    if (!chatId) return;
    if (useApp.getState().messages[chatId]) return;
    const t = window.setTimeout(() => {
      if (useApp.getState().messages[chatId]) return;
      void useApp.getState().selectChat(chatId);
    }, 400);
    return () => clearTimeout(t);
  }, [chatId]);

  // If the final event of a turn was missed (reload, crashed host), stop showing it as running.
  useEffect(() => {
    if (!running || !chatId) return;
    const t = setInterval(() => {
      void call<string | null>("chat:activeTurn", { chatId }).then((active) => {
        if (!active) void useApp.getState().selectChat(chatId);
      });
    }, 4000);
    return () => clearInterval(t);
  }, [running, chatId]);

  useEffect(() => {
    const onJump = (e: Event) => {
      const d = (e as CustomEvent<{ agentId?: string; cellId?: string; callId?: string; turnId?: string }>).detail ?? {};
      if (d.agentId) setSubId(d.agentId);
      requestAnimationFrame(() => {
        const sel = d.agentId
          ? `[data-agent-id="${CSS.escape(d.agentId)}"]`
          : d.cellId
            ? `[data-cell-id="${CSS.escape(d.cellId)}"]`
            : d.callId
              ? `[data-call-id="${CSS.escape(d.callId)}"]`
              : d.turnId
                ? `[data-turn-id="${CSS.escape(d.turnId)}"]`
                : null;
        if (!sel) return;
        document.querySelector(sel)?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    };
    window.addEventListener("rlm-jump-block", onJump);
    return () => window.removeEventListener("rlm-jump-block", onJump);
  }, []);

  const chatModels = settings ? agentPickerModels(settings) : [];
  const subs = messages.flatMap((m) => m.blocks.filter((b) => b.kind === "subagent"));
  const planCardPaths = useMemo(
    () => new Set(messages.flatMap((m) => m.blocks.filter((b): b is Extract<UiMessage["blocks"][number], { kind: "plan" }> => b.kind === "plan").map((b) => b.path))),
    [messages],
  );
  const [subId, setSubId] = useState<string | null>(null);
  const openSub = subs.find((s) => s.agentId === subId) ?? null;
  const saveChat = async (kind: "md" | "json") => {
    if (!chatId) return;
    try {
      const r = await call<{ title: string; markdown: string; backup: string }>("chat:export", { chatId });
      const blob = new Blob([kind === "md" ? r.markdown : r.backup], { type: "text/plain" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${r.title.replace(/[^\w.-]+/g, "_") || "chat"}.${kind === "md" ? "md" : "json"}`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      useApp.getState().toast(String(e), "error");
    }
  };
  const copyChat = async () => {
    if (!chatId) return;
    const ok = await useApp.getState().askConfirm({
      title: "Copy this chat into the project?",
      body: "The full conversation, including any keys pasted into the chat, will be written inside the repository.",
      confirm: "Copy into project",
    });
    if (!ok) return;
    try {
      const r = await call<{ path: string }>("rlmcode:copyChat", { chatId });
      useApp.getState().toast(`Saved to ${r.path}`);
      useApp.setState({ treeVersion: useApp.getState().treeVersion + 1 });
    } catch (e) {
      useApp.getState().toast(errText(e), "error");
    }
  };
  return (
    <section className="agent-panel flex h-full flex-col border-l border-line bg-bg" data-testid="agent-panel">
      <div className="flex h-10 shrink-0 items-center gap-2 px-3">
        <span className="heading min-w-0 flex-1 truncate text-[16px]">{chat?.title ?? "Agent"}</span>
        <select
          className="max-w-[150px] cursor-pointer truncate rounded-full border border-line bg-surface px-2 py-[2px] text-[11px] text-dim outline-none hover:border-line-strong"
          value={settings?.roles.agent ?? ""}
          title="Agent model"
          onChange={(e) => void selectAgentModel(e.target.value)}
        >
          {chatModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <button className="iconbtn" title="Export this chat as Markdown" disabled={!chatId} onClick={() => void saveChat("md")}>
          <IDownload size={14} />
        </button>
        <button className="iconbtn" title="Backup this chat as JSON" disabled={!chatId} onClick={() => void saveChat("json")}>
          <ICopy size={14} />
        </button>
        <button className="iconbtn" title="Copy this chat into .RLMcode/chats" disabled={!chatId || !workspace} data-testid="chat-copy-rlmcode" onClick={() => void copyChat()}>
          <IFolder size={14} />
        </button>
        <button className="iconbtn" title="New chat (Ctrl+Shift+N)" onClick={() => void newChat()}>
          <IPlus size={15} />
        </button>
      </div>
      {subs.length > 0 && (
        <div className="flex shrink-0 items-center gap-1 overflow-x-auto px-3 pb-1" data-testid="subchats">
          <span className="smallcaps shrink-0">Sub-agents</span>
          {subs.map((s) => (
            <button
              key={s.agentId}
              className="shrink-0 rounded-full border px-2 py-[1px] text-[11px]"
              style={{ borderColor: subId === s.agentId ? "var(--text)" : "var(--border)", color: s.done ? "var(--text-dim)" : "var(--text)" }}
              onClick={() => setSubId(subId === s.agentId ? null : s.agentId)}
            >
              {s.done ? (s.ok ? "done" : "failed") : "running"} · {s.task.slice(0, 28)}
            </button>
          ))}
        </div>
      )}
      {chatId && <PinnedCard chatId={chatId} version={doneCount} />}
      {chatId && <TaskCard chatId={chatId} />}
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-4"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {messages.length === 0 ? (
          <Empty disabled={!workspace} />
        ) : (
          messages.map((m) =>
            m.role === "user" ? (
              <UserMsg key={m.id} m={m} hasPlanCard={!!(m.planBuild && planCardPaths.has(m.planBuild.path))} />
            ) : (
              <AssistantMsg key={m.id} m={m} onOpenSub={setSubId} />
            ),
          )
        )}
      </div>
      <div className="shrink-0 px-3 pb-3">
        <div className="mb-2.5">
          <ContextMeter usage={chatId ? context[chatId] : undefined} contextLength={status.contextLength} />
        </div>
        {openSub && <SubComposer agent={openSub} disabled={!workspace || running} />}
        <Composer running={running} disabledReason={workspace ? null : "Open a folder to start"} />
      </div>
    </section>
  );
}

function Empty({ disabled }: { disabled: boolean }) {
  const send = useApp((s) => s.sendMessage);
  return (
    <div className="flex h-full flex-col items-center justify-center py-8 text-center fade-in">
      <PersonHeadphones width={150} />
      <div className="heading mt-4 text-[26px]">What are we building?</div>
      <div className="mt-1 max-w-[280px] text-[12.5px] text-dim">The agent works in a live Python REPL with your workspace tools, and asks before it changes anything.</div>
      {!disabled && (
        <div className="mt-6 grid w-full max-w-[340px] grid-cols-2 gap-2">
          {STARTERS.map((s) => (
            <button key={s} className="tile" style={{ minHeight: 64, fontSize: 10 }} onClick={() => void send(s, [])}>
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const ATTACHED_RE = /\n\n(\*\*(?:Browser screenshot|Referenced element|Attached image|Attached file)\*\*[\s\S]*)$/;

function UserMsg({ m, hasPlanCard }: { m: UiMessage; hasPlanCard: boolean }) {
  const toast = useApp((s) => s.toast);
  if (m.planBuild) {
    if (hasPlanCard) return null;
    return (
      <div className="mt-4 fade-in" data-testid="plan-build-card">
        <PlanCard b={{ kind: "plan", path: m.planBuild.path, name: m.planBuild.name ?? baseName(m.planBuild.path), ready: true }} />
      </div>
    );
  }
  if (m.origin === "wakeup") {
    const note = /Your note for this wake-up: (.*)/.exec(m.text)?.[1] ?? "";
    return (
      <div className="mt-4 flex items-center gap-2 text-[11.5px] text-dim fade-in" data-testid="wakeup-msg" title={m.text}>
        <span className="h-px flex-1 bg-line" />
        <span className="font-medium text-ink">Scheduled wake-up</span>
        {note && <span className="max-w-[60%] truncate text-faint">{note}</span>}
        <span className="h-px flex-1 bg-line" />
      </div>
    );
  }
  const split = ATTACHED_RE.exec(m.text);
  const body = split ? m.text.slice(0, split.index) : m.text;
  const skill = /^\*\*Skill: ([\w.-]+)\.\*\*[^\n]*\n\n/.exec(body);
  const afterSkill = skill ? body.slice(skill[0].length) : body;
  // Older chats carry the mode as a text preface; new messages carry it as a field.
  const legacy = /^\*\*Mode: (Plan|Debug|Multitask|Ask)\.\*\*[^\n]*\n\n/.exec(afterSkill);
  const typed = legacy ? afterSkill.slice(legacy[0].length) : afterSkill;
  const modeId = m.mode ?? (legacy ? (legacy[1]!.toLowerCase() as UiMessage["mode"]) : "agent");
  const modeInfo = MODES.find((x) => x.id === modeId) ?? MODES[0]!;
  const ModeIcon = modeInfo.Icon;
  return (
    <div className="mt-4 flex flex-col items-end gap-1 fade-in" data-mode={modeInfo.id}>
      <div className="flex items-center gap-1.5 px-1 text-[10.5px] font-semibold uppercase tracking-[0.07em]" style={{ color: modeInfo.color }} data-testid="user-mode-badge">
        <ModeIcon size={11} />
        <span>{modeInfo.label}</span>
        {skill && <span className="text-faint">· {skill[1]}</span>}
      </div>
      <div className="group relative max-w-[88%]">
        <div
          className="selectable whitespace-pre-wrap rounded-[18px] rounded-br-[6px] bg-ink px-4 py-2.5 text-[13px] text-bg"
          style={{ border: `1.5px solid ${modeInfo.color}`, boxShadow: `0 0 0 1px color-mix(in srgb, ${modeInfo.color} 28%, transparent)` }}
          dir="auto"
        >
          {typed}
        </div>
        <button
          className="iconbtn absolute -left-7 top-1 h-6 w-6 opacity-0 group-hover:opacity-100"
          title="Copy message"
          onClick={() => {
            void navigator.clipboard.writeText(m.text);
            toast("Copied");
          }}
        >
          <ICopy size={12} />
        </button>
      </div>
      {split && (
        <div className="max-w-[88%] rounded-md border border-stroke-strong border-ink bg-surface px-3 py-2 text-[12px]" data-testid="user-attachments">
          <Markdown text={split[1]!} previews={false} />
        </div>
      )}
    </div>
  );
}

const PHASE_LABEL = { waiting: "Waiting for the model", thinking: "Thinking", writing: "Writing", writing_code: "Writing code" } as const;

/** What the agent is doing right now, updated every second so a long step never looks frozen. */
function LiveActivity({ m }: { m: UiMessage }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const last = m.blocks[m.blocks.length - 1];
  const runningCell = last?.kind === "cell" && last.ok === undefined;
  const runningTool = [...m.blocks].reverse().find((b) => b.kind === "tool" && b.ok === undefined) as Extract<UiMessage["blocks"][number], { kind: "tool" }> | undefined;
  const waitingApproval = m.blocks.some((b) => b.kind === "approval" && !b.resolved);
  const waitingQuestion = m.blocks.some((b) => b.kind === "question" && !b.resolved);
  const waitingRepro = m.blocks.some((b) => b.kind === "debug_wait" && !b.resolved);
  const p = m.progress;
  const secs = (from?: number) => (from ? `${Math.max(0, Math.round((now - from) / 1000))}s` : "");
  let label: string;
  let detail = "";
  if (waitingApproval) label = "Waiting for your approval";
  else if (waitingQuestion) label = "Waiting for your answers";
  else if (waitingRepro) label = "Waiting for you to reproduce the problem";
  else if (runningTool) {
    label = `Running ${runningTool.call.toolId}`;
  } else if (runningCell) label = "Running code";
  else if (p) {
    label = PHASE_LABEL[p.phase];
    detail = p.phase === "waiting" ? "" : `${p.outputTokens.toLocaleString()} tokens · ${p.tokPerSec} tok/s`;
  } else label = "Starting";
  const quiet = p && !runningCell && !runningTool && !waitingApproval && !waitingQuestion && !waitingRepro && now - p.ts > 20000;
  return (
    <div className="flex flex-col gap-1.5" data-testid="live-activity">
      {m.draft && (
        <div className="overflow-hidden rounded-md border border-stroke-strong border-ink">
          <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-[11px]">
            <span className="pulse-dot" />
            <span className="font-medium">Writing code cell</span>
            <span className="text-faint">
              {m.draft.lines} lines · {(m.draft.chars / 1024).toFixed(1)} KB
            </span>
          </div>
          <pre className="draft-tail m-0 max-h-[180px] overflow-hidden px-3 py-2 font-code text-[11px] leading-[1.45] text-dim">{m.draft.tail}</pre>
        </div>
      )}
      <div className="flex items-center gap-2 text-[11.5px] text-dim">
        <span className="pulse-dot" />
        <span className="font-medium text-ink">{label}</span>
        {detail && <span className="text-faint">{detail}</span>}
        {p && p.step > 1 && <span className="text-faint">· step {p.step}</span>}
        <span className="ml-auto tabular-nums text-faint">{secs(m.startedAt)}</span>
      </div>
      {quiet && <div className="text-[11px] text-faint">No output from the model for {secs(p.ts)}. It is still working; large models can pause before long outputs.</div>}
    </div>
  );
}

function AssistantMsg({ m, onOpenSub }: { m: UiMessage; onOpenSub: (id: string) => void }) {
  const toast = useApp((s) => s.toast);
  const [fb, setFb] = useState(m.feedback ?? null);
  const running = m.status === "running";
  const finalText = m.text || m.blocks.filter((b) => b.kind === "text").map((b) => (b as { text: string }).text).join("\n");
  const feedback = async (v: "up" | "down") => {
    const next = fb === v ? null : v;
    setFb(next);
    await call("chat:feedback", { messageId: m.id, value: next ?? "none" }).catch((e) => {
      void import("../../api").then(({ reportFailure }) => reportFailure("chat feedback", e, { toast: false }));
    });
  };
  const hasText = m.blocks.some((b) => b.kind === "text");
  const { main, byAgent } = useMemo(() => presentBlocks(m.blocks), [m.blocks]);
  return (
    <div className="mt-4 flex flex-col gap-2 fade-in" data-turn-id={m.turnId}>
      {main.map((b, i) =>
        b.kind === "subagent" ? (
          <SubAgent key={b.agentId} b={b} work={byAgent.get(b.agentId)} onChat={() => onOpenSub(b.agentId)} />
        ) : (
          <BlockView key={i} block={b} running={running} last={i === main.length - 1} />
        ),
      )}
      {running && <LiveActivity m={m} />}
      {!running && !hasText && m.text && <Markdown text={m.text} />}
      {m.status === "cancelled" && <div className="text-[11.5px] text-faint">Stopped.</div>}
      {!running && (
        <div className="flex items-center gap-1 text-faint">
          <button className="iconbtn h-6 w-6" title="Good answer" style={{ color: fb === "up" ? "var(--text)" : undefined }} onClick={() => void feedback("up")}>
            <IUp size={13} />
          </button>
          <button className="iconbtn h-6 w-6" title="Bad answer" style={{ color: fb === "down" ? "var(--text)" : undefined }} onClick={() => void feedback("down")}>
            <IDown size={13} />
          </button>
          <button
            className="iconbtn h-6 w-6"
            title="Copy answer"
            onClick={() => {
              void navigator.clipboard.writeText(finalText);
              toast("Copied");
            }}
          >
            <ICopy size={13} />
          </button>
          <span className="ml-1 text-[10.5px]">
            {m.startedAt && m.endedAt ? `${((m.endedAt - m.startedAt) / 1000).toFixed(1)}s` : ""}
            {m.usage ? ` · ${m.usage.inputTokens + m.usage.outputTokens} tokens` : ""}
          </span>
        </div>
      )}
    </div>
  );
}

function SubComposer({ agent, disabled }: { agent: Extract<UiMessage["blocks"][number], { kind: "subagent" }>; disabled: boolean }) {
  const send = useApp((s) => s.sendMessage);
  const [text, setText] = useState("");
  const submit = () => {
    const t = text.trim();
    if (!t || disabled) return;
    setText("");
    void send(
      `Continue with the sub-agent and finish its task. Do not start a different job.\n\nSub-agent task:\n${agent.task}\n\n${agent.result ? `What it has done so far:\n${agent.result}\n\n` : ""}The user says:\n${t}`,
      [],
      "agent",
    );
  };
  return (
    <div className="mb-2 rounded-md border border-stroke border-line bg-surface p-2" data-testid="subchat">
      <div className="mb-1 flex items-center gap-2 px-1 text-[11px] text-dim">
        <span className="font-semibold text-ink">Sub-chat</span>
        <span className="min-w-0 flex-1 truncate">{agent.task}</span>
        <span>{agent.done ? (agent.ok ? "finished" : "failed") : "running"}</span>
      </div>
      <div className="flex gap-2">
        <input
          id={`subchat-${agent.agentId}`}
          autoFocus
          className="input h-[32px] flex-1 text-[12.5px]"
          placeholder={disabled ? "Wait for the current turn to finish" : "Message this sub-agent"}
          disabled={disabled}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
        />
        <button className="btn btn-sm btn-primary" disabled={disabled || !text.trim()} onClick={submit}>
          Send
        </button>
      </div>
    </div>
  );
}
