import readline from "node:readline";
import { IpcSchemas, TERMINAL_EVENT_TYPES, type IpcChannel, type TurnEvent } from "@rlm/contracts";
import type { OrchestratorEvent } from "./orchestrator_host";
import { cliActivity } from "./cli_activity";
import { ipcChannelNames, isIpcChannel, parseCliFlags, payloadFromArgs } from "./cli_argv";

export interface CliHost {
  version: string;
  cwd: string;
  invoke: (channel: IpcChannel, payload: Record<string, unknown>) => Promise<unknown>;
  onOrchEvent: (cb: (e: OrchestratorEvent) => void) => () => void;
}

export async function runCli(host: CliHost, argv: string[]): Promise<number> {
  const flags = parseCliFlags(argv);
  const [verb, ...rest] = flags.rest;
  if (!verb || verb === "help" || verb === "--help" || verb === "-h") {
    writeOut(helpText(host.version), false);
    return 0;
  }
  if (verb === "version" || verb === "--version" || verb === "-V") {
    writeOut(flags.json ? JSON.stringify({ version: host.version }) : host.version, flags.json);
    return 0;
  }
  const root = flags.root ?? host.cwd;
  await host.invoke("workspace:open", { root });
  if (verb === "ask") {
    const text = rest.join(" ").trim();
    if (!text) throw new Error("usage: rlm ask [--root dir] [--yes] [--json] <prompt>");
    return ask(host, text, flags.json, flags.yes);
  }
  if (verb === "chat") {
    if (rest[0] && isIpcChannel(`chat:${rest[0]}` as IpcChannel)) {
      return call(host, `chat:${rest[0]}` as IpcChannel, rest.slice(1), flags.json);
    }
    if (rest.length) return ask(host, rest.join(" ").trim(), flags.json, flags.yes);
    return interactive(host, flags.yes);
  }
  if (verb === "call") {
    const ch = rest[0];
    if (!ch || !isIpcChannel(ch)) throw new Error(`usage: rlm call <channel> [--field value|json]\nchannels:\n${ipcChannelNames().join("\n")}`);
    return call(host, ch, rest.slice(1), flags.json);
  }
  if (isIpcChannel(verb)) return call(host, verb, rest, flags.json);
  throw new Error(`unknown command ${verb}. Run rlm help.`);
}

async function call(host: CliHost, channel: IpcChannel, args: string[], json: boolean): Promise<number> {
  const parsed = IpcSchemas[channel].parse(payloadFromArgs(IpcSchemas[channel], args));
  const value = await host.invoke(channel, parsed as Record<string, unknown>);
  if (value !== undefined && value !== null) writeOut(typeof value === "string" && !json ? value : JSON.stringify(value, null, json ? 2 : 0), true);
  return 0;
}

async function ask(host: CliHost, text: string, json: boolean, yes: boolean): Promise<number> {
  const created = (await host.invoke("chat:create", { title: text.slice(0, 60) })) as { id: string };
  const { turnId } = (await host.invoke("chat:send", { chatId: created.id, text, editorContext: {} })) as { turnId: string };
  const result = await waitTurn(host, created.id, turnId, yes);
  if (json) writeOut(JSON.stringify({ chatId: created.id, turnId, ...result }, null, 2), true);
  else if (result.finalText) writeOut(result.finalText, false);
  else if (result.error) {
    writeErr(result.error);
    return 1;
  }
  return result.error ? 1 : 0;
}

async function interactive(host: CliHost, yes: boolean): Promise<number> {
  const created = (await host.invoke("chat:create", { title: "CLI" })) as { id: string };
  writeErr(`chat ${created.id}  (empty line or /quit to exit; /call <channel> … for any IDE command)`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  const question = (q: string) => new Promise<string>((resolve) => rl.question(q, resolve));
  try {
    for (;;) {
      const line = (await question("> ")).trim();
      if (!line || line === "/quit" || line === "/exit") break;
      if (line.startsWith("/call ")) {
        const parts = line.slice(6).trim().split(/\s+/);
        const ch = parts[0];
        if (!ch || !isIpcChannel(ch)) {
          writeErr(`unknown channel. ${ipcChannelNames().join(", ")}`);
          continue;
        }
        try {
          await call(host, ch, parts.slice(1), true);
        } catch (e) {
          writeErr(e instanceof Error ? e.message : String(e));
        }
        continue;
      }
      if (line.startsWith("/")) {
        writeErr("commands: /call <channel> …  /quit");
        continue;
      }
      const { turnId } = (await host.invoke("chat:send", { chatId: created.id, text: line, editorContext: {} })) as { turnId: string };
      const result = await waitTurn(host, created.id, turnId, yes);
      if (result.finalText) writeOut(result.finalText, false);
      if (result.error) writeErr(result.error);
    }
  } finally {
    rl.close();
  }
  return 0;
}

function waitTurn(host: CliHost, chatId: string, turnId: string, yes: boolean): Promise<{ finalText: string; error: string | null }> {
  return new Promise((resolve, reject) => {
    const off = host.onOrchEvent((e) => {
      if (e.kind !== "turn-event") return;
      const ev = e.ev as TurnEvent;
      if (ev.turnId !== turnId) return;
      void onEvent(host, chatId, ev, yes).catch(reject);
      if (TERMINAL_EVENT_TYPES.has(ev.type)) {
        off();
        if (ev.type === "turn_done") resolve({ finalText: ev.finalText, error: null });
        else if (ev.type === "turn_error") resolve({ finalText: "", error: ev.message });
        else if (ev.type === "turn_cancelled") resolve({ finalText: ev.partialText, error: null });
      }
    });
  });
}

async function onEvent(host: CliHost, chatId: string, ev: TurnEvent, yes: boolean): Promise<void> {
  switch (ev.type) {
    case "text_delta":
    case "thinking_delta":
    case "subagent_delta":
      if (process.stderr.isTTY) process.stderr.write(ev.text);
      return;
    case "generation":
    case "cell_draft":
    case "model_switch":
    case "compaction":
    case "memory_recalled":
    case "context_usage":
    case "turn_started":
    case "cell_output":
    case "approval_resolved":
    case "subagent_started":
    case "subagent_done":
    case "pending_edit":
    case "plan_answered":
    case "plan_saved":
    case "plan_todo":
    case "plan_run":
    case "debug_resumed":
    case "turn_done":
    case "turn_error":
    case "turn_cancelled":
      return;
    case "status":
    case "code_cell":
    case "cell_done":
    case "tool_call":
    case "tool_result": {
      const line = cliActivity(ev);
      if (line) writeErr(line);
      return;
    }
    case "approval_request": {
      const approved = yes || (await confirm(`approve ${ev.call.toolId}? [y/N] `));
      await host.invoke("chat:approve", { approvalId: ev.approvalId, approved, remember: "once" });
      return;
    }
    case "plan_question": {
      const answers = ev.questions.map((q) => ({ questionId: q.id, optionIds: yes && q.options[0] ? [q.options[0].id] : [], text: yes ? "continue" : undefined }));
      await host.invoke("chat:answer", { chatId, questionId: ev.questionId, answers });
      return;
    }
    case "debug_wait": {
      await host.invoke("chat:debugContinue", { chatId, waitId: ev.waitId, outcome: yes ? "reproduced" : "skipped" });
      return;
    }
    default: {
      const _x: never = ev;
      return _x;
    }
  }
}

function confirm(q: string): Promise<boolean> {
  if (!process.stdin.isTTY) return Promise.resolve(false);
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  return new Promise((resolve) => {
    rl.question(q, (a) => {
      rl.close();
      resolve(/^[yY]/.test(a.trim()));
    });
  });
}

function helpText(version: string): string {
  const channels = ipcChannelNames()
    .map((c) => `  rlm ${c} [--field value]`)
    .join("\n");
  return `RLM IDE CLI ${version}

The CLI is the same IDE without a window. Every desktop command is a channel
from the IPC contract (no extra wiring). Provider keys come from the IDE
profile (safeStorage) or RLM_API_KEY + RLM_API_PROVIDER. Settings come from
the same settings.json; RLM_SETTINGS_JSON may patch them.

  rlm ask [--root dir] [--yes] [--json] <prompt>
  rlm chat [--root dir] [--yes]
  rlm call <channel> [--field value | '{json}']
  rlm version
  rlm help

Channels:
${channels}

Environment: RLM_USER_DATA, RLM_OPEN_WORKSPACE, RLM_SETTINGS_JSON,
RLM_API_KEY, RLM_API_PROVIDER, RLM_PYTHON.`;
}

function writeOut(s: string, json: boolean): void {
  process.stdout.write(s.endsWith("\n") ? s : `${s}\n`);
  void json;
}

function writeErr(s: string): void {
  process.stderr.write(s.endsWith("\n") ? s : `${s}\n`);
}
