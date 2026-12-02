import { useApp } from "../store";
import { formatCountBadge, formatCountLabel } from "../ui/formatCount";
import { IGit } from "../ui/icons";

function Dot({ tone }: { tone: "ok" | "warn" | "err" | "dim" }) {
  const c = tone === "ok" ? "var(--ok)" : tone === "warn" ? "var(--warn)" : tone === "err" ? "var(--err)" : "var(--text-faint)";
  return <span className="inline-block h-[7px] w-[7px] rounded-full" style={{ background: c }} />;
}

export function StatusBar() {
  const { status, git, workspace, settings, set, tabs, activeTab } = useApp();
  const tab = tabs.find((t) => t.id === activeTab);
  const agentModel = settings?.models.find((m) => m.id === settings.roles.agent);
  const inf = status.inference;
  const isLocal = settings?.providers.find((p) => p.id === agentModel?.providerId)?.kind === "local_onnx";
  const infTone = !inf ? "dim" : /^(failed|crashed)/.test(inf.status) ? "err" : inf.status.startsWith("ready") && inf.device !== "cpu" ? "ok" : "warn";
  const speed = inf && /tok\/s/.test(inf.status) ? inf.status.replace(/^ready · /, "") : null;
  return (
    <footer className="flex shrink-0 items-center gap-3 overflow-hidden border-t border-line bg-bg px-3 text-[11.5px] text-dim" style={{ height: "var(--statusbar-h)" }}>
      {workspace && git.branch && (
        <button
          type="button"
          className="flex shrink-0 items-center gap-1.5 hover:text-ink"
          title={git.dirty > 0 ? formatCountLabel(git.dirty, "change") : git.branch}
          onClick={() => set({ activity: "git", sidebar: true })}
        >
          <IGit size={12} /> {git.branch}
          {git.dirty > 0 && <span className="git-count-chip">{formatCountBadge(git.dirty)}</span>}
        </button>
      )}
      {tab && tab.kind === "file" && <span className="mono min-w-0 truncate text-faint">{tab.path}</span>}
      <div className="min-w-2 flex-1" />
      <button
        className="flex min-w-0 max-w-[40%] items-center gap-1.5 truncate hover:text-ink"
        onClick={() => set({ activity: "settings" })}
        title={isLocal && inf?.detail ? `Agent model: ${inf.detail}` : "Agent model"}
        data-testid="status-agent-model"
      >
        <Dot tone={isLocal ? infTone : "ok"} />
        <span className="truncate">{agentModel?.label ?? "no model"}</span>
        {isLocal && inf && <span className="truncate text-faint">· {inf.device === "none" ? inf.status : speed ? speed : inf.device}</span>}
        {status.contextLength ? <span className="shrink-0 text-faint">· {Math.round(status.contextLength / 1024)}k ctx</span> : null}
      </button>
      <span className="flex shrink-0 items-center gap-1.5" title="Python kernel">
        <Dot tone={status.kernel === "busy" ? "warn" : status.kernel === "down" ? "err" : "ok"} /> kernel {status.kernel}
      </span>
      <button className="flex shrink-0 items-center gap-1.5 hover:text-ink" title="Memory" onClick={() => set({ activity: "memory" })}>
        <Dot tone={status.memory === "online" ? "ok" : status.memory === "offline" ? "err" : "dim"} /> memory {status.memory}
      </button>
    </footer>
  );
}
