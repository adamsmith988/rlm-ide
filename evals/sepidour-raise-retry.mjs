import { Cdp, sleep } from "./lib/cdp.mjs";
import { writeFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";

const ws = "/home/iii/Desktop/complex-rlm-app";
const dir = "/home/iii/Desktop/rlm/evals/results/sepidour-complex";
const prompt = `I prefer all user-visible strings in Persian (Farsi), a dark theme, and kebab-case file names. Remember that as a standing preference about me.

Now build a local standup board web app in this workspace. Requirements:
1. First read PREFERENCES.md and every file under docs/ (product-spec, ux-spec, storage-spec, a11y-spec, qa-spec). Those specs are long; use line ranges / grep, then keep going.
2. Create kebab-case files: index.html, styles.css, board.js, storage.js, README.md.
3. Three columns: Yesterday / Today / Blockers. Add and remove cards. Persist to localStorage key standup-board-v1. Filter box. Keyboard n=new, x=delete focused, /=focus filter.
4. UI copy in Persian. Dark theme.
5. Verify with web.check on index.html, clicking add and the filter. Fix failures.
Do not stop after the first file. Keep working until the board matches the specs.`;

const cdp = await Cdp.connect(9335, "index.html", 8000);
await cdp.send("Runtime.enable");
const s = await cdp.invoke("settings:get", {});
const models = (s.models || []).map((m) =>
  m.id === "sepidour:qwen4-35" ? { ...m, contextLength: 32768, maxOutputTokens: 4096 } : m,
);
const after = await cdp.invoke("settings:update", { patch: { models } });
const qwen = after.models?.find((m) => m.id === "sepidour:qwen4-35");
console.log("contextLength now", qwen?.contextLength, "maxOut", qwen?.maxOutputTokens);

await cdp.invoke("chat:create", { title: "standup retry 32k" }).catch(() => undefined);
await sleep(400);
if (!(await cdp.eval("!!document.getElementById('composer')"))) {
  await cdp.click('button[title="Explorer"]').catch(() => undefined);
  await sleep(300);
}
const before = await cdp.invoke("chat:list", {});
await cdp.typeInto("#composer", prompt, { enter: true });
const t0 = Date.now();
let chatId = null;
let turnId = null;
while (!turnId) {
  await sleep(300);
  const chats = await cdp.invoke("chat:list", {});
  chatId = chats[0]?.id ?? null;
  if (chatId) turnId = await cdp.invoke("chat:activeTurn", { chatId });
  if (Date.now() - t0 > 30000) throw new Error("turn did not start");
}
const handled = new Set();
for (;;) {
  const active = await cdp.invoke("chat:activeTurn", { chatId });
  if (!active) break;
  const evs = await cdp.invoke("chat:subscribe", { turnId, lastSeq: -1 });
  const resolved = new Set(evs.filter((e) => e.type === "approval_resolved").map((e) => e.approvalId));
  for (const e of evs) {
    if (e.type === "approval_request" && !resolved.has(e.approvalId) && !handled.has(e.approvalId)) {
      handled.add(e.approvalId);
      await cdp.invoke("chat:approve", { approvalId: e.approvalId, approved: true, remember: "once" });
    }
  }
  if (Date.now() - t0 > 12 * 60 * 1000) {
    await cdp.invoke("chat:stop", { turnId });
    break;
  }
  await sleep(1000);
}
await sleep(500);
const msgs = await cdp.invoke("chat:messages", { chatId });
const msg = msgs.find((m) => m.turnId === turnId && m.role === "assistant");
const types = {};
for (const e of msg?.events || []) types[e.type] = (types[e.type] || 0) + 1;
const compact = (msg?.events || []).filter((e) => e.type === "compaction");
const mem = (msg?.events || []).filter((e) => e.type === "memory_recalled");
const summary = {
  durationMs: Date.now() - t0,
  status: msg?.status,
  contextLength: qwen?.contextLength,
  chatsBefore: before.length,
  eventTypes: types,
  compactionCount: compact.length,
  memoryRecalls: mem.length,
  files: readdirSync(ws).concat(existsSync(path.join(ws, "docs")) ? readdirSync(path.join(ws, "docs")).map((f) => "docs/" + f) : []),
  answerPreview: String(msg?.text || "").slice(0, 900),
};
writeFileSync(path.join(dir, "retry-result.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
cdp.close();
