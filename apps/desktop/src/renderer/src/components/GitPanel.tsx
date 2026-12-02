import { useEffect, useState } from "react";
import type { GitBranchInfo, GitFileStatus } from "@rlm/contracts";
import { call, errText, reportFailure } from "../api";
import { useApp } from "../store";
import { formatCountBadge, formatCountLabel } from "../ui/formatCount";
import { IBug, IPlus, IPull, IPush, IRefresh, ITeam } from "../ui/icons";
import { PanelHeader } from "./Explorer";
import { useTeam } from "./team/teamStore";

const LABEL: Record<string, string> = { M: "modified", A: "added", D: "deleted", R: "renamed", "?": "untracked", U: "conflict" };

function statusLetter(code: string): string {
  const c = code.trim()[0] ?? "?";
  return c === "?" ? "U" : c;
}

export function GitPanel() {
  const { git, treeVersion, openDiff, toast, refreshGit, set } = useApp();
  const teamTick = useTeam((s) => s.tick);
  const [files, setFiles] = useState<GitFileStatus[]>([]);
  const [branches, setBranches] = useState<GitBranchInfo[]>([]);
  const [linked, setLinked] = useState<{ connId: string; group: string; project: string } | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [newBranch, setNewBranch] = useState<string | null>(null);

  const load = () => {
    void call<GitFileStatus[]>("git:status", {})
      .then((rows) => setFiles(Array.isArray(rows) ? rows : []))
      .catch((e) => {
        reportFailure("git status", e);
        setFiles([]);
      });
    void call<GitBranchInfo[]>("git:branches", {})
      .then((rows) => setBranches(Array.isArray(rows) ? rows : []))
      .catch((e) => {
        reportFailure("git branches", e, { toast: false });
        setBranches([]);
      });
    void call<typeof linked>("team:workspaceProject", {})
      .then(setLinked)
      .catch(() => setLinked(null));
  };
  useEffect(load, [treeVersion, git.dirty, git.branch, teamTick]);

  const run = async (label: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(label);
    try {
      await fn();
      if (ok) toast(ok);
      await refreshGit();
      load();
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setBusy(null);
    }
  };

  const show = async (f: GitFileStatus) => {
    const before = f.code.includes("?") || f.code.includes("A") ? "" : await call<string>("git:show", { path: f.path });
    const after = f.code.includes("D") ? "" : (await call<{ content: string }>("fs:readFile", { path: f.path }).catch(() => ({ content: "" }))).content;
    openDiff(f.path, before, after);
  };

  if (!git.branch)
    return (
      <div className="flex h-full flex-col">
        <PanelHeader title="Source control" />
        <div className="panel-empty panel-empty--pad px-3">
          <div className="panel-empty__body">
            <div className="panel-empty__title">Not a git repository</div>
            <div className="panel-empty__hint">Open a repo folder, or share this project on a team hub.</div>
            <button type="button" className="panel-empty__link" onClick={() => set({ activity: "team" })}>
              Open Team hub
            </button>
          </div>
        </div>
      </div>
    );

  const current = branches.find((b) => b.current);
  const changeBadge = formatCountBadge(files.length);

  return (
    <div className="flex h-full flex-col" data-testid="git-panel">
      <PanelHeader title="Source control">
        <button className="iconbtn" title="Report a bug to the team" onClick={() => useTeam.getState().reportBug({})}>
          <IBug size={14} />
        </button>
        <button className="iconbtn" title="Refresh" onClick={load}>
          <IRefresh size={14} />
        </button>
      </PanelHeader>

      <div className="px-2 pb-2">
        {newBranch === null ? (
          <div className="search-panel__row">
            <select
              className="input input--dense flex-1 cursor-pointer text-[12px]"
              value={current?.name ?? git.branch}
              data-testid="git-branch"
              onChange={(e) => void run("checkout", () => call("git:checkout", { branch: e.target.value, create: false }), `Switched to ${e.target.value}`)}
            >
              {branches.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                  {b.ahead ? ` ↑${b.ahead}` : ""}
                  {b.behind ? ` ↓${b.behind}` : ""}
                </option>
              ))}
              {!branches.length && <option>{git.branch}</option>}
            </select>
            <button className="iconbtn shrink-0" style={{ width: "var(--ctl-28)", height: "var(--ctl-28)" }} title="New branch" onClick={() => setNewBranch("")} data-testid="git-new-branch">
              <IPlus size={14} />
            </button>
          </div>
        ) : (
          <div className="search-panel__row">
            <input
              className="input input--dense flex-1 text-[12px]"
              autoFocus
              placeholder="feature/my-change"
              value={newBranch}
              data-testid="git-new-branch-name"
              onChange={(e) => setNewBranch(e.target.value.replace(/\s+/g, "-"))}
              onKeyDown={(e) => {
                if (e.key === "Escape") setNewBranch(null);
                if (e.key === "Enter" && newBranch.trim())
                  void run("checkout", () => call("git:checkout", { branch: newBranch.trim(), create: true }), `Created ${newBranch.trim()}`).then(() => setNewBranch(null));
              }}
            />
            <button type="button" className="search-opt search-opt--action" onClick={() => setNewBranch(null)}>
              Cancel
            </button>
          </div>
        )}

        <div className="mt-1.5 flex items-center gap-1">
          <button
            type="button"
            className="search-opt search-opt--action flex-1"
            disabled={!!busy}
            onClick={() => void run("pull", () => call("team:git", { op: "pull" }), "Pulled")}
            data-testid="git-pull"
            title={current?.behind ? `${current.behind} behind` : "Pull"}
          >
            <IPull size={12} />
            <span className="ml-1">{busy === "pull" ? "…" : "Pull"}</span>
            {!!current?.behind && <span className="git-count-chip ml-1">{formatCountBadge(current.behind)}</span>}
          </button>
          <button
            type="button"
            className="search-opt search-opt--action flex-1"
            disabled={!!busy}
            onClick={() => void run("push", () => call("team:git", { op: "push" }), "Pushed")}
            data-testid="git-push"
            title={current?.ahead ? `${current.ahead} ahead` : "Push"}
          >
            <IPush size={12} />
            <span className="ml-1">{busy === "push" ? "…" : "Push"}</span>
            {!!current?.ahead && <span className="git-count-chip ml-1">{formatCountBadge(current.ahead)}</span>}
          </button>
          <button type="button" className="search-opt search-opt--action" disabled={!!busy} onClick={() => void run("fetch", () => call("team:git", { op: "fetch" }))}>
            {busy === "fetch" ? "…" : "Fetch"}
          </button>
        </div>

        {linked ? (
          <button
            type="button"
            className="mt-1.5 flex w-full items-center gap-1.5 text-left text-[11px] text-dim hover:text-ink"
            onClick={() => {
              set({ activity: "team" });
              useTeam.getState().go({ kind: "project", ...linked });
            }}
          >
            <ITeam size={12} /> {linked.group}/{linked.project}
          </button>
        ) : (
          <button type="button" className="mt-1.5 flex w-full items-center gap-1.5 text-left text-[11px] text-faint hover:text-ink" onClick={() => set({ activity: "team" })}>
            <ITeam size={12} /> Not on a team hub
          </button>
        )}
      </div>

      <div className="px-2 pb-2">
        <textarea className="input input--dense h-[56px] resize-none py-1.5 leading-snug" placeholder={`Message on ${git.branch}`} value={msg} onChange={(e) => setMsg(e.target.value)} data-testid="git-message" />
        <button
          type="button"
          className="btn btn-primary btn-sm mt-1.5 w-full"
          style={{ height: "var(--ctl-28)" }}
          disabled={!msg.trim() || !files.length || !!busy}
          data-testid="git-commit"
          onClick={() => void run("commit", () => call("git:commit", { message: msg, paths: [] }), "Committed").then(() => setMsg(""))}
        >
          Commit{changeBadge ? ` · ${changeBadge}` : ""}
        </button>
      </div>

      <div className="panel-section-label flex items-center gap-1.5 px-3">
        Changes
        {changeBadge && (
          <span className="git-count-chip" title={formatCountLabel(files.length, "file")}>
            {changeBadge}
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-2">
        {!files.length && <div className="px-3 text-[12px] text-faint">No changes.</div>}
        {files.map((f) => {
          const letter = statusLetter(f.code);
          const name = f.path.split(/[/\\]/).pop() ?? f.path;
          const dir = f.path.split(/[/\\]/).slice(0, -1).join("/");
          return (
            <button
              key={f.path}
              type="button"
              className="git-file-row"
              onClick={() => void show(f)}
              title={`${LABEL[f.code.trim()[0] ?? "?"] ?? f.code} — ${f.path}`}
            >
              <span className="git-file-row__name truncate">{name}</span>
              {dir ? <span className="git-file-row__dir truncate">{dir}</span> : null}
              <span className="git-file-row__code mono" style={{ color: letter === "D" ? "var(--err)" : letter === "U" || letter === "A" ? "var(--ok)" : "var(--warn)" }}>
                {letter}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
