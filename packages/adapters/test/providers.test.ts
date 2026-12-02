import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultSettings, type Settings } from "@rlm/contracts";
import { AnthropicChat } from "../src";
import { OpenAICompatChat } from "../src";
import { ProviderRouter } from "../src";
import { resetMaxTokensCaps } from "../src";
import { estimateTokens } from "@rlm/core";

const KEY = "sk-test-0123456789abcdef";

/** Captured request bodies per path, so assertions can check the exact wire shape. */
const bodies: Record<string, unknown[]> = {};
let server: Server;
let base = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = req.url ?? "";
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
      (bodies[path] ??= []).push(body);
      const auth = req.headers.authorization ?? `key=${req.headers["x-api-key"] ?? ""}`;
      if (auth !== `Bearer ${KEY}` && auth !== `key=${KEY}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "bad key" } }));
        return;
      }
      if (path === "/v1/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "glm-4.6" }, { id: "gpt-4.1-mini" }] }));
        return;
      }
      if (path === "/v1/chat/completions") {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "ok" } }] })}\n\n`);
        res.end("data: [DONE]\n\n");
        return;
      }
      if (path === "/v1/messages") {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`event: message_start\ndata: ${JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 11 } } })}\n\n`);
        res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "thinking_delta", thinking: "hmm" } })}\n\n`);
        res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "answer" } })}\n\n`);
        res.write(`event: message_delta\ndata: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 7 } })}\n\n`);
        res.end("data: [DONE]\n\n");
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(() => server.closeAllConnections() ?? server.close());

function last(path: string): Record<string, unknown> {
  const arr = bodies[path] ?? [];
  return arr[arr.length - 1] as Record<string, unknown>;
}

function openAiCfg(quirks?: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { baseUrl: base, apiKey: KEY, model: "glm-4.6", quirks, ...extra };
}

async function drain(port: { stream(req: unknown): AsyncIterable<{ type: string; text?: string }> }, req: unknown) {
  const out: Record<string, unknown>[] = [];
  for await (const c of port.stream(req as never)) out.push(c as Record<string, unknown>);
  return out;
}

describe("openai-compat quirks", () => {
  it("sends the historical request shape by default", async () => {
    const chat = new OpenAICompatChat("m", openAiCfg());
    await drain(chat, { messages: [{ role: "user", content: "hi" }], maxTokens: 64, temperature: 0.2, stop: ["\n\n"] });
    const b = last("/v1/chat/completions") as Record<string, unknown>;
    expect(b.max_tokens).toBe(64);
    expect(b.temperature).toBe(0.2);
    expect(b.stop).toEqual(["\n\n"]);
    expect(b.stream_options).toEqual({ include_usage: true });
    expect("max_completion_tokens" in b).toBe(false);
  });

  it("learns the server's max_tokens cap from a z.ai-style 1210 refusal and retries clamped", async () => {
    resetMaxTokensCaps();
    // First request with max_tokens over the cap gets the exact error the user saw; the retry must pass.
    let calls = 0;
    const capServer = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        calls++;
        const body = JSON.parse(Buffer.concat(chunks).toString()) as { max_tokens?: number };
        if ((body.max_tokens ?? 0) > 131072) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { code: "1210", message: "The max_tokens parameter is illegal.：限制数值范围[1,131072]" } }));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "ok" } }] })}\n\n`);
        res.end("data: [DONE]\n\n");
      });
    });
    await new Promise<void>((r) => capServer.listen(0, "127.0.0.1", r));
    const capBase = `http://127.0.0.1:${(capServer.address() as AddressInfo).port}/v1`;
    const seen: number[] = [];
    try {
      const chat = new OpenAICompatChat("m", { baseUrl: capBase, apiKey: KEY, model: "glm-5.3-flash" });
      const events = await drain(chat, { messages: [{ role: "user", content: "hi" }], maxTokens: 1000000 });
      expect(calls).toBe(2);
      expect(events.some((e) => e.type === "text")).toBe(true);
      // A second instance reuses the learned cap: the very first request already fits.
      const chat2 = new OpenAICompatChat("m", { baseUrl: capBase, apiKey: KEY, model: "glm-5.3-flash" });
      await drain(chat2, { messages: [{ role: "user", content: "hi" }], maxTokens: 1000000 });
      expect(calls).toBe(3);
    } finally {
      capServer.closeAllConnections();
      capServer.close();
    }
  });

  it("omits max_tokens when the request carries none", async () => {
    resetMaxTokensCaps();
    const chat = new OpenAICompatChat("m", openAiCfg());
    await drain(chat, { messages: [{ role: "user", content: "hi" }], maxTokens: undefined });
    expect("max_tokens" in last("/v1/chat/completions")).toBe(false);
    const floaty = new OpenAICompatChat("m", openAiCfg());
    await drain(floaty, { messages: [{ role: "user", content: "hi" }], maxTokens: 131.9 });
    expect(last("/v1/chat/completions").max_tokens).toBe(131);
  });

  it("max_completion_tokens for servers that reject max_tokens", async () => {
    const chat = new OpenAICompatChat("m", openAiCfg({ maxTokensField: "max_completion_tokens" }));
    await drain(chat, { messages: [{ role: "user", content: "hi" }], maxTokens: 64 });
    const b = last("/v1/chat/completions");
    expect("max_tokens" in b).toBe(false);
    expect(b.max_completion_tokens).toBe(64);
  });

  it("drops stream_options and temperature on request", async () => {
    const chat = new OpenAICompatChat("m", openAiCfg({ streamUsage: false, temperature: "omit" }));
    await drain(chat, { messages: [{ role: "user", content: "hi" }], maxTokens: 64, temperature: 0.5 });
    const b = last("/v1/chat/completions");
    expect("stream_options" in b).toBe(false);
    expect("temperature" in b).toBe(false);
  });

  it("temperature=one forces 1 for o-series style servers", async () => {
    const chat = new OpenAICompatChat("m", openAiCfg({ temperature: "one" }));
    await drain(chat, { messages: [{ role: "user", content: "hi" }], maxTokens: 64, temperature: 0.5 });
    expect(last("/v1/chat/completions").temperature).toBe(1);
  });

  it("z.ai thinking off switch sends the thinking object", async () => {
    const chat = new OpenAICompatChat("m", openAiCfg({ thinkingOff: "zai-object" }));
    await drain(chat, { messages: [{ role: "user", content: "hi" }], maxTokens: 64, enableThinking: false });
    expect(last("/v1/chat/completions").thinking).toEqual({ type: "disabled" });
  });

  it("thinkingOverride on the model beats the request", async () => {
    const on = new OpenAICompatChat("m", openAiCfg(undefined, { thinkingOverride: "on" }));
    await drain(on, { messages: [{ role: "user", content: "hi" }], maxTokens: 64, enableThinking: false });
    expect("chat_template_kwargs" in last("/v1/chat/completions")).toBe(false);

    const off = new OpenAICompatChat("m", openAiCfg(undefined, { thinkingOverride: "off" }));
    await drain(off, { messages: [{ role: "user", content: "hi" }], maxTokens: 64 });
    expect(last("/v1/chat/completions").chat_template_kwargs).toEqual({ enable_thinking: false });
  });
});

describe("anthropic messages adapter", () => {
  const cfg = () => ({ baseUrl: base.replace(/\/v1$/, ""), apiKey: KEY, model: "claude-x" });

  it("authenticates with x-api-key, hoists system, requires max_tokens, streams thinking/text/usage", async () => {
    const chat = new AnthropicChat("m", cfg());
    const events = await drain(chat, {
      messages: [
        { role: "system", content: "be brief" },
        { role: "user", content: "hi" },
      ],
      maxTokens: 32,
    });
    const b = last("/v1/messages") as Record<string, unknown>;
    expect(b.system).toBe("be brief");
    expect((b.messages as Array<{ role: string }>).map((m) => m.role)).toEqual(["user"]);
    expect(b.max_tokens).toBe(32);
    expect(b.stream).toBe(true);
    const kinds = events.map((e) => e.type);
    expect(kinds).toContain("thinking");
    expect(kinds).toContain("text");
    const usage = events.find((e) => e.type === "usage") as { inputTokens: number; outputTokens: number } | undefined;
    expect(usage).toMatchObject({ inputTokens: 11, outputTokens: 7 });
    expect(events.filter((e) => e.type === "text").map((e) => e.text).join("")).toBe("answer");
  });

  it("uses /v1 paths against a base that already ends in /v1", async () => {
    const chat = new AnthropicChat("m", { ...cfg(), baseUrl: base });
    await drain(chat, { messages: [{ role: "user", content: "hi" }], maxTokens: 8 });
    expect(last("/v1/messages")).toBeTruthy();
  });

  it("refuses embeddings under the anthropic protocol", async () => {
    const s = defaultSettings();
    s.providers.push({ id: "anth", kind: "openai_compat", label: "Anthropic", baseUrl: base, protocol: "anthropic-messages", hasKey: true } as never);
    s.models.push({ id: "anth:e", providerId: "anth", name: "e", label: "e", kind: "embed", contextLength: null, maxOutputTokens: null, dim: 3 } as never);
    const r = new ProviderRouter({
      settings: () => s,
      apiKey: () => KEY,
      localChat: () => {
        throw new Error("no local");
      },
      localEmbed: async () => null,
      localNativeContext: () => null,
      continuePrompt: () => "continue",
    });
    await expect(r.embedderFor("anth:e")).rejects.toThrow(/no embeddings API/i);
  });
});

describe("router protocol selection", () => {
  function routerWith(protocol: "openai-chat" | "anthropic-messages", s: Settings) {
    s.providers.push({ id: "px", kind: "openai_compat", label: "PX", baseUrl: base, protocol, hasKey: true } as never);
    s.models.push({ id: "px:m", providerId: "px", name: "glm-4.6", label: "m", kind: "chat", contextLength: null, maxOutputTokens: null, dim: null } as never);
    return new ProviderRouter({
      settings: () => s,
      apiKey: () => KEY,
      localChat: () => {
        throw new Error("no local");
      },
      localEmbed: async () => null,
      localNativeContext: () => null,
      continuePrompt: () => "continue",
    });
  }

  it("routes openai-chat to /chat/completions and anthropic-messages to /messages", async () => {
    const r1 = routerWith("openai-chat", defaultSettings());
    await drain(await r1.chatFor("px:m"), { messages: [{ role: "user", content: "hi" }], maxTokens: 8 });
    expect(last("/v1/chat/completions")).toBeTruthy();

    const r2 = routerWith("anthropic-messages", defaultSettings());
    await drain(await r2.chatFor("px:m"), { messages: [{ role: "user", content: "hi" }], maxTokens: 8 });
    expect(last("/v1/messages")).toBeTruthy();
  });

  it("lists provider models for the picker", async () => {
    const r = routerWith("openai-chat", defaultSettings());
    await expect(r.listProviderModels("px")).resolves.toEqual([
      { id: "glm-4.6", contextLength: null },
      { id: "gpt-4.1-mini", contextLength: null },
    ]);
  });
});

describe("script-aware token estimates", () => {
  it("counts Persian and CJK text as denser than Latin", () => {
    const latin = "a".repeat(320);
    const persian = "ا".repeat(320);
    const cjk = "中".repeat(320);
    expect(estimateTokens(latin)).toBe(100);
    expect(estimateTokens(persian)).toBeGreaterThan(100);
    expect(estimateTokens(cjk)).toBeGreaterThan(estimateTokens(persian));
  });
});
