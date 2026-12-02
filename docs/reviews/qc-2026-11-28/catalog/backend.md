# Backend IPC catalog — main + orchestrator

Read-only map of renderer actions to Electron main and the orchestrator utility process. Source of truth for channel names and Zod payloads is `packages/contracts/src/ipc.ts` (`IpcSchemas`). Dispatch is a single `ipcMain.handle("rpc")` in `apps/desktop/src/main/index.ts`.

**Channel families in this catalog: 9** (workspace/fs, pty, settings/secrets, chat/agent, git, browser, team, hub, shell). Other invoke channels on the same pipe are listed in the appendix and are not extra families.

## Pipe

| Step | What the renderer sees |
| --- | --- |
| Preload | `window.rlm.invoke(channel, payload)` → `ipcRenderer.invoke("rpc", channel, payload)`. |
| Unknown name | Throw `unknown channel ${channel}` before Zod. |
| Zod | `IpcSchemas[channel].parse(payload ?? {})`. Failure rejects the invoke. `errText` in `apps/desktop/src/renderer/src/api.ts` strips the Electron prefix `Error invoking remote method 'rpc':`. The remaining text is the `Error.message` (Zod issues are that message). |
| Main `handle` | Throws become the same rejected invoke. Return value is the resolve value. `undefined` from a `void` handler resolves as `null` only on the orchestrator side; main returns the handler value as-is (`undefined` stays an empty resolve). |
| Orchestrator | `ORCH_CHANNELS` are `orch.call` → utilityProcess `{kind:"call"}`. Child replies `{ok:false, error}` and main rejects with `new Error(error)`. Child down: `orchestrator not running` or `orchestrator exited (code)`. Unknown method: `unknown method ${name}`. |
| Push (not invoke) | `turn:event`, `task:board`, `status`, `settings`, `fs:changed`, `pty:data`, `pty:exit`, `browser:state`, `team:state`, `team:event`, `hub:state`, `omniroute:state`, `models:progress`, `window:close-ask`. |

Fire-and-forget `ipcMain.on` (no Zod, no result): `editor:state` (posted to the orchestrator as editor context), `browser:bounds` (ignored unless x/y/width/height are finite numbers), `window:minimize`, `window:maximize` (toggle), `window:close` (asks the renderer via `window:close-ask`), `window:close-ok`, `window:set-zoom` (clamped 0.5–3).

`app:info` also asks the orchestrator for `kernel:sandbox` and, if that call fails, returns `{mode:"none", detail:"unknown"}`.

## Approval mode vs applyEdits

Settings UI (`SettingsScreen` Tools): `tools.approvalMode` is `ask | session | workspace` (“Ask every time / Per chat / Per workspace”). `tools.applyEdits` is `ask | diff | auto`. Both are in `ToolSettings` and both are on the workspace whitelist (`WORKSPACE_TOOLS_KEYS`), so `.rlm/settings.json` may override them for the session view.

`ToolExecutor.isPreApproved` (`packages/core/src/application/tool_executor.ts`) **never reads `approvalMode`**. Nothing else in core or main reads it either. The dropdown is stored and returned by `settings:get` / `settings:update`, and that is the end of its effect.

What actually decides a side-effecting tool call, in order:

1. `shell.run` matching `tools.shellDenyPatterns` → tool result error `command blocked by deny list: …` (no card).
2. `tools.actionCheck` → summarizer prompt; anything other than `VERDICT: YES` → `action check refused: …`. This runs even when the call would otherwise be pre-approved.
3. Pre-approved (skip the card) when any of these hold:
   - tool `editsFiles` and `applyEdits === "auto"`;
   - tool `editsFiles` and `applyEdits === "ask"` **and** legacy `autoApplyEdits === true`;
   - `workspaceAllow` contains `*` or that tool id;
   - this chat already remembered that tool id (`remember: "session"`);
   - `shell.run` matches `shellAllowPatterns`.
4. Otherwise an `approval_request` turn event. The card in `Blocks.tsx` sends `chat:approve` with `remember` `once` (Allow once), `session` (This chat), or `workspace` (Always here). Deny sends `approved: false` (remember stays `once`). Session remember is in-memory on `ToolExecutor` for that `chatId`. Workspace remember appends the tool id to `tools.workspaceAllow` via a settings patch. The settings dropdown does not choose this remember value.

`applyEdits` modes as executed:

| Mode | Executor behavior |
| --- | --- |
| `auto` | File-editing tools (`editsFiles`: `fs.write_file`, `fs.edit_file`) skip the card. Other side effects still follow deny / action check / allow lists / the card. |
| `ask` | File edits ask, unless legacy `autoApplyEdits` is still true (see below) or an allow list hits. |
| `diff` | Same gate as `ask`. There is no separate “show diff then write” branch. A preview JSON is attached to the card for any `editsFiles` tool that implements `preview`, for both `ask` and `diff`, and only when the call is not pre-approved. The UI copy “Show diff first” does not change control flow relative to “Ask every time”. |

Legacy flag: v5 migration copies `autoApplyEdits: true` into `applyEdits: "auto"` when `applyEdits` is missing, and leaves `autoApplyEdits` in the file. The settings UI no longer writes `autoApplyEdits`. A later patch that sets `applyEdits` back to `"ask"` does not clear the boolean, and the second `isPreApproved` clause still auto-applies file edits. Setting `applyEdits` to `"diff"` does **not** hit that clause (`applyEdits === "ask"` is required), so `"diff"` asks even when the legacy flag is true.

Tool failures are not invoke errors. They are `tool_result` events `{ok:false, error, result:null, durationMs}` and the model sees the error string. File tools throw `PathEscapeError` (`path '…' is outside the workspace`) from `resolveInside` (`packages/adapters/src/fs/confine.ts`): realpath of the workspace root, reject `..`, reject symlinks whose real path leaves the root. `shell.run` resolves `cwd` the same way, then spawns PowerShell (`powershell.exe -Command`) or `/bin/bash -lc` with that cwd. The command string itself is not jailed; confinement of the working directory is not confinement of what the command does. Python cells: `app:info.sandbox` / `kernel:sandbox` — Windows job object (kill-on-close + memory cap, no filesystem jail), Linux bubblewrap when `bwrap` works (writable project, optional `--unshare-net` from `rlm.sandboxNoNetwork`), otherwise `mode:"none"`.

Workspace settings vs what the executor reads: `workspace:open` merges `.rlm/settings.json` with `mergeWorkspaceSettings` (only `editor`, `files`, `search`, `terminal`, and the tools keys above) and pushes **that merge** to the orchestrator. `settings:get` returns the same merge. `settings:update` writes the **user** file, returns the merge to the caller, but `SettingsStore.onChange` then pushes and broadcasts the **user** settings with no workspace overlay. The next settings write or cross-window file reload drops `.rlm/settings.json` overrides from both the orchestrator (`ToolExecutor` settings closure) and the renderer `settings` event until the folder is opened again.

## 1. Workspace / fs

UI: Welcome / palette / `store.openWorkspace` and `pickFolder`; Explorer tree, create, rename, delete; editor open and save; Search panel; command palette file list and local history; composer `@` file list; git diff reads file contents.

Confinement: `FsService.abs` calls `resolveInside(workspaceRoot, p)`. No open folder → `no workspace open` on path ops. `listFiles` / `search` with no root return `[]`. `delete` refuses a path that resolves to the root (`refusing to delete the workspace root`). Search and list walks skip ignored dirs (search exclude preset: `default` = `node_modules`, `dist`, `.git`; `hideRlm` also `.rlm`). Watcher emits `fs:changed` `{path}` (debounced, ignored dirs dropped). `workspace:open` also takes a folder lock (`FolderLocks`); a second window gets `… is already open in another RLM IDE window (process N)`.

| Channel | Zod (abbrev.) | Success | Failure visible to renderer | UI |
| --- | --- | --- | --- | --- |
| `workspace:open` | `{root: string min 1}` | `{root, name}` canonical folder | `not a folder: …`; lock error; orchestrator `workspace:set` errors | `store.openWorkspace` |
| `fs:readDir` | `{path}` | `DirEntry[]` `{name, path, kind}` sorted dirs first; `.git` hidden; paths workspace-relative | no workspace; escape; `ENOENT` / `ENOTDIR` message | Explorer |
| `fs:readFile` | `{path}` | `{content, binary, size}`; binary or >20MB → `{content:"", binary:true, size}` | no workspace; escape; `ENOENT` | Editor, git diff, composer mention |
| `fs:writeFile` | `{path, content}` | `undefined` (mkdir parents) | no workspace; escape; `EACCES` etc. | Save tab, palette history restore (writes restored text) |
| `fs:create` | `{path, kind: file\|dir}` | `undefined`; file uses `wx` | `EEXIST` if file exists; escape | Explorer new file/folder |
| `fs:rename` | `{from, to}` | `undefined` | escape on either path; `ENOENT` | Explorer rename |
| `fs:delete` | `{path}` | `undefined` (`rm` recursive) | root refusal; escape; `ENOENT` | Explorer delete |
| `fs:search` | query min 1; maxResults 1–2000 default 300; case/whole/regex booleans; `excludePreset` default\|hideRlm | `SearchHit[]` `{path, line, text}` capped; files >2MB and binaries skipped | invalid regex → `[]` (not a throw); no workspace → `[]` | Search panel |
| `fs:replaceInFiles` | `edits` max 5000 of `{path, line>0, from, to}` | `number` of files written | escape throws; missing file skipped; line out of range skipped; `from` not on the line → **whole line replaced by `to`** | Search replace / replace all |
| `fs:listFiles` | `limit` 1–50000 default 20000 | `string[]` relative paths | no workspace → `[]` | Palette, composer, browser file list |
| `history:snapshot` | `{path min 1, content}` | snapshot id string, or `null` if no workspace or content >256KB | rare fs errors under userData | After successful save (errors swallowed in the store) |
| `history:list` | `{path}` | `{id, ts, bytes}[]` newest first, max 50 kept; no workspace or no dir → `[]` | — | Palette local history |
| `history:restore` | `{path, id}` | previous file **text** (does not write the workspace file) | `no workspace`; `invalid history id` (id must be the basename and end in `.json`); `corrupt history entry`; `ENOENT` | Palette restore, then `fs:writeFile` |

History files live under userData `local-history/<sha1(root)>/…`. `..` and empty segments are stripped from the relative key. That is not `resolveInside`; the bytes never leave userData. Restore still only returns text.

`dialog:openFolder` (appendix) feeds `workspace:open`. Cancel → `null`.

## 2. PTY

UI: `TerminalPanel` / `XTermHost`. Data and exit are pushes `pty:data` `{id, data}` and `pty:exit` `{id, code}`, not invoke results.

Confinement: **none after spawn.** `pty:create` cwd is the open workspace, or the user home directory when no folder is open. The shell is a real PTY (`node-pty`): Windows profile list is PowerShell, optional `pwsh`, and `cmd`; other platforms use `SHELL` or `/bin/bash`. Unknown `profileId` falls through to that default. Write, resize, and kill on an unknown id are silent no-ops (resolved, no error).

| Channel | Zod | Success | Failure | UI |
| --- | --- | --- | --- | --- |
| `pty:profiles` | `{}` | `{id, label, path}[]` of shells that exist | — | Terminal picker, settings terminal section |
| `pty:create` | `cols`, `rows` positive ints; optional `profileId` max 120 | session id `ptyN` | node-pty spawn error message (missing shell, bad cwd) | New terminal |
| `pty:write` | `{id, data}` | `undefined` | unknown id ignored | Keystrokes |
| `pty:resize` | `{id, cols, rows}` | `undefined` | unknown id ignored | Fit |
| `pty:kill` | `{id}` | `undefined` | unknown id ignored | Close terminal, profile switch |

Quit calls `killAll`.

## 3. Settings / secrets

UI: `store.loadSettings` / `updateSettings`; settings screen; provider keys in Models section; hub role picker also `settings:update`.

| Channel | Zod | Success | Failure | UI |
| --- | --- | --- | --- | --- |
| `settings:get` | `{}` | full `Settings`. With a folder and a parseable `.rlm/settings.json`, workspace whitelist merged on top | unreadable/invalid workspace file → user settings only (no throw) | Boot, after open folder |
| `settings:update` | `{patch: record unknown}` | `Settings` after `Settings.parse`. Same workspace re-merge as get, **returned to the caller** | Zod from `Settings.parse` if the patch makes the document invalid. `onChange` then broadcasts **unmerged** user settings on `settings` (see cross-cutting note) | Every settings control |
| `secrets:setKey` | `{providerId min 1, key}` | `true`. Key stored as `provider:${id}` via `safeStorage`, never in settings.json. Empty key deletes it and sets `hasKey: false` | `unknown provider` if the id is not an `openai_compat` provider **and** the key is non-empty. Empty key for an unknown id returns `true` and writes nothing. `Secure storage is unavailable on this system; the key was not saved.` | Provider key fields |

`app:info.secretsBackend` is `unavailable`, an OS backend name, or `os`. Orchestrator receives keys only through the main→child `settings` message (`secrets.all()`), not through an invoke.

Models and OmniRoute are invoked from the settings UI but are not this family. See the appendix. A follower window (not the first process) may still edit settings; hub downloads and installs are what `primaryOnly` blocks.

## 4. Chat / agent

UI: chats panel, agent composer, approval cards, task card, pinned facts, memory screen, diff accept/revert, MCP bottom panel, skills list in settings. All of these channels are in `ORCH_CHANNELS` except where noted. Turn progress is `turn:event`, not the `chat:send` return. `chat:send` returns `{turnId}` as soon as the turn row is inserted. Later failure is `turn_error` `{message}` (message status `error`) or `turn_cancelled` (status `cancelled`). A second send in a busy chat throws `A turn is already running in this chat. Stop it first.` Stop aborts the signal; in-flight approvals resolve as denied with `skipped: true`.

Chat scope: list/create bind to the open workspace root. `rename` / `delete` / `messages` / `export` / `send` throw `chat not found`, `This chat no longer exists.`, or `That chat belongs to another project (…). Open that folder to use it.`

| Channel | Zod | Success | Failure the renderer shows | UI |
| --- | --- | --- | --- | --- |
| `chat:list` | `{}` | `ChatSummary[]` for this folder | orchestrator down | After open, refresh |
| `chat:create` | `title` default `New chat` | `ChatSummary` | — | New chat, first send |
| `chat:rename` | `{chatId, title}` | `undefined` | wrong project / missing chat | Chats panel |
| `chat:delete` | `{chatId}` | `undefined` | same | Chats panel |
| `chat:messages` | `{chatId}` | `StoredMessage[]`. Finished turns are text only (events omitted). A running turn replays at most the last 200 buffered events | same; store toasts `Could not load chat: …` | Select chat |
| `chat:export` | `{chatId min 1}` | `{title, markdown, backup}` backup is a JSON string | same | Agent panel export |
| `chat:send` | `{chatId, text min 1, editorContext, toolGroups?}` | `{turnId}` | busy chat; missing chat; wrong project. Store toasts `Could not send: …` and returns false | Composer |
| `chat:stop` | `{turnId}` | `boolean` (whether a live turn was aborted) | — | Stop |
| `chat:subscribe` | `{turnId, lastSeq default -1}` | `TurnEvent[]` replay after `lastSeq` | — | Reattach to a running turn |
| `chat:activeTurn` | `{chatId}` | turn id or null | — | Select chat |
| `chat:approve` | `{approvalId, approved, remember default once}` | `true` if a card was waiting; **`false` if the id is already gone (no throw)**. The card only clears `busy` on throw, so a stale id leaves the buttons disabled | orchestrator errors only | Allow once / this chat / always here / deny |
| `chat:feedback` | `{messageId, value up\|down\|none}` | repo write; message id has a trailing `:a` stripped | errors swallowed in the panel | Thumbs |
| `chat:checkpoint` | `{chatId}` | `{summary, throughIdx}` or null | — | (no current panel caller found) |
| `task:board` | `{chatId}` | `TaskBoardView` or null. Live updates also push `task:board` | — | Task card load |
| `task:cancelWakeup` | `{chatId}` | `undefined` | — | Cancel wake-up |
| `pinned:list` / `upsert` / `delete` | chat id; upsert `{kind goal\|constraint\|decision, text min 1, id?}` | fact or list | — | Pinned card. First user message also seeds a goal inside the turn |
| `memory:list` | `query` default `""` | `MemoryFactView[]` for user + this project | — | Memory screen |
| `memory:add` | `{text, category default preference, about user\|project}` | new fact id. `about:project` with no root is stored as user | — | Add fact |
| `memory:update` | `{id, text}` | updated fact | — | Edit |
| `memory:delete` | `{id}` | — | — | Delete |
| `memory:forgetAll` | `{}` | `true`, or `false` if no workspace. Deletes this project's long-term and short-term rows only | — | Clear project memory |
| `memory:export` | `{}` | JSON string | — | Export |
| `memory:import` | `{json}` | count added. `JSON.parse` throw is the invoke error | invalid JSON message | Import |
| `memory:stats` | `{}` | `{facts, chats, collections}` | — | (schema only; screen uses list) |
| `edits:list` | `{}` | pending edits for the root, or `[]` | — | — |
| `edits:resolve` | `{editId, accept}` | `true`. Accept marks `applied` and does not rewrite the file (the tool already wrote it). Reject writes `before` back, or deletes the file if `before` was empty and the file is still exactly `after` | `edit not found`; `no workspace`; `` `${path} changed since this edit; revert it manually` ``; escape on revert | Editor diff accept/revert |
| `skills:list` | `{}` | skill rows from `SkillHub` | — | Settings skills, composer |
| `mcp:status` | `{}` | server status list | — | Bottom panel refresh |
| `mcp:activity` / `clearActivity` | `{}` | log / `true` | — | MCP output |
| `mcp:refresh` | `{}` | status after re-sync of `settings.mcp` | sync error message | Bottom panel |
| `mcp:outputDir` | `{}` | `<workspace>/.rlm/mcp-output` or null | — | Reveal artifacts |

`editor:state` (no schema) is pushed from the renderer and becomes the orchestrator's editor snapshot for `editor.get_context` / diagnostics tools. It is not validated.

Agent file/shell/git tools are not IPC channels. They run inside the turn. Builtin fs/move/delete/grep and `shell.run` cwd use `resolveInside`. `fs.delete` of the workspace root is refused in the tool the same way as the IPC service. `git.commit` / `git.checkout` tools are separate from the Git panel channels below; they still pass the approval gate (`sideEffects: true`). `mcp.call` is a side-effecting tool; its normalized result is what the turn sees (images saved via host request `mcp-save-image`, not raw base64).

Settings MCP buttons in `McpSection.tsx` call `mcp:state`, `mcp:connect`, `mcp:restart`, `mcp:disconnect`, `mcp:remove`, `mcp:add`, `mcp:refreshCatalog`, `mcp:install`, `plugins:mcp:installPlugin`, `plugins:mcp:updatePlugin`. **None of these names are in `IpcSchemas`.** The invoke fails with `unknown channel …` before any handler. The live MCP controls are `mcp:status` and `mcp:refresh`, plus editing `settings.mcp` through `settings:update`.

## 5. Git

UI: status bar `git:info`, Git panel, Explorer decorations, palette has no direct `git:*` (push/pull there are `team:git`).

All git commands are `spawnSync` / team `runGit` with `cwd` = workspace root. They do **not** call `resolveInside`. `git:show` interpolates the path into `HEAD:./${rel}` after turning backslashes into slashes. `git:commit` passes `paths` to `git add --` (or `git add -A` when `paths` is empty, which is what the panel sends). A pathspec such as `../…` is git's pathspec, not a confined relative path. `git:checkout` is the tight one: branch must match `^[\w./-]+$` (max 200) before it is an argv.

No git binary or a non-repo: info/status/branches/show **do not throw**. They return empty.

| Channel | Zod | Success | Failure | UI |
| --- | --- | --- | --- | --- |
| `git:info` | `{}` | `{branch, dirty}`. No root or git failure → `{branch:null, dirty:0}` | — | Status bar |
| `git:status` | `{}` | `{path, code}[]` porcelain v1. Failure or no root → `[]` | — | Git panel, explorer |
| `git:show` | `{path}` | HEAD file text, or `""` (no root, not in HEAD, git error) | — | Diff “before” |
| `git:branches` | `{}` | `{name, current, upstream, ahead, behind}[]`. Failure → `[]` | — | Branch menu |
| `git:checkout` | `{branch, create default false}` | `true` | Zod on bad branch name; `no workspace` via `needWorkspace` (`open a folder first`); `git checkout failed` or git stderr | Switch / create branch |
| `git:commit` | `{message min 1, paths default []}` | commit stdout. If `user.email` is unset, uses team profile name/email as `-c` for this commit only | `no workspace`; `git add failed` + stderr; `git commit failed` + stderr or stdout (empty message, nothing staged, etc.) | Commit button (`paths: []` → `git add -A`) |

Push, pull, and fetch on the Git panel are `team:git`, not `git:*`. See team.

## 6. Browser

UI: `BrowserPanel`, `store.openInBrowser`. State also pushes `browser:state`. Bounds are `browser:bounds` (fire-and-forget). Agent browser tools are host requests `browser:<op>` from the orchestrator, not these channels; they share `BrowserService`.

`navigate` / `resolveUrl`: `http(s)`, `file:`, `rlm-preview:`, `about:` pass through. A workspace-relative path that exists becomes a `file:` URL via `path.resolve` + `startsWith` (weaker than `resolveInside`: no realpath/symlink check). An absolute path that exists is also allowed. `localhost` gets `http://`. Other host-shaped strings get `https://`. Anything else is a DuckDuckGo query. Load failures other than `ERR_ABORTED` are stored on `BrowserState.error` and the invoke still **resolves** with state. Commands that only drive the webContents do not throw when no page is open (they no-op). Screenshot and pick throw.

| Channel | Zod | Success | Failure | UI |
| --- | --- | --- | --- | --- |
| `browser:navigate` | `{url min 1}` | `BrowserState` | rare throw; navigation errors usually `state.error` | Address bar, open-in-browser |
| `browser:command` | `cmd` back\|forward\|reload\|stop\|devtools\|close\|external\|cancelPick | `BrowserState`. `external` opens the current URL only if it is `http(s)` | — | Toolbar |
| `browser:state` | `{}` | `BrowserState` | — | — |
| `browser:tab` | `action` new\|close\|select; optional id, url | `BrowserState`. Bad id → current state | — | Tabs |
| `browser:console` | `{}` | `BrowserConsoleLine[]` of the active tab | — | — |
| `browser:screenshot` | `{}` | `{url, file, width, height, pageUrl, title}` | `the browser has no page open` | Attach screenshot |
| `browser:pick` | `{}` | element ref or null if cancelled | `open a page first` | Attach element |

`preview:create` (appendix) returns `rlm-preview://doc/<id>` for markdown HTML/SVG/canvas previews (source max 5_000_000 chars). Those URLs are loaded by this browser.

## 7. Team

UI: Team screen, project view, bug dialog, Git panel push/pull/fetch, palette push/pull. State pushes `team:state`. Live hub events push `team:event` `{connId, type, data}`. Hosting starts only in the first window; a later window sets `hostError` to `hosted by the first RLM IDE window on this computer` and does not bind ports.

| Channel | Zod | Success | Failure | UI |
| --- | --- | --- | --- | --- |
| `team:state` | `{}` | `TeamStateView` | — | Team boot |
| `team:profile` | `{name max 100, email max 200}` | state | `enter your name and a valid email…` (non-empty name and a single-@ address) | Profile save |
| `team:host` | enabled, name, lan, ports 0–65535, discovery | state. Bind failures are **not** thrown; they land on `hostError` (`set your name and email first`, or the listen error) | — | Host toggle |
| `team:connect` | transport `http` url, `ssh` host/port, or `jump` host/port/username/hub | state | `set your name and email first`; `enter an invite code or an access token`; `the hub did not return an access token`; connection errors | Join |
| `team:disconnect` / `reconnect` | `{connId}` | state | reconnect: unknown connection message from `conn()` | Row actions |
| `team:call` | method GET\|POST\|PATCH\|DELETE, path max 2000, optional body | hub JSON | `bad hub path` unless path matches `/api/…` and has no `..`; `unknown team connection`; hub HTTP error string | `teamStore` API helper |
| `team:workspaceProject` | `{}` | `{connId, group, project, remote}` or null (no folder, no matching remote) | — | Git panel, share, bugs |
| `team:git` | `op` push\|pull\|fetch; optional branch | combined stdout+stderr. No hub remote → `origin` with the user's own git credentials. Branch defaults to HEAD | `open a folder first`; `cleanGitError` of git stderr (push refspec uses `HEAD:refs/heads/${branch}`) | Git panel, palette |
| `team:clone` | conn, group, project, parent | destination path | `${dest} already exists`; git stderr | Project view |
| `team:share` | conn, group, name, optional description | `{group, project}` | git init/commit/push stderr; `open a folder first` | Share this folder |
| `team:reportBug` | title, severity, optional conn/group/project/file/line/logs… | hub issue payload `{number, assignee, routedBy}` as the UI types it | `pick the hub project this bug belongs to` when conn/group/project cannot be resolved | Bug dialog |

`team:clone` parent is a folder the user picked (`dialog:openFolder`). It is not passed through `resolveInside`. `team:call` is the confinement boundary for hub HTTP: only `/api/…` paths.

## 8. Hub

UI: `HubScreen`. State pushes `hub:state`. `hub:state` invoke returns `hub.view()` for a fresh read.

Follower windows (not the first process): `primaryOnly` throws `` `${what} are managed by the first RLM IDE window that was opened. Use that window for this.` `` for downloads, job control, delete model, deploy, start/stop/remove deployment, and runtime install. **Exceptions:** `hub:tools` action `probe`, and `hub:deployment` action `test`, run in every window. Lookup, targets, token, and log read are also unrestricted.

| Channel | Zod | Success | Failure | UI |
| --- | --- | --- | --- | --- |
| `hub:state` | `{}` | `HubStateView` | — | Screen load (also the push) |
| `hub:lookup` | repo max 300, revision max 200 | lookup record from `HubService` | service error message (bad repo, network) | Search |
| `hub:download` | repo, revision, `files` 1–20000 strings | job started (service return) | primary-only; service errors | Download |
| `hub:job` | id, action pause\|resume\|cancel\|remove | service return | primary-only; unknown job | Job buttons |
| `hub:deleteModel` | `{modelId}` | service return | primary-only | Delete on disk |
| `hub:targets` | `{modelId}` | deploy targets | service error | Deploy form |
| `hub:deploy` | `HubDeployRequest` (target llamacpp\|transformers\|onnx, source, quant, kind chat\|embed, device cpu\|cuda\|gpu, …) | deployment record | primary-only; Zod on the payload; service error | Deploy |
| `hub:deployment` | id, action start\|stop\|remove\|test | service return | primary-only except `test` | Row actions |
| `hub:tools` | action probe\|setupPython\|installPackages\|installLlamaCpp\|downloadLlamaCpp; packages regex `^[A-Za-z0-9_.\-\[\],<>=!~ ]+$` max 50; backend cpu\|cuda\|gpu\|auto; env main\|onnx | service return | primary-only except `probe`; Zod on package strings | Runtime install |
| `hub:setToken` | token max 500 | service return (empty token clears) | — | Token field. Stored via secrets, not settings.json |
| `hub:log` | `{id}` | log text | missing id message from the service | Log view |

## 9. Shell

UI: MCP artifact Open/Reveal, agent image Open/Reveal, terminal link opener. These are OS integrations, **not** the agent `shell.run` tool (that tool is inside a turn; see chat/agent).

No workspace confinement. `path.resolve` then `existsSync`. Any existing path on the machine can be revealed or opened.

| Channel | Zod | Success | Failure | UI |
| --- | --- | --- | --- | --- |
| `shell:reveal` | path 1–4000 | `true` (`shell.showItemInFolder`) | `path not found: ${resolved}` | Reveal buttons. MCP output dir falls back to the parent path |
| `shell:openPath` | path 1–4000 | `true` | `path not found: …`; or the string Electron's `shell.openPath` returns | Open buttons |
| `shell:openExternal` | url 1–4000 | `true` | `only http(s) URLs are allowed` (case-insensitive `^https?://`) | Terminal OSC links. Browser “external” does not use this channel; it calls `shell.openExternal` inside `BrowserService` for an `http(s)` page URL only |

`window.setWindowOpenHandler` also sends `http(s)` to the OS browser and denies in-app `window.open`. `will-navigate` blocks leaving the dev server or `file:` origin.

## Appendix — same pipe, not one of the nine

| Channel | Handler | Success | Failure | UI |
| --- | --- | --- | --- | --- |
| `app:info` | main + `kernel:sandbox` | `{version, platform, userDataDir, sandbox, secretsBackend}` | sandbox call failure becomes `{mode:"none", detail:"unknown"}` | Settings about |
| `app:takeAutoOpen` | main | folder string once (`RLM_OPEN_WORKSPACE` or argv), then `null` | — | Boot |
| `app:newWindow` | main | `true` (spawn is detached; spawn errors are only logged) | — | New window |
| `dialog:openFolder` | main | path or `null` if canceled | dialog errors | Open folder |
| `dialog:openFiles` | main | up to 8 files, each ≤8MB: image data URLs or text sliced to 80k; binaries become `(binary file, not inlined)`; oversized files skipped. No window → `[]` | — | Composer attach |
| `models:status` | main | `LocalModelStatus[]` | — | Welcome, models settings |
| `models:install` | main | `"started"` or `"already downloading"`. Progress is `models:progress`, including `{done:true, error}` | `unknown model ${id}` | Install |
| `models:import` | main | `true` | `unknown model`; import error | Import from folder (`dialog:openFolder` as `sourceDir`, not confined) |
| `models:detect` / `models:test` | orchestrator | detect: limits object (may patch `contextLength`). test: `{ok, detail}` or throw | `unknown model`; `embedder unavailable`; timeout `no complete reply within …` | Test / detect buttons |
| `omniroute:*` | `OmniRouteService` | state, catalog, connect/disconnect, probe, setup, install, start/stop/restart. `dashboard` → `{copied}` and opens the dashboard URL; password copied from secret `omniroute:dashboard` if present | service error strings. Follower windows do not own the process (`follower: !primary`) | Free models section |
| `preview:create` | main | `rlm-preview://doc/<uuid>` | — | Markdown preview |

`inference:*` is a separate preload (`inference.ts`) for the hidden model window, not `IpcSchemas`.
