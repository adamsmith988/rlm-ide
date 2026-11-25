/**
 * Launch the built Electron IDE on the secondary monitor with an isolated profile
 * and the Desktop/test fixture. Interaction goes through CDP (no OS mouse).
 *
 *   node evals/harness/launch-secondary.mjs
 */
import { mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { IdeApp, REPO } from "../lib/app.mjs";

const fixture = process.env.RLM_TEST_FIXTURE || path.join(process.env.USERPROFILE || "", "Desktop", "test");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const userData = path.join(REPO, "evals", "results", `harness-${stamp}`, "userdata");
mkdirSync(userData, { recursive: true });

if (!existsSync(fixture)) throw new Error(`fixture missing: ${fixture}`);

process.env.RLM_DISPLAY = "secondary";

const app = new IdeApp({
  userData,
  workspace: fixture,
  settings: { autoUpdate: false },
  port: 9600 + Math.floor(Math.random() * 200),
  logFile: path.join(path.dirname(userData), "ide.log"),
});

const { cdp } = await app.start();
console.log(JSON.stringify({ ok: true, port: app.opts.port, userData, fixture, displays: await cdp.eval("({w:innerWidth,h:innerHeight})") }, null, 2));
await app.stop();
