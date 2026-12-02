import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Terminal, type IMarker } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { resolvedTheme } from "@rlm/contracts";
import { api, call, errText } from "../../api";
import { codeFontCss, systemPrefersDark } from "../../appearance";
import { useApp } from "../../store";
import { registerTermHost } from "./terminalBus";
import { xtermTheme } from "./terminalTheme";

export type XTermHostHandle = {
  clear: (resetBuffer?: boolean) => void;
  copySelectionOrBuffer: () => Promise<void>;
  scrollToBottom: () => void;
  restart: () => Promise<void>;
  findNext: (term: string, caseSensitive?: boolean) => boolean;
  findPrev: (term: string, caseSensitive?: boolean) => boolean;
  focus: () => void;
  jumpMarker: (dir: 1 | -1) => void;
  exited: boolean;
};

type Props = {
  sessionId: number;
  profileId: string;
  visible: boolean;
  onExitedChange?: (exited: boolean) => void;
  onFocusPane?: () => void;
};

export const XTermHost = forwardRef<XTermHostHandle, Props>(function XTermHost(
  { sessionId, profileId, visible, onExitedChange, onFocusPane },
  ref,
) {
  const el = useRef<HTMLDivElement>(null);
  const fit = useRef<FitAddon | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const serializeRef = useRef<SerializeAddon | null>(null);
  const ptyIdRef = useRef<string | null>(null);
  const markersRef = useRef<IMarker[]>([]);
  const markerIdxRef = useRef(-1);
  const profileRef = useRef(profileId);
  profileRef.current = profileId;
  const [booted, setBooted] = useState(false);
  const [exited, setExited] = useState(false);

  const settings = useApp((s) => s.settings);
  const theme = settings ? resolvedTheme(settings, systemPrefersDark()) : "dark";
  const appearance = settings?.appearance;
  const termCfg = settings?.terminal;
  const root = useApp((s) => s.workspace?.root);
  const fontFamily = appearance ? codeFontCss(appearance) : '"JetBrains Mono", ui-monospace, monospace';
  const fontSize = appearance?.terminalFontSize ?? 13;
  const lineHeight = appearance?.terminalLineHeight ?? 1.4;
  const scrollback = termCfg?.scrollback ?? 5000;
  const cursorStyle = termCfg?.cursorStyle ?? "block";

  useEffect(() => {
    if (visible) setBooted(true);
  }, [visible]);

  useEffect(() => {
    onExitedChange?.(exited);
  }, [exited, onExitedChange]);

  useEffect(() => {
    return registerTermHost(sessionId, (text) => {
      const t = termRef.current;
      if (!t) return;
      const safe = text.replace(/\r?\n/g, " ").slice(0, 400);
      t.write(`\r\n\x1b[36m── Agent ──\x1b[0m ${safe}\r\n`);
    });
  }, [sessionId]);

  const createPty = (term: Terminal) => {
    const cols = Math.max(term.cols || 80, 20);
    const rows = Math.max(term.rows || 24, 5);
    return call<string>("pty:create", {
      cols,
      rows,
      profileId: profileRef.current || undefined,
    });
  };

  useEffect(() => {
    if (!booted) return;
    const host = el.current;
    if (!host) return;
    const term = new Terminal({
      fontFamily,
      fontSize,
      lineHeight,
      cursorBlink: true,
      cursorStyle: cursorStyle === "bar" ? "bar" : cursorStyle === "underline" ? "underline" : "block",
      allowProposedApi: true,
      scrollback,
      theme: xtermTheme(),
    });
    const f = new FitAddon();
    const search = new SearchAddon();
    const serialize = new SerializeAddon();
    const unicode11 = new Unicode11Addon();
    const webLinks = new WebLinksAddon((_e, uri) => {
      void call("shell:openExternal", { url: uri }).catch((e) => useApp.getState().toast(errText(e), "error"));
    });
    term.loadAddon(f);
    term.loadAddon(search);
    term.loadAddon(serialize);
    term.loadAddon(unicode11);
    term.loadAddon(webLinks);
    term.unicode.activeVersion = "11";
    term.open(host);
    fit.current = f;
    termRef.current = term;
    searchRef.current = search;
    serializeRef.current = serialize;
    let disposed = false;
    let fitTimer: ReturnType<typeof setTimeout> | undefined;
    let lastCols = 0;
    let lastRows = 0;
    const applyFit = () => {
      if (disposed || !host.isConnected) return;
      if (host.clientWidth < 20 || host.clientHeight < 20) return;
      try {
        f.fit();
        const cols = term.cols;
        const rows = term.rows;
        if (cols < 2 || rows < 2) return;
        if (cols === lastCols && rows === lastRows) return;
        lastCols = cols;
        lastRows = rows;
        const id = ptyIdRef.current;
        if (id) void call("pty:resize", { id, cols, rows });
      } catch {
        /* not laid out */
      }
    };
    const scheduleFit = () => {
      clearTimeout(fitTimer);
      fitTimer = setTimeout(applyFit, 80);
    };
    const offData = api.onPtyData((m) => m.id === ptyIdRef.current && term.write(m.data));
    const offExit = api.onPtyExit((m) => {
      if (m.id !== ptyIdRef.current) return;
      ptyIdRef.current = null;
      setExited(true);
      term.write(`\r\n\x1b[2m[process exited with code ${m.code}] — click Restart to relaunch\x1b[0m\r\n`);
    });
    scheduleFit();
    const createTimer = setTimeout(() => {
      if (disposed) return;
      void createPty(term).then(
        (pid) => {
          if (disposed) void call("pty:kill", { id: pid });
          else {
            ptyIdRef.current = pid;
            setExited(false);
          }
        },
        (e) => term.write(`\x1b[31m${errText(e)}\x1b[0m\r\n`),
      );
    }, 100);
    const sub = term.onData((d) => {
      if (d === "\r") {
        try {
          const marker = term.registerMarker(0);
          if (marker) {
            markersRef.current = markersRef.current.filter((m) => m.line >= 0);
            markersRef.current.push(marker);
            if (markersRef.current.length > 200) markersRef.current.shift();
          }
        } catch {
          /* proposed API */
        }
      }
      const id = ptyIdRef.current;
      if (id) void call("pty:write", { id, data: d });
    });
    const shell = host.parentElement ?? host;
    const ro = new ResizeObserver(scheduleFit);
    ro.observe(shell);
    return () => {
      disposed = true;
      clearTimeout(fitTimer);
      clearTimeout(createTimer);
      ro.disconnect();
      sub.dispose();
      offData();
      offExit();
      const id = ptyIdRef.current;
      ptyIdRef.current = null;
      if (id) void call("pty:kill", { id });
      term.dispose();
      fit.current = null;
      termRef.current = null;
      searchRef.current = null;
      serializeRef.current = null;
      markersRef.current = [];
    };
    // Remount when workspace root changes; profile restart is handled via handle.restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, booted, sessionId]);

  useEffect(() => {
    const t = termRef.current;
    if (!t) return;
    t.options.theme = xtermTheme();
    t.options.fontFamily = fontFamily;
    t.options.fontSize = fontSize;
    t.options.lineHeight = lineHeight;
    t.options.scrollback = scrollback;
    t.options.cursorStyle = cursorStyle === "bar" ? "bar" : cursorStyle === "underline" ? "underline" : "block";
  }, [theme, fontFamily, fontSize, lineHeight, scrollback, cursorStyle]);

  useEffect(() => {
    if (!visible || !booted) return;
    const t = setTimeout(() => {
      const host = el.current;
      if (!host || host.clientWidth < 20 || host.clientHeight < 20) return;
      try {
        fit.current?.fit();
      } catch {
        /* hidden */
      }
      termRef.current?.focus();
    }, 40);
    return () => clearTimeout(t);
  }, [visible, booted]);

  useImperativeHandle(
    ref,
    (): XTermHostHandle => ({
      clear(resetBuffer = false) {
        const t = termRef.current;
        if (!t) return;
        if (resetBuffer) t.reset();
        else t.clear();
      },
      async copySelectionOrBuffer() {
        const t = termRef.current;
        if (!t) return;
        const sel = t.getSelection();
        if (sel) {
          await navigator.clipboard.writeText(sel);
          useApp.getState().toast("Copied");
          return;
        }
        const serialized = serializeRef.current?.serialize() ?? "";
        const plain = serialized.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "").replace(/\x1b\][^\x07]*\x07/g, "");
        await navigator.clipboard.writeText(plain || t.buffer.active.getLine(0)?.translateToString(true) || "");
        useApp.getState().toast("Copied screen");
      },
      scrollToBottom() {
        termRef.current?.scrollToBottom();
      },
      async restart() {
        const t = termRef.current;
        if (!t) return;
        const old = ptyIdRef.current;
        ptyIdRef.current = null;
        if (old) await call("pty:kill", { id: old }).catch(() => undefined);
        t.write("\r\n\x1b[2m[restarting…]\x1b[0m\r\n");
        try {
          fit.current?.fit();
        } catch {
          /* */
        }
        try {
          const pid = await createPty(t);
          ptyIdRef.current = pid;
          setExited(false);
        } catch (e) {
          t.write(`\x1b[31m${errText(e)}\x1b[0m\r\n`);
          setExited(true);
        }
      },
      findNext(q, caseSensitive) {
        return searchRef.current?.findNext(q, { caseSensitive: !!caseSensitive, decorations: searchDecorations() }) ?? false;
      },
      findPrev(q, caseSensitive) {
        return searchRef.current?.findPrevious(q, { caseSensitive: !!caseSensitive, decorations: searchDecorations() }) ?? false;
      },
      focus() {
        termRef.current?.focus();
      },
      jumpMarker(dir) {
        const t = termRef.current;
        const markers = markersRef.current.filter((m) => !m.isDisposed && m.line >= 0);
        if (!t || !markers.length) return;
        let idx = markerIdxRef.current;
        idx = Math.max(0, Math.min(markers.length - 1, idx + dir));
        if (markerIdxRef.current < 0) idx = dir > 0 ? 0 : markers.length - 1;
        markerIdxRef.current = idx;
        const m = markers[idx]!;
        t.scrollToLine(m.line);
      },
      get exited() {
        return exited;
      },
    }),
    [exited],
  );

  return (
    <div
      ref={el}
      className="panel-bottom__xterm h-full w-full"
      onMouseDown={() => onFocusPane?.()}
      data-term-session={sessionId}
    />
  );
});

function searchDecorations() {
  return {
    matchBackground: "#515c6a",
    matchOverviewRuler: "#515c6a",
    activeMatchBackground: "#cea611",
    activeMatchColorOverviewRuler: "#cea611",
  };
}
