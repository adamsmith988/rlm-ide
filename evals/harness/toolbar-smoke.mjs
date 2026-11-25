import { Cdp, sleep } from "../lib/cdp.mjs";

const port = Number(process.env.CDP_PORT || 9229);
const fixture = process.env.RLM_TEST_FIXTURE || "C:\\Users\\Alex\\Desktop\\test";
const cdp = await Cdp.connect(port, "localhost");
await cdp.send("Runtime.enable");

try {
  await cdp.invoke("workspace:open", { root: fixture });
  await sleep(1500);
} catch (e) {
  console.log("workspace:open failed", e.message);
}

const before = await cdp.eval(`({
  titles: [...document.querySelectorAll("button[title]")].map((b) => b.title),
  activity: [...document.querySelectorAll("[data-testid^=activity-]")].map((b) => b.getAttribute("data-testid")),
  head: (document.body?.innerText || "").slice(0, 200),
})`);
console.log("BEFORE", JSON.stringify(before, null, 2));

const clicks = [
  '[data-testid="activity-settings"]',
  '[data-testid="activity-explorer"]',
  '[data-testid="activity-search"]',
  '[data-testid="activity-git"]',
  '[data-testid="activity-chats"]',
  '[data-testid="activity-hub"]',
  '[data-testid="activity-team"]',
  '[data-testid="activity-memory"]',
  '[title="Toggle sidebar (Ctrl+B)"]',
  '[title="Toggle panel (Ctrl+J)"]',
  '[title="Toggle agent (Ctrl+L)"]',
  '[data-testid="toggle-browser"]',
  '[title="Maximize"]',
  '[title="New window"]',
];

for (const sel of clicks) {
  try {
    const ok = await cdp.eval(`!!document.querySelector(${JSON.stringify(sel)})`);
    if (!ok) {
      console.log("SKIP", sel);
      continue;
    }
    await cdp.click(sel);
    await sleep(700);
    const state = await cdp.eval(`({
      alive: !!document.querySelector("#root"),
      kids: document.querySelector("#root")?.childElementCount ?? 0,
      head: (document.body?.innerText || "").slice(0, 120),
    })`);
    console.log("OK", sel, JSON.stringify(state));
  } catch (e) {
    console.log("FAIL", sel, e.message);
    console.log("console", JSON.stringify(cdp.console.slice(-8), null, 2));
  }
}

console.log("EXCEPTIONS", JSON.stringify(cdp.console, null, 2));
process.exit(0);
