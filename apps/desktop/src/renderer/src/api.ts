import type { IpcChannel, IpcRequest, RlmApi } from "@rlm/contracts";

type Api = RlmApi & { pushEditorState(state: unknown): void };

declare global {
  interface Window {
    rlm: Api;
  }
}

export const api = window.rlm;

export function call<T = unknown>(channel: IpcChannel, payload: IpcRequest<typeof channel> = {} as never): Promise<T> {
  return api.invoke(channel, payload as never) as Promise<T>;
}

export function errText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(/^Error invoking remote method 'rpc': (Error: )?/, "");
}

/** Strip bearer tokens and long secret-looking runs before a toast or console line. */
export function sanitizeErrorText(text: string): string {
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[redacted]")
    .replace(/\b(sk-|rlmt_|ghp_|api[_-]?key[=:\s]+)[A-Za-z0-9._-]{8,}/gi, "$1[redacted]")
    .slice(0, 400);
}

/**
 * Single failure path for renderer IPC/UI errors: structured console line + optional toast.
 * Never swallows; callers that previously used empty `.catch` should call this instead.
 */
export function reportFailure(scope: string, error: unknown, opts?: { toast?: boolean }): string {
  const raw = errText(error);
  const message = sanitizeErrorText(raw || "Something went wrong");
  console.error(`[rlm:${scope}]`, message, error instanceof Error ? error : undefined);
  if (opts?.toast !== false) {
    try {
      // Lazy import avoids a circular store↔api cycle at module load.
      void import("./store").then(({ useApp }) => useApp.getState().toast(`${scope}: ${message}`, "error"));
    } catch {
      /* store not ready */
    }
  }
  return message;
}
