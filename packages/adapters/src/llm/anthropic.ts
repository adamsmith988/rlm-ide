import { ContextOverflowError, type ChatChunk, type ChatModelPort, type ChatRequest } from "@rlm/core";
import { ThinkSplitter } from "./think";
import { learnMaxTokensCap, maxTokensCapFor, parseMaxTokensCap, proxiedFetch, sanitizeMaxTokens } from "./net";
import { ModelHttpError, parseRetryAfter, redactKey } from "./openai_compat";

/** Anthropic Messages API adapter (https://docs.anthropic.com/en/api/messages).
 *
 * Differences from OpenAI-compatible servers the OpenAICompatChat adapter covers:
 * - auth via `x-api-key` + `anthropic-version`, not `Authorization: Bearer`
 * - `system` is a top-level field, not a message role
 * - `max_tokens` is required
 * - streaming uses typed SSE events (message_start / content_block_delta / message_delta)
 * - extended thinking arrives as `thinking` content blocks; it must be requested explicitly,
 *   so this adapter never sends a thinking block (the orchestrator's default of "cheap
 *   background requests without thinking" matches Anthropic's default behaviour). */

export interface AnthropicConfig {
  /** API root, e.g. https://api.anthropic.com. A trailing /v1 is accepted and stripped. */
  baseUrl: string;
  apiKey: string | null;
  model: string;
  /** Fail when the server sends nothing for this long. */
  stallMs?: number;
  /** Explicit proxy URL; empty = follow HTTP(S)_PROXY environment variables. */
  proxyUrl?: string;
}

const ANTHROPIC_VERSION = "2023-06-01";
const OVERFLOW_RE = /prompt is too long|context length|input length and `max_tokens` exceed|maximum context/i;

function apiRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
}

function headers(key: string | null): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", "anthropic-version": ANTHROPIC_VERSION };
  if (key) h["x-api-key"] = key;
  return h;
}

function httpError(what: string, status: number, body: string, cfg: AnthropicConfig, retryAfter?: string | null): ModelHttpError {
  const text = redactKey(body, cfg.apiKey).slice(0, 500);
  const wait = parseRetryAfter(retryAfter);
  if (status === 401 || status === 403) {
    const why = cfg.apiKey ? "the server rejected the API key" : "the server requires an API key and none is set for this provider";
    return new ModelHttpError(status, `${what} failed (${status}): ${why} (${cfg.baseUrl}). Check the key in Settings → Models → Providers.${text ? ` Server said: ${text}` : ""}`, wait);
  }
  return new ModelHttpError(status, `${what} failed (${status}): ${text}`, wait);
}

/** Aborts `ctl` when `touch()` isn't called for `ms`; the reason names the stall. */
function stallGuard(ctl: AbortController, ms: number | undefined, what: string): { touch: () => void; done: () => void } {
  if (!ms) return { touch: () => undefined, done: () => undefined };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => ctl.abort(new Error(`${what}: the server sent nothing for ${Math.round(ms / 1000)} s and looks stuck`)), ms);
  };
  touch();
  return { touch, done: () => clearTimeout(timer) };
}

interface AnthropicRequest {
  model: string;
  max_tokens: number;
  stream: true;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  system?: string;
  temperature?: number;
  stop_sequences?: string[];
}

export class AnthropicChat implements ChatModelPort {
  constructor(
    readonly modelId: string,
    private readonly cfg: AnthropicConfig,
  ) {}

  async *stream(req: ChatRequest): AsyncIterable<ChatChunk> {
    const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const messages = req.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    // Anthropic requires max_tokens; clamp to the learned cap when a refusal taught us one.
    const capKey = `${this.cfg.baseUrl}|${this.cfg.model}`;
    let maxTokens = sanitizeMaxTokens(req.maxTokens, maxTokensCapFor(capKey)) ?? 64;
    const buildBody = (): AnthropicRequest => {
      const body: AnthropicRequest = {
        model: this.cfg.model,
        max_tokens: maxTokens,
        stream: true,
        messages,
        ...(system ? { system } : {}),
      };
      // Anthropic accepts any temperature; only send it when the caller chose one.
      if (req.temperature !== undefined) body.temperature = req.temperature;
      if (req.stop?.length) body.stop_sequences = req.stop;
      return body;
    };

    const ctl = new AbortController();
    const onAbort = () => ctl.abort(req.signal?.reason);
    if (req.signal?.aborted) onAbort();
    req.signal?.addEventListener("abort", onAbort, { once: true });
    const guard = stallGuard(ctl, this.cfg.stallMs, `model request to ${this.cfg.baseUrl}`);
    const stalled = (e: unknown) => (ctl.signal.aborted && !req.signal?.aborted && ctl.signal.reason instanceof Error ? ctl.signal.reason : e);
    const target = `${apiRoot(this.cfg.baseUrl)}/v1/messages`;
    try {
      let res: Response;
      let errText = "";
      for (let attempt = 0; ; attempt++) {
        try {
          res = await proxiedFetch(target, { method: "POST", headers: headers(this.cfg.apiKey), body: JSON.stringify(buildBody()), signal: ctl.signal }, { proxyUrl: this.cfg.proxyUrl });
        } catch (e) {
          if ((e as Error).name === "AbortError" || ctl.signal.aborted) throw stalled(e);
          const cause = (e as { cause?: { code?: string; message?: string } }).cause;
          throw new Error(`cannot reach ${target}: ${cause?.code ?? cause?.message ?? (e as Error).message}`);
        }
        if (res.ok) break;
        errText = await res.text().catch(() => "");
        const cap = attempt === 0 && res.status === 400 ? parseMaxTokensCap(errText) : null;
        if (cap !== null && maxTokens > cap) {
          maxTokens = learnMaxTokensCap(capKey, cap, maxTokens) ?? 64;
          continue;
        }
        break;
      }
      if (!res.ok || !res.body) {
        if (!errText) errText = await res.text().catch(() => "");
        if ((res.status === 400 || res.status === 413) && OVERFLOW_RE.test(errText)) throw new ContextOverflowError(redactKey(errText, this.cfg.apiKey).slice(0, 500));
        throw httpError("model request", res.status, errText, this.cfg, res.headers.get("retry-after"));
      }
      yield* this.parse(res.body.getReader(), guard.touch, stalled);
    } finally {
      guard.done();
      req.signal?.removeEventListener("abort", onAbort);
      if (!ctl.signal.aborted) ctl.abort();
    }
  }

  private async *parse(reader: ReadableStreamDefaultReader<Uint8Array>, touch: () => void, stalled: (e: unknown) => unknown): AsyncIterable<ChatChunk> {
    const splitter = new ThinkSplitter(false);
    const decoder = new TextDecoder();
    let buf = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let sawUsage = false;
    for (;;) {
      let r: Awaited<ReturnType<typeof reader.read>>;
      try {
        r = await reader.read();
      } catch (e) {
        throw stalled(e);
      }
      const { done, value } = r;
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let j: {
          type?: string;
          message?: { usage?: { input_tokens?: number; output_tokens?: number } };
          delta?: { type?: string; text?: string; thinking?: string; stop_reason?: string };
          usage?: { output_tokens?: number };
          error?: { message?: string; type?: string };
        };
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (!j.type) continue;
        touch();
        if (j.type === "error") {
          const m = redactKey(j.error?.message ?? "stream error", this.cfg.apiKey);
          if (OVERFLOW_RE.test(m)) throw new ContextOverflowError(m);
          throw new Error(m);
        }
        if (j.type === "message_start" && j.message?.usage) {
          inputTokens = j.message.usage.input_tokens ?? 0;
          outputTokens = j.message.usage.output_tokens ?? 0;
          sawUsage = true;
        } else if (j.type === "content_block_delta") {
          if (j.delta?.type === "text_delta" && j.delta.text) {
            for (const part of splitter.push(j.delta.text)) yield part;
          } else if (j.delta?.type === "thinking_delta" && j.delta.thinking) {
            yield { type: "thinking", text: j.delta.thinking };
          }
        } else if (j.type === "message_delta" && j.usage) {
          outputTokens = j.usage.output_tokens ?? outputTokens;
          sawUsage = true;
        }
      }
    }
    for (const part of splitter.flush()) yield part;
    if (sawUsage) yield { type: "usage", inputTokens, outputTokens };
  }
}

/** Context length detection via Anthropic's model listing (needs no key on some proxies; sends it when present). */
export async function detectAnthropicLimits(cfg: AnthropicConfig): Promise<{ contextLength: number | null; maxOutputTokens: number | null }> {
  const target = `${apiRoot(cfg.baseUrl)}/v1/models`;
  try {
    const res = await proxiedFetch(target, { headers: headers(cfg.apiKey), signal: AbortSignal.timeout(8000) }, { proxyUrl: cfg.proxyUrl });
    if (!res.ok) throw httpError("model listing", res.status, await res.text().catch(() => ""), cfg);
    const j = (await res.json()) as { data?: Array<{ id?: string; context_window?: number }> };
    const m = j.data?.find((x) => x.id === cfg.model);
    const ctx = Number(m?.context_window ?? 0) || null;
    return { contextLength: ctx, maxOutputTokens: null };
  } catch (e) {
    if (e instanceof ModelHttpError) throw e;
    return { contextLength: null, maxOutputTokens: null };
  }
}

/** Model ids Anthropic's API offers, for the "load models" picker. */
export async function listAnthropicModels(cfg: AnthropicConfig): Promise<string[]> {
  const target = `${apiRoot(cfg.baseUrl)}/v1/models?limit=100`;
  const res = await proxiedFetch(target, { headers: headers(cfg.apiKey), signal: AbortSignal.timeout(10000) }, { proxyUrl: cfg.proxyUrl });
  if (!res.ok) throw httpError("model listing", res.status, await res.text().catch(() => ""), cfg);
  const j = (await res.json()) as { data?: Array<{ id?: string }> };
  return (j.data ?? []).map((m) => String(m.id ?? "")).filter(Boolean).sort();
}
