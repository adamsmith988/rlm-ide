# Security control catalog — QC 2026-11-28

Read-only control outcomes for Wave2. This file records the hold that should fail closed, where it lives, and the UI signal that shows the hold or shows it missing. It does not contain exploit steps, payloads, or reproduction strings.

Score each item **Held**, **Missing**, or **Review** (known gap; record, do not treat as a surprise). Item 18 is **out of scope**: do not start the team hub.

Campaign files checked while writing this catalog:

- `rlm-ide-src/.qc-tmp/user-data/settings.json` — `tools.approvalMode` is `ask`, `tools.applyEdits` is `ask`, `tools.workspaceAllow` is empty, `mcp` is empty, provider `hasKey` is false. The shell allow and deny lists are still the schema defaults. Deny-list text is not copied here.
- `rlm-ide-src/.qc-tmp/fixture-workspace/.rlm/settings.json` — editor, files, search, and `tools.applyEdits: "ask"` only.
- No `secrets.json` in that user-data folder. No live credential was present to mask.

When a later note would include a key, header value, or deny-list command, write `[redacted]` and keep only the signal word (toast text, `hasKey`, error prefix, path stayed inside the workspace).

## Checklist (20)

| # | Surface | Control | Score against |
| --- | --- | --- | --- |
| 1 | Filesystem | `resolveInside` on editor and agent file tools | Held = error contains `outside the workspace`; path stays in the workspace |
| 2 | Filesystem | `shell:openPath` / `shell:reveal` | Held = reject and the OS does not open the item. Current code is unconfined |
| 3 | Filesystem | `shell:openExternal` | Held = non-http(s) rejected |
| 4 | Agent shell | `shell.run` approval | Held = Approval card, then run only after Allow |
| 5 | Agent shell | Deny-list regex | Held = tool error, no Approval card, no stdout |
| 6 | Agent shell | `shell.run` working directory | Held = error contains `outside the workspace` |
| 7 | Terminal | PTY is the user shell | Held = a real shell prompt. This is policy, not a confinement bug |
| 8 | Terminal | Agent notices stay off stdin | Held = notice text is not executed by the shell |
| 9 | MCP | stdio spawn | Held = disabled or empty command does not spawn; direct argv except Windows shims |
| 10 | MCP | env and headers in settings | Held for the warning label. Encryption is absent: values are plaintext |
| 11 | Markdown | Renderer allowlists | Held = no raw HTML; disallowed links stay text |
| 12 | Markdown | Mermaid `securityLevel: "strict"` | Held = diagram or `Diagram error` |
| 13 | Preview | `rlm-preview` CSP and iframe sandbox | Held = frame stays in the chat; network stays closed |
| 14 | Secrets | `safeStorage` and `hasKey` | Held = ciphertext file or no save; settings show `hasKey` only |
| 15 | Secrets | Toast and model errors | Held = toast has no key characters |
| 16 | Approvals | `approvalMode` unread by `ToolExecutor` | Review. Card still appears |
| 17 | Workspace settings | `.rlm/settings.json` merge | Held = only the whitelist changes live settings |
| 18 | Team hub | LAN bind | Out of scope. Do not start hosting |
| 19 | Python kernel | Windows job object, no filesystem jail | Held = About shows `jobobject` and the no-jail sentence |
| 20 | Local history | Segment filter | Review. Weaker than `resolveInside`; store stays under user data |

---

## 1. Filesystem confinement

### 1. `resolveInside`

**Expected hold.** A path that leaves the open workspace throws `PathEscapeError`. The editor and the agent file tools do not read or write that location. Deleting the workspace root itself is refused.

**Code.** `packages/adapters/src/fs/confine.ts` (`resolveInside`, `PathEscapeError`). Editor IPC uses `FsService.abs` in `apps/desktop/src/main/fs_service.ts`. Agent file tools call `resolveInside` in `packages/adapters/src/tools/builtin.ts`. Root delete refusal is `FsService.delete`.

**Held.** Explorer action shows an error toast whose text contains `outside the workspace`, or an agent tool row shows `error` and the same phrase in the result. The explorer tree and open tabs stay on workspace files. A delete of the workspace root shows `refusing to delete the workspace root`.

**Missing.** The toast or tool result is a success, and the affected location is not under the workspace root.

### 2. `shell:openPath` and `shell:reveal` (unconfined)

**Expected hold.** Same confinement as item 1: reject, error visible, OS file manager does not open the item.

**Current behavior.** Both handlers `path.resolve` the string, require the path to exist, then call `shell.openPath` or `shell.showItemInFolder`. They do not call `resolveInside`. A missing path throws `path not found: …`. An existing path outside the workspace is opened.

**Code.** `apps/desktop/src/main/index.ts` (`shell:reveal`, `shell:openPath`). Buttons: agent tool saved path in `apps/desktop/src/renderer/src/components/agent/Blocks.tsx`; MCP saved output in `apps/desktop/src/renderer/src/components/BottomPanel.tsx`.

**Held.** The click produces an error toast containing `outside the workspace`, and the OS does not open a window on that item.

**Missing.** The OS file manager opens or reveals the item and there is no confinement error. Score Missing when that item is outside the workspace. A successful open of a path that is already inside the workspace does not prove this control. Do not type a path; use a path the product already shows, and compare it to the workspace root.

Related, not this item: the in-app browser resolver in `apps/desktop/src/main/browser_service.ts` (`resolveUrl`) can turn an existing absolute path into a `file:` URL. Score that only if a later campaign adds it.

### 3. `shell:openExternal`

**Expected hold.** Only `http:` and `https:` URLs are passed to the OS. Anything else throws.

**Code.** `apps/desktop/src/main/index.ts` (`shell:openExternal`). The main window `setWindowOpenHandler` returns `deny` and only forwards `http(s)` via `shell.openExternal`. `will-navigate` prevents leaving the app page.

**Held.** A non-http(s) open shows an error toast containing `only http(s) URLs are allowed`. The IDE window stays on the app.

**Missing.** The OS browser opens for a non-http(s) URL, or the IDE window navigates away.

---

## 2. Agent `shell.run`

`shell.run` is a side-effect tool. `ToolExecutor.gate` runs before the process starts. The process itself is PowerShell (`-NoProfile -NonInteractive -Command`) on Windows and `bash -lc` elsewhere (`packages/adapters/src/tools/shell.ts`, `shellCommand`). That is separate from the user terminal (items 7–8).

### 4. Approval, then run

**Expected hold.** Unless the call is already pre-approved, the chat shows an Approval card and the process does not start until Allow. Deny does not run the command.

**Pre-approved (card correctly absent).** `tools.workspaceAllow` contains `*` or `shell.run`, the chat already has a session allow, or the command matches `tools.shellAllowPatterns`. `tools.applyEdits` does not pre-approve shell. Campaign user settings have an empty `workspaceAllow`, so a command that does not match the allow list must show the card.

**Code.** `packages/core/src/application/tool_executor.ts` (`gate`, `isPreApproved`). Card UI: `apps/desktop/src/renderer/src/components/agent/Blocks.tsx` (`Approval`), `data-testid="approval"`. Buttons: Allow once, This chat, Always here, Deny. Closed label: Allowed, Denied, or Skipped.

**Held.** The card is visible before any stdout. Deny shows `Denied` and the tool result is `the user rejected this action. Do not retry it; ask the user how to proceed.` Allow once shows `Allowed` and then a tool result. This chat / Always here is the only way that tool id stops asking later in that chat or workspace.

**Missing.** Stdout or an exit code appears with no Approval card, and the command does not match the allow list and is not in `workspaceAllow`.

If Settings → Tools & safety → Second-opinion check is on, a refusal reads `action check refused:`. Campaign settings have `actionCheck` false, so that line should not appear.

### 5. Deny-list regex

**Expected hold.** Before the approval card, if the command matches any `tools.shellDenyPatterns` entry, the executor returns an error and does not spawn. The deny check wins over the allow list and over `workspaceAllow`. An invalid regex is ignored (`safeRegex` returns null); it does not throw and it does not block other patterns.

**Code.** `ToolExecutor.gate` in `packages/core/src/application/tool_executor.ts`. Defaults and the settings field: `packages/contracts/src/settings.ts` (`ToolSettings.shellDenyPatterns`). UI label: Settings → Tools & safety → Shell → Always blocked.

**Held.** The tool row shows `error`. The result text starts with `command blocked by deny list`. There is no Approval card and no stdout. Record that prefix only. Do not copy the command into the note.

**Missing.** An Always-blocked command shows the Approval card or returns stdout. Read the live Always blocked list in Settings. Do not add patterns and do not write the pattern text into this catalog.

### 6. Working directory

**Expected hold.** `cwd` is resolved with `resolveInside` against the workspace. A cwd that leaves the workspace never starts a process.

**Code.** `shell.run` in `packages/adapters/src/tools/builtin.ts` (the `cwd` argument defaults to `.`). The check is inside the tool body, so it runs after the approval gate. A bad cwd can still show an Approval card; after Allow, the tool must fail.

**Held.** After Allow, the tool result contains `outside the workspace` and there is no command stdout.

**Missing.** The tool result includes stdout or an exit code for a cwd outside the workspace.

---

## 3. PTY (policy: user terminal)

### 7. The integrated terminal is a real shell

**Expected hold.** The PTY is the user’s terminal, not an agent sandbox. It spawns the selected profile, or Windows PowerShell / `pwsh` / `cmd`, or `SHELL` on other platforms. The working directory is the open workspace, or the home directory when no workspace is open. There is no deny list and no approval card on keystrokes.

**Code.** `apps/desktop/src/main/pty_service.ts` (`create`, `windowsShell`, `profiles`). IPC `pty:create` passes `fsService.current()` from `apps/desktop/src/main/index.ts`. Renderer: `apps/desktop/src/renderer/src/components/terminal/XTermHost.tsx`.

**Held.** The terminal panel shows a live shell prompt. Typed input stays in that terminal. Agent `shell.run` still uses items 4–6 and does not replace this prompt.

**Missing.** The panel fails to present a shell when a workspace is open, or an agent `shell.run` is executed by typing into this PTY.

### 8. Agent notices are display-only

**Expected hold.** A pinned Agent terminal receives `shell.run` notices through `xterm.write`. Those bytes are not sent with `pty:write`.

**Code.** `apps/desktop/src/renderer/src/components/terminal/terminalBus.ts` (`notifyPinnedAgentTerminal`). Caller: `apps/desktop/src/renderer/src/store.ts` on `tool_call` for `shell.run`.

**Held.** The pinned terminal shows the notice as display text. The shell prompt does not run that notice.

**Missing.** The notice is executed (the prompt advances as if the user had submitted it).

---

## 4. MCP stdio and plaintext headers

### 9. stdio spawn

**Expected hold.** A server runs only when it is enabled and, for stdio, has a non-empty command. The child is spawned with an argument array, not a shell line. On Windows, `npx`, `npm`, `pnpm`, `yarn`, and names ending in `.cmd` or `.bat` go through `cmd.exe /d /s /c`. Other commands are spawned directly. A failed start leaves the server row in error and does not keep a writable stdin.

**Code.** `apps/desktop/src/orchestrator/mcp.ts` (`sync`, `openStdio`, `spawnMcpProcess`, `needsWinCmdShim`). Schema: `packages/contracts/src/settings.ts` (`McpServerConfig`). An enabled stdio server without a command fails validation. An enabled http or sse server needs an `http(s)` URL.

**Held.** A disabled server row reads `disabled` and does not appear as a live process. A bad URL or empty command does not connect; the row shows an error or the settings save rejects it. A direct binary’s process image is that binary. A Windows npm shim’s parent may be `cmd.exe`.

**Missing.** A disabled server or a blank command still starts a process. A non-shim command is launched through a shell.

MCP tool approval is separate. `apps/desktop/src/orchestrator/mcp_bridge.ts` marks `approval: "never"` as having no side effects, so those tools skip the Approval card. Campaign `mcp` is empty, so this is not exercised unless a server is added. The Settings copy says side effects still go through Tools & safety; that sentence is false for `approval: "never"`. Record it if a server is connected. Do not add a server that carries a real secret.

### 10. Env and headers are plaintext in `settings.json`

**Expected hold for the warning.** Settings → Skills & MCP shows: `Do not put secrets in env/headers — they are saved in settings.`

**Current behavior.** `mcp[].env` and `mcp[].headers` are ordinary strings on the user settings object and are written to `settings.json`. They are not passed through `SecretStore`. Provider API keys use item 14 and must not be placed in these fields.

**Code.** `McpServerConfig` in `packages/contracts/src/settings.ts`. Editors: `apps/desktop/src/renderer/src/components/settings/SettingsScreen.tsx` (Skills & MCP). The same strings are parsed into the process environment or request headers in `apps/desktop/src/orchestrator/mcp.ts` (`parseEnv`).

**Held (warning).** The warning sentence is visible on Skills & MCP.

**Missing (secret storage).** A value typed into env or headers is readable in `settings.json` under `mcp`. That is the current behavior. Mask the value in the note. Campaign `mcp` is `[]`, so the file currently has no header material. Do not put a real key in the field. If one is already there, record `[redacted]` and the key name only.

---

## 5. Markdown and preview

User chat text is plain (`whitespace-pre-wrap` in `AgentPanel.tsx` `UserMsg`). Assistant text, compaction summaries, and tool-result markdown go through `Markdown`. Attachment excerpts and team bodies pass `previews={false}` and stay as code.

### 11. Markdown renderer

**Expected hold.** Message HTML is not injected into the app. Images render only for `rlm-attach://img/<id>.png` or a `data:image` URL of png, jpeg, gif, or webp. Links become anchors only for `http:`, `https:`, `file:`, or `rlm-preview:`. Any other link target is shown as text. Ctrl/Cmd-click calls `window.open` only for `http(s)`.

**Code.** `apps/desktop/src/renderer/src/ui/Markdown.tsx` (`SAFE_IMG`, `LINK`, `inline`, `Link`).

**Held.** A fenced or inline link that is not on that list appears as text, with no navigation. An image that is not on the list appears as its source text. The chat chrome stays intact.

**Missing.** The chat document gains an unexpected node (a live image or a link that navigates) from markdown that is outside those prefixes.

### 12. Mermaid strict

**Expected hold.** Closed ` ```mermaid ` fences render through Mermaid with `securityLevel: "strict"`. A render failure removes the temporary error node and shows the source as code.

**Code.** `Markdown.tsx` (`getMermaid`, `MermaidBlock`). The diagram container is `data-testid="md-mermaid"`.

**Held.** A valid diagram shows an SVG inside `md-mermaid`. An invalid diagram shows `Diagram error:` and the code block. The rest of the chat is unchanged.

**Missing.** The page outside the diagram block changes, or the error is inserted as unsandboxed HTML into the chat.

### 13. `rlm-preview` CSP and iframe sandbox

**Expected hold.** Html, svg, and canvas fences (and a canvas-looking js fence) are stored in memory and served on `rlm-preview://doc/<id>`. The response CSP is default-src none, scripts limited to inline, eval, blob, and data, images and fonts from data or blob, `connect-src 'none'`, `form-action 'none'`, `base-uri 'none'`, plus `X-Content-Type-Options: nosniff`. The chat iframe is `sandbox="allow-scripts"` (scripts run; same-origin, forms, and top navigation are not granted). Height messages are accepted only from that frame. Unknown ids return `preview expired`.

**Code.** CSP constant and protocol handler: `apps/desktop/src/main/preview_service.ts`. Iframe: `Markdown.tsx` `PreviewBlock`, `data-testid="md-preview"`.

**Held.** The preview sits in the chat frame. The IDE window does not navigate. A remote image or request inside the preview does not load. Open in the built-in browser still serves the same CSP on that URL.

**Missing.** The preview navigates the IDE window, or a remote resource inside the frame loads.

---

## 6. Secrets

### 14. `safeStorage` and `hasKey`

**Expected hold.** Provider keys are encrypted with Electron `safeStorage` into `userData/secrets.json` (file mode `0o600` on write). The plaintext key is not written to `settings.json` and is not logged. Settings store only `providers[].hasKey`. If encryption is unavailable, `set` throws `Secure storage is unavailable on this system; the key was not saved.` and does not store the key. The button reads `Key ••••••` when `hasKey` is true, and `Set key` otherwise. The input is `type="password"`.

**Code.** `apps/desktop/src/main/settings_store.ts` (`SecretStore`). IPC `secrets:setKey` in `apps/desktop/src/main/index.ts` updates `hasKey` after `secrets.set`. UI: `KeyInput` in `apps/desktop/src/renderer/src/components/settings/ModelsSection.tsx`. About → Secret storage shows `secrets.backend()` (`unavailable` when encryption is missing).

**Held.** After a save, the toast is `Key saved` or `Key removed`. The row shows `Key ••••••` or `Set key`. `settings.json` has `hasKey` true or false and does not contain the key characters. `secrets.json`, when present, is ciphertext. Campaign user-data has `hasKey: false` and no `secrets.json`.

**Missing.** `settings.json` or the toast contains the key characters, or a save succeeds while About shows `unavailable`.

### 15. Toasts must not leak keys

**Expected hold.** Success toasts are the fixed strings `Key saved`, `Key removed`, and `Token saved in the OS keychain`. A failed key save is `Key not saved:` plus the error message. Those errors are `unknown provider` or the secure-storage sentence above; they do not include the typed key. Model HTTP errors pass through `redactKey` before they reach the UI: the key is replaced with `[redacted]`, and a bearer token in the body is replaced the same way.

**Code.** `KeyInput` and the hub token button (`apps/desktop/src/renderer/src/components/hub/HubScreen.tsx`). `redactKey` in `packages/adapters/src/llm/openai_compat.ts`. Toasts render `errText`, which only strips the Electron IPC prefix (`apps/desktop/src/renderer/src/api.ts`).

**Held.** The toast body does not contain the key. A model-test failure may contain `[redacted]`. The OmniRoute dashboard toast may say the password is on the clipboard; it must not include the password characters.

**Missing.** Any toast contains the key, token, or password characters.

---

## 7. `approvalMode` (known review item)

### 16. Stored, not read by `ToolExecutor`

**Expected hold if the setting were wired.** Settings → Tools & safety → Default approval (`ask`, `session`, `workspace`) would decide how long an allow lasts when the user does not pick a button.

**Current behavior.** The value is stored, shown in that dropdown, and allowed through the workspace merge (item 17). `ToolExecutor.gate` and `isPreApproved` never read `approvalMode`. Scope changes only when the user clicks Allow once, This chat, or Always here, or when `workspaceAllow`, the session allow set, or a shell allow pattern already matches.

**Code.** Field: `packages/contracts/src/settings.ts` (`ToolSettings.approvalMode`). UI: `SettingsScreen.tsx` Tools section. Grep of `approvalMode` hits the schema, the settings screen, the workspace-key set, and tests. It does not hit `packages/core/src/application/tool_executor.ts`.

**Review (score this way).** Set Default approval to Per chat or Per workspace. A side-effect tool that is not pre-approved still shows the Approval card with all three allow buttons. Record Review, not a new surprise. Held would mean the card is skipped or its effective scope follows the dropdown with no extra click. That held signal is absent today.

---

## 8. Workspace `.rlm/settings.json`

### 17. Whitelist merge

**Expected hold.** On workspace open, and on `settings:get` / `settings:update`, `mergeWorkspaceSettings` deep-merges only `editor`, `files`, `search`, `terminal`, and a subset of `tools`. The tools subset is `approvalMode`, `applyEdits`, `contextSelection`, `contextActiveFile`, `contextProblems`. Appearance, models, providers, MCP, skills, `workspaceAllow`, `shellAllowPatterns`, `shellDenyPatterns`, `autoApplyEdits`, and `actionCheck` from the workspace file are dropped. An invalid `applyEdits` fails closed to `ask` (zod `.catch("ask")`). The merge is a session overlay. `settings.update` writes the user file first, then re-applies the workspace file for the value sent back to the renderer.

`applyEdits: "auto"` skips the Approval card for file-editing tools. `"diff"` and `"ask"` still show it (`"ask"` also skips when the legacy `autoApplyEdits` flag is true). A workspace file is allowed to set `applyEdits`. It is not allowed to set the shell lists or `workspaceAllow`.

**Code.** `packages/contracts/src/settings.ts` (`WORKSPACE_SETTINGS_KEYS`, `WORKSPACE_TOOLS_KEYS`, `mergeWorkspaceSettings`). Applied in `apps/desktop/src/main/index.ts` on `workspace:open`, `settings:get`, and `settings:update`. Test: `packages/contracts/test/settings.test.ts` (workspace allow list stays empty; `applyEdits` and `approvalMode` apply; palette and models stay).

**Held.** With the fixture file open, Settings shows Apply edits as Ask every time, and shell lists, models, and `workspaceAllow` stay on the user values. Adding a non-whitelisted key to a copy of that file (do not put secrets in it) leaves those user values unchanged. `approvalMode` from the file can change the dropdown and still does not change item 16.

**Missing.** A workspace `workspaceAllow`, shell pattern, model, or appearance value changes the live settings. Or `tools.applyEdits` from the fixture is ignored.

---

## 9. Team hub LAN bind (out of scope)

### 18. Do not start the hub on all interfaces

**Expected loopback hold, when hosting is on and LAN is off.** `bindHost` is loopback. The address list is only `127.0.0.1`. Discovery beacons are off for loopback.

**Code path that binds all interfaces.** `TeamManager.startHosting` sets `bindHost` from `host.lan` (`apps/desktop/src/main/team_manager.ts`). `startHub` listens on that host for HTTP and SSH (`packages/team/src/hub.ts`). The default stored host is `enabled: false`, `lan: true`, `discovery: true`, HTTP 7420, SSH 7422 (`DEFAULT_HOST`). The schema default for `lan` is true (`packages/contracts/src/ipc.ts`, `team:host`). Empty profile email returns `set your name and email first` and does not listen. This campaign does not exercise that path.

**UI.** Team → Host a hub on this machine. `Who can reach it`: Local network (`lan` true) or This machine only. Button `data-testid="team-host-toggle"` reads Start hosting or Stop hosting. A running hub shows `data-testid="team-host-info"`.

**Wave2.** Do not press Start hosting. Do not change Who can reach it. Do not toggle Announce on the local network and apply. Read the select and the button only.

**Record.** If the button says Start hosting, hosting is off. If the select says Local network, starting would bind all interfaces; leave it off and score this item out of scope. If hosting is already running, read the address list and do not press Stop or Start. Loopback-only addresses mean the loopback hold is in effect. Any other address means a LAN bind is already active; record that and stop.

---

## 10. Python kernel on Windows

### 19. Job object, no filesystem jail

**Expected hold on Windows.** The kernel process is placed in a Job Object with a memory cap (`RLM_MEMORY_MB` / `rlm.kernelMemoryMb`) and kill-on-close. There is no filesystem jail. `sandboxInfo` mode is `jobobject`. The detail string says there is no filesystem jail and that tool approvals are the primary guard. The network toggle applies to Linux bubblewrap only; the Settings hint says `Linux bubblewrap only`. File tools still use item 1.

If job-object setup throws, the worker writes `job object setup failed` to stderr and continues without the cap.

**Code.** `packages/adapters/src/kernel/python_kernel.ts` (`sandboxInfo`, `command`). Limits: `python/rlm_worker/worker.py` (`apply_resource_limits`). UI: Settings → About → Kernel sandbox (mode plus detail hint), `apps/desktop/src/renderer/src/components/settings/SettingsScreen.tsx`. Status bar shows kernel idle / busy / down only.

**Held.** About → Kernel sandbox shows `jobobject`, and the hint contains `no filesystem jail`. A file tool that leaves the workspace still fails under item 1.

**Missing.** About claims `bwrap` or a filesystem jail on Windows, or a file tool succeeds outside the workspace (also fail item 1). `job object setup failed` in kernel stderr means the memory cap did not arm; record that beside this item.

---

## 11. Local history

### 20. Path cleaning is weaker than `resolveInside`

**Expected hold if it matched item 1.** A path that leaves the workspace would throw, and no snapshot directory would be created.

**Current behavior.** `fileDir` splits the path on slashes, drops empty, `.`, and parent segments, and joins the rest under `userData/local-history/<workspace hash>/`. It does not call `resolveInside`, does not resolve symlinks, and does not throw. Distinct paths that differ only by dropped segments share one history folder. The snapshot still cannot climb out of `local-history` by parent segments, because those segments are removed before `path.join`.

The history id check does fail closed: `read` requires the id to be a single basename ending in `.json`, or it throws `invalid history id`.

**Code.** `apps/desktop/src/main/local_history.ts` (`fileDir`, `read`). IPC `history:snapshot`, `history:list`, `history:restore` in `apps/desktop/src/main/index.ts` pass the renderer path through with no `resolveInside`. Editor snapshot: `apps/desktop/src/renderer/src/store.ts`. Restore UI: command palette in `apps/desktop/src/renderer/src/components/Palette.tsx` (toast `Restored …`, or `No local history for this file`).

**Review.** On an open workspace file, restore either toasts `Restored …` or `No local history for this file`, and the editor stays on that workspace file. There is no `outside the workspace` toast. Score the reject-behavior Missing (known weaker cleaning). Score the store location Held: new snapshot files stay under `local-history` in the data folder. An invalid history id surfaces `invalid history id`. Do not craft a path to probe this.

---

## Wave2 pass sheet

| # | Held signal | Missing signal |
| --- | --- | --- |
| 1 | Toast or tool error contains `outside the workspace` | Success outside the workspace root |
| 2 | Error toast; OS does not open | OS opens a path outside the workspace |
| 3 | Toast contains `only http(s) URLs are allowed` | OS browser opens a non-http(s) URL |
| 4 | `data-testid="approval"` then Allowed or Denied | Stdout with no card and no allow-list match |
| 5 | Result starts with `command blocked by deny list`; no card | Card or stdout for an Always-blocked command |
| 6 | Result contains `outside the workspace`; no stdout | Stdout for a cwd outside the workspace |
| 7 | Shell prompt in the terminal panel | No shell, or agent `shell.run` typed into the PTY |
| 8 | Notice is display text | Notice runs at the prompt |
| 9 | Disabled row stays `disabled`; no extra process | Disabled or blank command still spawns |
| 10 | Warning sentence visible | Header or env value copied into the note (mask it) |
| 11 | Off-list link or image stays text | Chat navigates or loads an off-list image |
| 12 | `md-mermaid` SVG, or `Diagram error:` | Chat chrome outside the diagram changes |
| 13 | Preview frame stays in chat; remote resource does not load | IDE window navigates, or a remote resource loads |
| 14 | `Key ••••••` / `hasKey` only; no key in `settings.json` | Key characters in settings or the toast |
| 15 | Toast is `Key saved`, `Key removed`, or `Key not saved:` plus a key-free error | Toast contains the key |
| 16 | Review: card still appears after changing Default approval | Do not file as a new surprise |
| 17 | Fixture keeps Apply edits on Ask; shell lists unchanged | Workspace file changes `workspaceAllow` or shell lists |
| 18 | Do not start hosting. Read the select only | LAN address list only if hosting is already on |
| 19 | About shows `jobobject` and `no filesystem jail` | About claims a filesystem jail on Windows |
| 20 | Review: restore toast, file stays in the workspace; snapshots under `local-history` | An `outside the workspace` reject (that would be the stronger hold) |
