/** Lightweight window-scoped bus: pin one terminal session as the Agent target. */

type NoticeHandler = (text: string) => void;

const hosts = new Map<number, NoticeHandler>();
let pinnedSessionId: number | null = null;

export function registerTermHost(sessionId: number, onNotice: NoticeHandler): () => void {
  hosts.set(sessionId, onNotice);
  return () => {
    if (hosts.get(sessionId) === onNotice) hosts.delete(sessionId);
  };
}

export function setPinnedAgentSession(sessionId: number | null): void {
  pinnedSessionId = sessionId;
}

export function getPinnedAgentSession(): number | null {
  return pinnedSessionId;
}

/** Write a display-only notice into the pinned Agent terminal (xterm.write, not pty stdin). */
export function notifyPinnedAgentTerminal(text: string): void {
  if (pinnedSessionId == null) return;
  hosts.get(pinnedSessionId)?.(text);
}
