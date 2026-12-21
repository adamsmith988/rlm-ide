import { useEffect, useMemo, useState } from "react";
import type { SearchHit, Settings } from "@rlm/contracts";
import { call, errText } from "../api";
import { useApp } from "../store";
import { IChevron } from "../ui/icons";
import { PanelHeader } from "./Explorer";

type SearchOpts = Settings["search"];

export function SearchPanel() {
  const { openFile, toast, updateSettings, settings, set } = useApp();
  const search: SearchOpts = settings?.search ?? { caseSensitive: false, wholeWord: false, regex: false, excludePreset: "default" };
  const [q, setQ] = useState("");
  const [replace, setReplace] = useState("");
  const [expandReplace, setExpandReplace] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<{ path: string; line: number; i: number } | null>(null);
  const [replacing, setReplacing] = useState(false);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        setHits(
          await call<SearchHit[]>("fs:search", {
            query: q,
            maxResults: 500,
            caseSensitive: search.caseSensitive,
            wholeWord: search.wholeWord,
            regex: search.regex,
            excludePreset: search.excludePreset,
          }),
        );
      } catch (e) {
        toast(errText(e), "error");
      } finally {
        setBusy(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, search.caseSensitive, search.wholeWord, search.regex, search.excludePreset, toast]);

  const grouped = useMemo(() => {
    const m = new Map<string, Array<SearchHit & { i: number }>>();
    hits.forEach((h, i) => m.set(h.path, [...(m.get(h.path) ?? []), { ...h, i }]));
    return [...m.entries()];
  }, [hits]);

  const patchSearch = (p: Partial<SearchOpts>) => void updateSettings({ search: p });

  const editFor = (h: SearchHit): { path: string; line: number; from: string; to: string } => ({
    path: h.path,
    line: h.line,
    from: matchFrom(h.text, q, search),
    to: replace,
  });

  const applyEdits = async (edits: Array<{ path: string; line: number; from: string; to: string }>, label: string) => {
    if (!edits.length) return;
    const ok = await useApp.getState().askConfirm({
      title: `${label} ${edits.length} occurrence${edits.length === 1 ? "" : "s"}?`,
      confirm: "Replace",
    });
    if (!ok) return;
    setReplacing(true);
    try {
      const n = await call<number>("fs:replaceInFiles", { edits });
      toast(`Updated ${n} file${n === 1 ? "" : "s"}`);
      set({ treeVersion: useApp.getState().treeVersion + 1 });
      await refreshOpenTabs([...new Set(edits.map((e) => e.path))]);
      // Re-run search with the same query.
      if (q.trim().length >= 2) {
        setHits(
          await call<SearchHit[]>("fs:search", {
            query: q,
            maxResults: 500,
            caseSensitive: search.caseSensitive,
            wholeWord: search.wholeWord,
            regex: search.regex,
            excludePreset: search.excludePreset,
          }),
        );
      } else setHits([]);
      setSelected(null);
    } catch (e) {
      toast(errText(e), "error");
    } finally {
      setReplacing(false);
    }
  };

  const replaceSelected = () => {
    if (!selected) return;
    const h = hits[selected.i];
    if (!h) return;
    void applyEdits([editFor(h)], "Replace");
  };

  const replaceAll = () => void applyEdits(hits.map(editFor), "Replace all");

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Search" />
      <div className="px-2 pb-2">
        <div className="flex items-start gap-1">
          <button
            className="iconbtn mt-px shrink-0"
            style={{ width: "var(--ctl-28)", height: "var(--ctl-28)" }}
            title={expandReplace ? "Hide replace" : "Show replace"}
            aria-expanded={expandReplace}
            onClick={() => setExpandReplace((v) => !v)}
          >
            <IChevron size={12} style={{ transform: expandReplace ? "rotate(90deg)" : undefined, transition: "transform 120ms ease" }} />
          </button>
          <div className="search-panel__controls min-w-0 flex-1">
            <div className="search-panel__row">
              <input
                autoFocus
                className="input input--dense min-w-0 flex-1"
                placeholder="Search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <OptBtn label="Aa" title="Match case" on={search.caseSensitive} onClick={() => patchSearch({ caseSensitive: !search.caseSensitive })} />
              <OptBtn label="ab" title="Match whole word" on={search.wholeWord} onClick={() => patchSearch({ wholeWord: !search.wholeWord })} />
              <OptBtn label=".*" title="Use regular expression" on={search.regex} onClick={() => patchSearch({ regex: !search.regex })} />
            </div>
            {expandReplace && (
              <div className="search-panel__row">
                <input className="input input--dense min-w-0 flex-1" placeholder="Replace" value={replace} onChange={(e) => setReplace(e.target.value)} />
                <button type="button" className="search-opt search-opt--action shrink-0" disabled={!selected || replacing || !q.trim()} onClick={replaceSelected} title="Replace selected">
                  Replace
                </button>
                <button type="button" className="search-opt search-opt--action shrink-0" disabled={!hits.length || replacing || !q.trim()} onClick={replaceAll} title="Replace all">
                  All
                </button>
              </div>
            )}
            <select
              className="input input--dense cursor-pointer text-[11px]"
              value={search.excludePreset}
              onChange={(e) => patchSearch({ excludePreset: e.target.value as SearchOpts["excludePreset"] })}
              title="Folders to exclude"
            >
              <option value="default">Exclude default</option>
              <option value="hideRlm">Also hide .rlm</option>
            </select>
          </div>
        </div>
        <div className="mt-1 px-0.5 text-[11px] text-faint">{busy ? "searching…" : q.trim().length >= 2 ? `${hits.length} results in ${grouped.length} files` : ""}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-2">
        {grouped.map(([path, list]) => (
          <div key={path} className="mb-1">
            <div className="truncate px-3 py-1 text-[12px] font-medium">{path}</div>
            {list.map((h) => {
              const on = selected?.i === h.i;
              return (
                <button
                  key={h.i}
                  className="flex w-full gap-2 px-3 py-[3px] text-left text-[12px] hover:bg-surface-2"
                  style={on ? { background: "var(--hover-fill)" } : undefined}
                  onClick={() => {
                    setSelected({ path: h.path, line: h.line, i: h.i });
                    void openFile(h.path, { line: h.line });
                  }}
                >
                  <span className="mono w-8 shrink-0 text-right text-faint">{h.line}</span>
                  <span className="mono truncate text-dim">{highlight(h.text.trim(), q, search)}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function OptBtn({ label, title, on, onClick }: { label: string; title: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" title={title} aria-pressed={on} className={`search-opt shrink-0${on ? " search-opt--on" : ""}`} onClick={onClick}>
      {label}
    </button>
  );
}

function escapeRe(s: string): string {
  return s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

function matchFrom(line: string, query: string, search: SearchOpts): string {
  try {
    let source = search.regex ? query : escapeRe(query);
    if (search.wholeWord) source = `\\b(?:${source})\\b`;
    const re = new RegExp(source, search.caseSensitive ? undefined : "i");
    return re.exec(line)?.[0] ?? query;
  } catch {
    return query;
  }
}

function highlight(text: string, q: string, search: SearchOpts) {
  if (!q) return text;
  try {
    let source = search.regex ? q : escapeRe(q);
    if (search.wholeWord) source = `\\b(?:${source})\\b`;
    const re = new RegExp(source, search.caseSensitive ? undefined : "i");
    const m = re.exec(text);
    if (!m || m.index < 0) return text;
    const i = m.index;
    const len = m[0].length;
    return (
      <>
        {text.slice(0, i)}
        <mark className="rounded-[3px] bg-ink px-[1px] text-bg">{text.slice(i, i + len)}</mark>
        {text.slice(i + len)}
      </>
    );
  } catch {
    return text;
  }
}

async function refreshOpenTabs(paths: string[]) {
  const a = useApp.getState();
  for (const path of paths) {
    const tab = a.tabs.find((t) => t.kind === "file" && t.path === path);
    if (!tab || tab.content !== tab.saved) continue;
    try {
      const r = await call<{ content: string }>("fs:readFile", { path });
      useApp.getState().set({
        tabs: useApp.getState().tabs.map((t) => (t.id === tab.id ? { ...t, content: r.content, saved: r.content } : t)),
      });
    } catch {
      /* ignore */
    }
  }
}
