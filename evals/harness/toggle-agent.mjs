import { Cdp, sleep } from "../lib/cdp.mjs";
const port = Number(process.env.CDP_PORT || 9338);
const cdp = await Cdp.connect(port, "localhost", 15000);
await cdp.send("Runtime.enable");
await cdp.click('[title="Toggle agent (Ctrl+L)"]');
await sleep(6000);
try {
  console.log(await cdp.eval(`({ alive: !!document.querySelector("#root"), text: (document.body.innerText||"").slice(0,200), agent: !!document.querySelector("[data-testid=agent-panel]") })`));
} catch (e) {
  console.log("FAIL", e.message);
}
console.log("CONSOLE", cdp.console);
process.exit(0);
