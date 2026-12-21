import { useEffect, useMemo, useState } from "react";
import type { Block, UiMessage } from "../../chat/model";
import { useApp } from "../../store";
import { ICopy, ISearch, ITrash } from "../../ui/icons";
import { MODES } from "../agent/Composer";
import { filterAgentLogBlocks, parseAgentLog } from "./agentLogBlocks";
import { buildRunForest, filterRunTurns, findRunNode, type RunFilter, type RunNode, type RunNodeStatus } from "./runTree";

const EMPTY_MESSAGES: UiMessage[] = [];

type Mode = "timeline" | "detail" | "code";

function statusDot(s: RunNodeStatus): string {
  if (s === "running") return "var(--warn)";
  if (s === "ok") return "var(--ok)";
  if (s === "failed") return "var(--err)";
  return "var(--text-faint)";
}

function jumpToChat(node: RunNode) {
  useApp.getState().set({ agent: true });
  const detail: Record<string, string> = { turnId: node.turnId };
  if (node.kind === "subagent" && node.block?.kind === "subagent") detail.agentId = node.block.agentId;
  if (node.kind === "cell" && node.block?.kind === "cell") detail.cellId = node.block.cellId;
  if (node.kind === "tool" && node.block?.kind === "tool") detail.callId = node.block.call.callId;
  window.dispatchEvent(new CustomEvent("rlm-jump-block", { detail }));
}

function modeInfoOf(node: RunNode) {
  if (!node.mode) return null;
  return MODES.find((m) => m.id === node.mode) ?? MODES[0]!;
}

function NodeRow({
  node,
  depth,
  selected,
  onSelect,
}: {
  node: RunNode;
  depth: number;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const m = node.kind === "user" ? modeInfoOf(node) : null;
  const color = node.planBuild ? "#d9a441" : m?.color;
  return (
    <>
      <button
        type="button"
        className={`run-tree__row${selected === node.id ? " run-tree__row--on" : ""}`}
        style={{ paddingLeft: 8 + depth * 12, borderLeft: color ? `2px solid ${color}` : undefined }}
        data-mode={node.mode}
        onClick={() => onSelect(node.id)}
      >
        <span className="run-tree__dot" style={{ background: node.kind === "user" && color ? color : statusDot(node.status) }} />
        {node.kind === "user" && m ? (
          <span className="run-tree__kind font-semibold" style={{ color }} data-testid="run-node-mode">
            {node.planBuild ? "build" : m.label.toLowerCase()}
          </span>
        ) : (
          <span className="run-tree__kind">{node.kind === "user" ? "user" : node.kind === "root" ? "agent" : node.kind === "subagent" ? "sub" : node.kind}</span>
        )}
        <span className="run-tree__label truncate" dir="auto">{node.label}</span>
      </button>
      {node.children.map((c) => (
        <NodeRow key={c.id} node={c} depth={depth + 1} selected={selected} onSelect={onSelect} />
      ))}
    </>
  );
}

function DetailView({ node }: { node: RunNode | null }) {
  if (!node) return <div className="px-3 py-2 text-[12px] text-faint">Select a node in the timeline.</div>;
  const b = node.block;
  const m = modeInfoOf(node);
  const color = node.planBuild ? "#d9a441" : m?.color;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto px-3 py-2 text-[12px]">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="smallcaps">{node.kind}</span>
        {m && (
          <span
            className="rounded-full border px-2 py-[1px] text-[10px] font-semibold uppercase tracking-[0.06em]"
            style={{ borderColor: color, color }}
            data-testid="run-detail-mode"
          >
            {node.planBuild ? "Build" : m.label}
          </span>
        )}
        <span className="run-tree__dot" style={{ background: statusDot(node.status) }} />
        <span className="text-dim">{node.status}</span>
        <button type="button" className="btn btn-sm ml-auto" onClick={() => jumpToChat(node)}>
          Jump to chat
        </button>
      </div>
      {node.kind === "user" && (
        <pre
          className="selectable whitespace-pre-wrap rounded border border-line bg-surface-2 px-3 py-2 text-dim"
          style={color ? { borderLeft: `3px solid ${color}` } : undefined}
          dir="auto"
        >
          {node.userText}
        </pre>
      )}
      {node.kind === "root" && <div className="text-dim">Root agent for this turn. Expand children for code, tools, and sub-agents.</div>}
      {b?.kind === "subagent" && (
        <>
          <div className="mb-1 font-semibold">Task</div>
          <pre className="selectable mb-2 whitespace-pre-wrap">{b.task}</pre>
          {b.log && (
            <>
              <div className="mb-1 font-semibold">Log</div>
              <pre className="selectable mb-2 max-h-40 overflow-auto whitespace-pre-wrap text-dim">{b.log}</pre>
            </>
          )}
          {b.result && (
            <>
              <div className="mb-1 font-semibold">Result</div>
              <pre className="selectable whitespace-pre-wrap">{b.result}</pre>
            </>
          )}
        </>
      )}
      {b?.kind === "cell" && <CellDetail b={b} />}
      {b?.kind === "tool" && <ToolDetail b={b} />}
      {node.kind === "subagent" && node.children.length > 0 && (
        <div className="mt-3 text-[11px] text-faint">{node.children.length} nested action(s) — select a child for detail</div>
      )}
    </div>
  );
}

function CellDetail({ b }: { b: Extract<Block, { kind: "cell" }> }) {
  return (
    <>
      <div className="mb-1 font-semibold">Code</div>
      <pre className="selectable mono mb-2 max-h-48 overflow-auto whitespace-pre-wrap rounded border border-line bg-surface-2 p-2 text-[11px]">{b.code}</pre>
      {b.output && (
        <>
          <div className="mb-1 font-semibold">Output</div>
          <pre className="selectable mono max-h-48 overflow-auto whitespace-pre-wrap text-dim">{b.output}</pre>
        </>
      )}
      {b.error && <div className="mt-1 text-err">{b.error}</div>}
      {b.durationMs != null && <div className="mt-1 text-[11px] text-faint">{b.durationMs}ms</div>}
    </>
  );
}

function ToolDetail({ b }: { b: Extract<Block, { kind: "tool" }> }) {
  const args = JSON.stringify(b.call.args ?? {}, null, 2);
  const result = b.result != null ? (typeof b.result === "string" ? b.result : JSON.stringify(b.result, null, 2)) : "";
  return (
    <>
      <div className="mb-1 font-semibold">{b.call.toolId}</div>
      <div className="mb-1 text-[11px] text-faint">Request</div>
      <pre className="selectable mono mb-2 max-h-40 overflow-auto whitespace-pre-wrap rounded border border-line bg-surface-2 p-2 text-[11px]">{args}</pre>
      {result && (
        <>
          <div className="mb-1 text-[11px] text-faint">Result</div>
          <pre className="selectable mono max-h-48 overflow-auto whitespace-pre-wrap text-dim">{result.slice(0, 8000)}</pre>
        </>
      )}
      {b.durationMs != null && <div className="mt-1 text-[11px] text-faint">{b.durationMs}ms</div>}
    </>
  );
}

function CodeLogView() {
  const agentLog = useApp((s) => s.agentLog);
  const [query, setQuery] = useState("");
  const [findOpen, setFindOpen] = useState(false);
  const blocks = useMemo(() => filterAgentLogBlocks(parseAgentLog(agentLog), query), [agentLog, query]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-[var(--ctl-28)] shrink-0 items-center gap-1 border-b border-line px-2">
        {findOpen ? (
          <input className="term-find__input flex-1" placeholder="Filter code log" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
        ) : (
          <span className="text-[11px] text-faint">REPL / code output</span>
        )}
        <button type="button" className="iconbtn ml-auto" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Filter" onClick={() => setFindOpen((v) => !v)}>
          <ISearch size={12} />
        </button>
        <button
          type="button"
          className="iconbtn"
          style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
          title="Clear"
          onClick={() => {
            useApp.getState().set({ agentLog: "" });
            useApp.getState().toast("Agent log cleared");
          }}
        >
          <ITrash size={12} />
        </button>
        <button
          type="button"
          className="iconbtn"
          style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }}
          title="Copy"
          onClick={() => {
            void navigator.clipboard.writeText(query.trim() ? blocks.map((b) => b.text).join("\n\n") : agentLog);
            useApp.getState().toast("Copied");
          }}
        >
          <ICopy size={12} />
        </button>
      </div>
      <div className="selectable min-h-0 flex-1 overflow-auto px-3 py-2 font-code text-[11.5px] leading-[1.45] text-dim">
        {!agentLog && <div className="text-faint">The agent&apos;s code output shows up here while it runs.</div>}
        {blocks.map((b) => (
          <pre key={b.id} className={`agent-log-block agent-log-block--${b.kind} mb-3 whitespace-pre-wrap`}>
            {b.text}
          </pre>
        ))}
      </div>
    </div>
  );
}

export function RunInspector() {
  const chatId = useApp((s) => s.chatId);
  const messages = useApp((s) => (chatId ? (s.messages[chatId] ?? EMPTY_MESSAGES) : EMPTY_MESSAGES));
  const [mode, setMode] = useState<Mode>("timeline");
  const [filter, setFilter] = useState<RunFilter>("all");
  const [selected, setSelected] = useState<string | null>(null);

  const forest = useMemo(() => buildRunForest(messages), [messages]);
  const filtered = useMemo(() => filterRunTurns(forest, filter), [forest, filter]);
  const selectedNode = useMemo(() => findRunNode(filtered.length ? filtered : forest, selected), [filtered, forest, selected]);

  useEffect(() => {
    if (selected && !findRunNode(forest, selected)) setSelected(null);
  }, [forest, selected]);

  useEffect(() => {
    if (!selected && filtered[0]) setSelected(filtered[0].root.id);
  }, [filtered, selected]);

  return (
    <div className="absolute inset-0 flex flex-col" data-testid="agent-output">
      <div className="panel-toolbar flex h-[var(--ctl-24)] shrink-0 items-center gap-0.5 border-b border-line px-2">
        {(["timeline", "detail", "code"] as const).map((m) => (
          <button key={m} type="button" className={`panel-seg${mode === m ? " panel-seg--on" : ""}`} onClick={() => setMode(m)}>
            {m === "timeline" ? "Timeline" : m === "detail" ? "Detail" : "Code"}
          </button>
        ))}
        {mode !== "code" && (
          <div className="ml-2 flex items-center gap-0.5 border-l border-line pl-2">
            {(["all", "subagents", "tools", "code"] as const).map((f) => (
              <button key={f} type="button" className={`panel-seg${filter === f ? " panel-seg--on" : ""}`} onClick={() => setFilter(f)}>
                {f === "all" ? "All" : f === "subagents" ? "Subs" : f === "tools" ? "Tools" : "Code"}
              </button>
            ))}
          </div>
        )}
        {!chatId && <span className="ml-auto text-[11px] text-faint">No chat selected</span>}
      </div>
      {mode === "code" ? (
        <CodeLogView />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="run-tree flex w-[220px] shrink-0 flex-col overflow-auto border-r border-line">
            {filtered.length === 0 && <div className="px-2 py-3 text-[11px] text-faint">No runs yet. Agent turns appear here with sub-agents and tools.</div>}
            {filtered.map((t) => (
              <div key={t.turnId} className="run-tree__turn border-b border-line">
                <NodeRow node={t.user} depth={0} selected={selected} onSelect={setSelected} />
                <NodeRow node={t.root} depth={0} selected={selected} onSelect={setSelected} />
              </div>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            {(mode === "detail" || mode === "timeline") && <DetailView node={selectedNode} />}
          </div>
        </div>
      )}
    </div>
  );
}
