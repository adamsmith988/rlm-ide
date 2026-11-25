/**
 * Real chat with the already-open RLM IDE (not a unit test).
 *   node evals/live-chat.mjs
 */
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { REPO } from "./lib/app.mjs";
import { Cdp, sleep } from "./lib/cdp.mjs";

const port = Number(process.env.RLM_CDP_PORT || 9922);
const dir = path.join(REPO, "evals/results", `live-chat-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`);
mkdirSync(dir, { recursive: true });

const prompt =
  "Hi! Quick chat only — do NOT start a long pipeline or rebuild the site. " +
  "In 3 short bullets: (1) what you built in this workspace, (2) which MCP servers you used, " +
  "(3) open index.html in the editor for me. Keep the reply brief.";

console.log(`Connecting CDP :${port} ...`);
const cdp = await Cdp.connect(port, "index.html", 60000);
await cdp.send("Runtime.enable");

for (let i = 0; i < 40; i++) {
  const ok = await cdp.eval("!!document.getElementById('composer')").catch(() => false);
  if (ok) break;
  await sleep(500);
}

const s = await cdp.invoke("settings:get", {});
console.log("agent:", s.roles?.agent);

// New chat so this is a fresh conversation
await cdp.click('button[title^="New chat"]').catch(() => undefined);
await sleep(600);

console.log("Sending:", prompt);
await cdp.typeInto("#composer", prompt, { enter: true });

let chatId = null;
let turnId = null;
const t0 = Date.now();
for (let i = 0; i < 60 && !turnId; i++) {
  await sleep(400);
  const chats = await cdp.invoke("chat:list");
  chatId = chats[0]?.id ?? null;
  if (chatId) turnId = await cdp.invoke("chat:activeTurn", { chatId });
}
if (!turnId) throw new Error("turn did not start");
console.log("turn:", turnId, "chat:", chatId);

const handled = new Set();
while (true) {
  const active = await cdp.invoke("chat:activeTurn", { chatId });
  if (!active) break;
  const evs = await cdp.invoke("chat:subscribe", { turnId, lastSeq: -1 });
  for (const e of evs) {
    if (e.type === "status" && e.text) console.log(" status:", e.text);
    if (e.type === "tool_call") console.log(" tool:", e.call?.toolId);
    if (e.type === "approval_request" && !handled.has(e.approvalId)) {
      handled.add(e.approvalId);
      await cdp.invoke("chat:approve", { approvalId: e.approvalId, approved: true, remember: "workspace" });
      console.log(" approved:", e.call?.toolId || e.approvalId);
    }
  }
  if (Date.now() - t0 > 8 * 60 * 1000) {
    await cdp.invoke("chat:stop", { turnId }).catch(() => undefined);
    break;
  }
  await sleep(1500);
}

await sleep(800);
const msgs = await cdp.invoke("chat:messages", { chatId });
const assistant = [...(msgs || [])].reverse().find((m) => m.role === "assistant");
const text = assistant?.text || "(no assistant text)";
writeFileSync(path.join(dir, "reply.txt"), text);
console.log("\n===== GLM REPLY =====\n");
console.log(text);
console.log("\n=====================\n");
console.log("saved", path.join(dir, "reply.txt"));

try {
  const png = await cdp.send("Page.captureScreenshot", { format: "png" });
  if (png?.data) writeFileSync(path.join(dir, "ui.png"), Buffer.from(png.data, "base64"));
} catch {
  /* optional */
}
