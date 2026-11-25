import { Cdp, sleep } from "../lib/cdp.mjs";
const port = Number(process.env.CDP_PORT || 9342);
const cdp = await Cdp.connect(port, "localhost", 15000);
await cdp.send("Runtime.enable");
console.log(JSON.stringify(await cdp.eval(`({
  text: (document.body?.innerText || "").slice(0, 250),
  explorer: !!document.querySelector("[data-testid=activity-explorer]"),
  settings: !!document.querySelector("[data-testid=activity-settings]"),
})`), null, 2));
for (const sel of ['[data-testid="activity-settings"]', '[data-testid="activity-explorer"]', '[data-testid="activity-search"]']) {
  await cdp.click(sel);
  await sleep(500);
  console.log("OK", sel);
}
console.log("ALIVE", await cdp.eval(`!!document.querySelector("#root")`));
process.exit(0);
