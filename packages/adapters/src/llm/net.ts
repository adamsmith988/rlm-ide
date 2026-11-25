/** Shared HTTP plumbing for LLM adapters: proxy support.
 *
 * Node's global `fetch` (undici) ignores HTTP_PROXY/HTTPS_PROXY unless a dispatcher is
 * passed on every request. Many users reach model APIs through a proxy, so the adapters
 * route their fetches through `proxiedFetch`, which attaches an undici ProxyAgent built
 * from an explicit setting or the environment variables. NO_PROXY is honoured. */

type Dispatcher = unknown;

interface Undici {
  ProxyAgent: new (uri: string) => Dispatcher;
}

let undiciPromise: Promise<Undici | null> | null = null;
let cached: { proxyUrl: string; agent: Dispatcher } | null = null;

function loadUndici(): Promise<Undici | null> {
  undiciPromise ??= import("undici")
    .then((m) => m as unknown as Undici)
    .catch(() => null);
  return undiciPromise;
}

function noProxyBypass(url: string): boolean {
  const list = (process.env.NO_PROXY ?? process.env.no_proxy ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (!list.length) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return list.some((entry) => entry === "*" || host === entry || host.endsWith(entry.startsWith(".") ? entry : `.${entry}`));
}

export interface NetOptions {
  /** Explicit proxy URL (e.g. from settings); empty = environment variables decide. */
  proxyUrl?: string;
}

/** fetch with the same call shape as global fetch, plus proxy support. */
export async function proxiedFetch(url: string, init: RequestInit & { signal?: AbortSignal }, opts: NetOptions = {}): Promise<Response> {
  const explicit = (opts.proxyUrl ?? "").trim();
  const fromEnv = process.env.HTTPS_PROXY ?? process.env.https_proxy ?? process.env.HTTP_PROXY ?? process.env.http_proxy ?? "";
  const proxy = explicit || fromEnv;
  if (!proxy || noProxyBypass(url)) return fetch(url, init);
  if (cached && cached.proxyUrl === proxy) return fetch(url, { ...init, dispatcher: cached.agent } as RequestInit);
  const undici = await loadUndici();
  if (!undici) return fetch(url, init);
  const agent = new undici.ProxyAgent(proxy);
  cached = { proxyUrl: proxy, agent };
  return fetch(url, { ...init, dispatcher: agent } as RequestInit);
}

/** Reset the cached agent and module handle (tests). */
export function resetProxyCache(): void {
  cached = null;
  undiciPromise = null;
}

// ---------- max_tokens self-healing ----------
//
// Servers cap `max_tokens` per model (z.ai GLM: 131072, Anthropic: 65536, ...) and reject
// anything above with a 400 that names the legal range. A configured output limit above
// such a cap (or one inferred optimistically from a huge context) must not kill the turn:
// the adapters parse the cap out of the refusal, remember it for the model, and retry once.

/** Learned caps keyed by `<baseUrl>|<model>`; shared by every adapter in the process. */
const learnedMaxTokensCaps = new Map<string, number>();

export function maxTokensCapFor(key: string): number | null {
  return learnedMaxTokensCaps.get(key) ?? null;
}

/** Parses the upper bound a server reported for max_tokens, or null when the text is not that error. */
export function parseMaxTokensCap(text: string): number | null {
  if (!/max[ _-]?tokens|code":"1210/i.test(text)) return null;
  const patterns = [
    /\[\s*\d+\s*,\s*(\d{3,7})\s*\]/, // 限制数值范围[1,131072] (z.ai 1210)
    /range\s*\[?\s*\d+\s*[-–,]\s*(\d{3,7})/i,
    /between\s+\d+\s*(?:and|to)\s+(\d{3,7})/i,
    /(\d{3,7})\s*>\s*(?:the\s+)?maximum/i, // 1000000 > maximum allowed value 65536 (Anthropic)
    /maximum[^.\d]{0,24}(\d{4,7})/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const cap = Number(m[1]);
      if (Number.isFinite(cap) && cap >= 64 && cap <= 10_000_000) return cap;
    }
  }
  return null;
}

/** Integer ≥ 1, optionally under a learned cap; null means "omit the field". */
export function sanitizeMaxTokens(value: number | null | undefined, cap: number | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) return null;
  let n = Math.floor(value);
  if (cap !== null) n = Math.min(n, cap);
  return n >= 1 ? n : null;
}

/** Records a cap learned from a refusal; returns the effective max_tokens to retry with. */
export function learnMaxTokensCap(key: string, cap: number, wanted: number | null): number | null {
  learnedMaxTokensCaps.set(key, cap);
  return sanitizeMaxTokens(wanted, cap);
}

/** Tests only. */
export function resetMaxTokensCaps(): void {
  learnedMaxTokensCaps.clear();
}
