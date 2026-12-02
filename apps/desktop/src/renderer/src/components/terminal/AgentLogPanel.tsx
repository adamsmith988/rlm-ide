import { useMemo, useState } from "react";
import { useApp } from "../../store";
import { ICopy, ISearch, ITrash } from "../../ui/icons";
import { filterAgentLogBlocks, parseAgentLog } from "./agentLogBlocks";

export function AgentLogPanel() {
  const agentLog = useApp((s) => s.agentLog);
  const [query, setQuery] = useState("");
  const [findOpen, setFindOpen] = useState(false);

  const blocks = useMemo(() => filterAgentLogBlocks(parseAgentLog(agentLog), query), [agentLog, query]);

  const clear = () => {
    useApp.getState().set({ agentLog: "" });
    useApp.getState().toast("Agent log cleared");
  };

  const copy = () => {
    const text = query.trim() ? blocks.map((b) => b.text).join("\n\n") : agentLog;
    void navigator.clipboard.writeText(text || "");
    useApp.getState().toast("Copied");
  };

  return (
    <div className="absolute inset-0 flex flex-col" data-testid="agent-output">
      <div className="flex h-[var(--ctl-28)] shrink-0 items-center gap-1 border-b border-line px-2">
        {findOpen ? (
          <input
            className="term-find__input flex-1"
            placeholder="Filter agent log"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setFindOpen(false)}
            autoFocus
          />
        ) : (
          <span className="text-[11px] text-faint">Agent code output</span>
        )}
        <button type="button" className="iconbtn ml-auto" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Filter" onClick={() => setFindOpen((v) => !v)}>
          <ISearch size={12} />
        </button>
        <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Clear log" onClick={clear}>
          <ITrash size={12} />
        </button>
        <button type="button" className="iconbtn" style={{ width: "var(--ctl-24)", height: "var(--ctl-24)" }} title="Copy" onClick={copy}>
          <ICopy size={12} />
        </button>
      </div>
      <div className="selectable min-h-0 flex-1 overflow-auto px-3 py-2 font-code text-[11.5px] leading-[1.45] text-dim">
        {!agentLog && <div className="text-faint">The agent&apos;s code output shows up here while it runs.</div>}
        {agentLog && blocks.length === 0 && <div className="text-faint">No blocks match “{query}”.</div>}
        {blocks.map((b) => (
          <pre key={b.id} className={`agent-log-block agent-log-block--${b.kind} mb-3 whitespace-pre-wrap`}>
            {b.text}
          </pre>
        ))}
      </div>
    </div>
  );
}
