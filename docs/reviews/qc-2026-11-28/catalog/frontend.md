# Frontend architecture catalog — QC 2026-11-28

Read-only inventory of the Electron renderer shell. No UI was clicked. Sources are the files under `apps/desktop/src/renderer` as of this pass.

| | |
|---|---|
| Entry | `src/App.tsx` mounts the shell; `src/main.tsx` boots React |
| Store | Zustand `useApp` in `src/store.ts`; team Zustand `useTeam` in `components/team/teamStore.ts` |
| IPC | `src/api.ts` — `call(channel, payload)` is `window.rlm.invoke`; `errText` strips the Electron `rpc` wrapper |
| Web stand-in | `src/web-mock.ts` assigns `window.rlm` |
| Toasts | `toast(text, tone?)` in the store; `Toasts` renders the last 4. Info auto-dismisses in 3.5s, error in 7s. Error tone is `"error"`; default is info |

**Silent-catch count (the pattern asked for): 10.**

That is every `.catch(() => [])` or `.catch(() => undefined)` in the renderer, including `TeamScreen.tsx:524` which is `.catch(() => [] as Notice[])`.

**Broader silent `.catch` count: 25.**

Those 25 handlers never call `toast` / `errText`. They return `[]`, `undefined`, `null`, `{}`, or an empty UI fallback (`setX([])`, empty map, `{ content: "" }`, `{ projects: [] }`). The other `.catch` sites in the renderer do toast, except `renderer/inference/main.ts:49`, which posts a worker error and is outside the shell. Two more failures are empty `catch` blocks (`store.ts:505`, `SearchPanel.tsx:236`) and are not part of the 25.

---

## Shell

`App` blocks on a blank `bg-bg` div until `loadSettings()` settles (`finally`, so a rejected settings load still marks the shell ready). It then calls `app:takeAutoOpen` and, when that returns a root, `openWorkspace`.

Layout after ready:

1. `TitleBar` always.
2. No workspace and activity is not a full screen (`memory` / `settings` / `team` / `hub`) → `Welcome`.
3. Full screen → that screen only, plus the activity bar (left or right from `settings.appearance.activityBarSide`).
4. Workspace → activity bar, optional sidebar (`explorer` | `search` | `git` | `chats`), `EditorArea`, optional bottom `BottomPanel`, optional `BrowserPanel`, optional `AgentPanel`.
5. `StatusBar` always. `Palette` when `palette` is set. `BugDialog` when `useTeam.bugDraft` is set. `Toasts` always.

Startup panels: `bottom: false`, `agent: false` (comment in the store: opening PTY or hydrating a large chat on boot has OOMed the renderer).

Subscriptions registered once:

| Bridge | Store effect |
|---|---|
| `onTurnEvent` | `onTurnEvent` — appends to `messages`, may set `context`, append `agentLog`, force `bottom` + `bottomTab` to `output` (code cell) or `mcp` (`mcp.call`) |
| `onTaskBoard` | `boards[chatId]` |
| `onStatus` | `status` (includes inference) |
| `onSettings` | `settings` + `applyAppearance` |
| `onFsChanged` | debounce 250ms, bump `treeVersion`, `refreshGit` |
| `wireTeam` | team events; notification → toast `"${title}: ${body}"` |
| `watchSystemTheme` | re-applies appearance when color scheme is `system` |
| `window.onCloseAsk` | `confirm` if dirty file tabs, then `window.closeOk()` |
| `useBrowserSync` | `onBrowserState` → `browserState`; an agent-driven browser also sets `browser: true` |

Editor context is pushed, not invoked: debounced 300ms `api.pushEditorState({ activeFile, selection, openFiles, dirty })`. Auto-save reads `settings.files.autoSave`: `afterDelay` uses `autoSaveDelayMs` (default 1000); `onFocusChange` saves on window blur; `onWindowChange` also saves when `document.visibilityState === "hidden"`.

Resize handles (`Resizable`, `ResizableV`) are local React state. Widths are not stored and not sent over IPC. Sidebar 180–520 (initial 264), bottom 100–600 (initial 220), browser 340–1200 (initial 560), agent 320–760 (initial 420).

---

## Store slices (`useApp`)

| Slice | Drives |
|---|---|
| `settings` | Appearance, editor chrome, search options, terminal profile, skills/MCP editors, model pickers, auto-save, window zoom |
| `workspace` | Welcome vs workbench; activity items that need a folder; explorer root; terminal cwd hint |
| `activity` | Sidebar panel or full screen |
| `sidebar`, `bottom`, `agent`, `browser` | Those regions mounted or not |
| `bottomTab` | `terminal` \| `problems` \| `output` \| `mcp` |
| `tabs`, `activeTab`, `split`, `activeSecondary` | Editor groups. Tab `kind`: `file` \| `diff` \| `settings` \| `memory` |
| `selection`, `cursorLine` | Composer context chips; bug dialog prefill; editor-state push |
| `diagnostics` | Problems panel; bug dialog error prefill. Written from Monaco markers, not IPC |
| `chats`, `chatId`, `messages`, `context` | Chats sidebar and agent transcript |
| `boards` | `TaskCard` |
| `status` | Status bar kernel / memory / local inference |
| `git` | `{ branch, dirty }` from `git:info` only. Status bar and activity badge. Not the file list |
| `palette` | `null` \| `"files"` \| `"commands"` |
| `toasts` | `Toasts` |
| `treeVersion` | Explorer reload, git reload, explorer git decorations |
| `browserState` | Browser chrome. Native page is drawn by main over a bounds box |
| `attachments` | Composer chips. `attach` also forces `agent: true` and focuses `#composer` |
| `agentLog` | Bottom AGENT tab (`RunInspector` / `AgentLogPanel`) |

Team store (`useTeam`): `state` (`team:state`), `view` (home / inbox / group / project), `tick` (refetch bump), `unread` (activity-bar badge), `bugDraft` (dialog). `hub()` is `call("team:call", { connId, method, path, body })`.

Actions that toast on failure via `errText`: `openInBrowser`, `openWorkspace`, `pickFolder`, `newWindow`, `openFile`, `saveTab`, `selectChat` (`Could not load chat: …`), `sendMessage` (`Could not send: …`, returns `false` so the composer keeps the draft).

Actions with no toast on failure: `loadSettings`, `updateSettings`, `refreshChats`, `newChat`, `stopTurn`. `refreshGit` swallows every error (`catch { /* not a repo */ }`, `store.ts:505`). `loadBoard` swallows with `null` (`store.ts:498`). `saveTab` toasts the write failure, then fire-and-forgets `history:snapshot` with an empty catch (`store.ts:344`).

---

## IPC client

```ts
call<T>(channel, payload = {}): Promise<T>
errText(e): string  // Error.message, then strip /^Error invoking remote method 'rpc': (Error: )?/
```

`call` does not catch. Every silent failure below is a caller choice. A resolved `null` (the web mock default) is not a rejection, so `.catch` does not run and the UI treats `null` as success data.

---

## Shortcuts

Global listener: `App.tsx:78–100`. `ctrlKey || metaKey` required. No alt guard, no `repeat` guard, no editable-target guard, no `stopPropagation`. A match calls `preventDefault`. Cheat-sheet copy in the empty editor and title bar says “Ctrl” even when the handler also accepts Cmd.

| Combo | Behavior | Notes |
|---|---|---|
| Ctrl/Cmd+O | `pickFolder()` | Shift+O is not bound (falls through, no preventDefault). Cancel (`dialog:openFolder` → `null`) is silent. Error toasts |
| Ctrl/Cmd+P | `palette: "files"` | Works with no workspace; file list stays empty and the palette says “Open a folder first” |
| Ctrl/Cmd+Shift+P | `palette: "commands"` | Checked before plain P |
| Ctrl/Cmd+S | `saveTab(activeTab)` | Only if `activeTab` is set; otherwise the combo is ignored. No success toast. Write error toasts. History snapshot failure is silent. Also fires while focus is in Monaco, the composer, or any input |
| Ctrl/Cmd+B | toggle `sidebar` | State flips even on Welcome / full screens, where the sidebar is not mounted |
| Ctrl/Cmd+J | toggle `bottom` | Shift is not excluded, so Ctrl+Shift+J does the same |
| Ctrl/Cmd+`` ` `` | toggle `bottom` | Same flag as J. Shift is not excluded |
| Ctrl/Cmd+L | `agent: true`, focus `#composer` after 30ms | Opens only. It does not toggle closed. Title-bar agent button does toggle |
| Ctrl/Cmd+Shift+N | `newChat()` | No toast on success. No catch: `chat:create` failure is an unhandled rejection. Plain Ctrl+N is not bound |
| Ctrl/Cmd+, | `activity: "settings"` | Shift is not excluded |

Local keys (not the global map):

| Surface | Keys |
|---|---|
| Palette | Esc close; Up/Down move; Enter run. Backdrop click closes. Input `>` prefix switches to commands |
| Composer | Enter send (Shift+Enter newline). `@` file menu and `/` or `+` menu: Up/Down, Enter/Tab, Esc. Paste of an image attaches it |
| Terminal panel | Ctrl/Cmd+F opens find, only when the event target is inside `[data-testid=terminal-panel]`. Find: Enter next, Esc close. Rename: Enter commit, Esc cancel |
| Explorer | Rename and new-entry: Enter commits, Esc cancels. Middle-click is not used here |
| Editor tabs | Middle-click closes. Right-click while split moves the tab to the other group. Close of a dirty tab `confirm`s |
| Git new branch | Enter creates, Esc cancels |
| Browser URL | Enter navigates (form submit). Esc restores the displayed URL and blurs |
| Settings fields | Enter commits numeric / text drafts. Esc closes the font menu |
| Agent sub-composer | Enter submits |
| Pinned card | Enter blurs (saves); new pin Enter saves, Esc cancels |
| Chats rename | Enter saves `chat:rename`, Esc cancels. No catch |

---

## Surfaces

### Title bar

- **Store:** `workspace`, `sidebar`, `bottom`, `agent`, `browser`; actions `pickFolder`, `newWindow`, `set`.
- **IPC:** `pickFolder` → `dialog:openFolder`, then `workspace:open` or `app:newWindow`. `newWindow()` with no root → `app:newWindow`. Minimize / maximize / close are `api.window.*`, not `invoke`.
- **Feedback:** Open-folder and new-window errors toast `errText`. New window success toasts `Opening …`. Folder cancel is silent. Close asks the main process; dirty files get a `confirm`, then `closeOk`.
- **Controls:** Open folder, New window, Toggle sidebar, Toggle panel, Toggle browser, Toggle agent, Minimize, Maximize, Close. Center pill sets `palette: "files"` (workspace only).

### Activity bar

- **Store:** `activity`, `sidebar`, `workspace`, `git.dirty`. Team `unread`.
- **IPC:** none on click.
- **Feedback:** none. Git badge is `git.dirty` from `git:info`, which can disagree with the file count in `GitPanel`.
- **Controls:** Explorer, Search, Source control, Chats (hidden until a workspace). Team hub (unread badge), Models hub, Memory, Settings. Re-clicking the active workspace panel toggles the sidebar. Re-clicking a full screen does not leave it. Switching activity forces `sidebar: true`.

### Status bar

- **Store:** `status`, `git`, `workspace`, `settings` (agent model + provider kind), `tabs`, `activeTab`.
- **IPC:** none.
- **Feedback:** none.
- **Controls:** Branch button → activity `git` + sidebar (only when `git.branch` is set). Agent-model button → settings. Memory button → memory. Kernel is a label, not a button.

### Welcome

- **Store:** `settings.recentWorkspaces`, `openWorkspace`, `pickFolder`, `set`.
- **IPC:** `models:status` once. Rejection handler is `() => undefined` (`Welcome.tsx:12`) — missing models card simply stays hidden.
- **Feedback:** Open folder / recent folder use store actions (toast only on thrown IPC). Navigation buttons only change `activity`.
- **Controls:** Open folder, Team hub, Models hub, Settings, up to 6 recent folders, “Open the Model Manager” when the agent provider is `local_onnx` and a built-in model is not installed.

### Explorer

- **Store:** `workspace`, `treeVersion`, `settings.appearance.showGitDecorations`, `settings.editor.openEditors`, `tabs` / `activeTab` / `activeSecondary`, `openFile`, `focusTab`, `closeTab`, `toast`.
- **IPC:** `git:status`, `fs:readDir`, `fs:rename`, `fs:delete`, `fs:create`. Open file → `fs:readFile` via `openFile`.
- **Feedback:** Rename, delete, create toast `errText` on throw, then bump `treeVersion`. Create of a file also `openFile`s it. Delete and dirty-tab close use `confirm`. Copy path writes the clipboard with no toast. `git:status` failure clears decorations (`Explorer.tsx:20`). `fs:readDir` failure shows an empty directory (`Explorer.tsx:116`, rejection handler, not `.catch`).
- **Controls:** New file, New folder, Refresh (bumps `treeVersion` only). Row click expands a dir or opens a file. Context menu: New file, New folder (dirs), Rename, Copy path, Delete.

### Search

- **Store:** `openFile`, `toast`, `updateSettings`, `settings.search`, `treeVersion`.
- **IPC:** `fs:search` (debounced 250ms, min query length 2, `maxResults: 500`), `fs:replaceInFiles`, `fs:readFile` to refresh clean open tabs.
- **Feedback:** Search and replace errors toast `errText`. Replace success toasts `Updated N file(s)` after a `confirm`. Options persist through `settings:update` with no toast (and `updateSettings` has no catch). `refreshOpenTabs` ignores read failures (`SearchPanel.tsx:236`, empty `catch`).
- **Controls:** Query, expand replace, Match case, Whole word, Regex, exclude preset (`default` | `hideRlm`), Replace (selected hit), All. A hit opens the file at that line and selects it for replace.

### Git

- **Store:** `git` (`branch` / `dirty` from `git:info`), `treeVersion`, `openDiff`, `toast`, `refreshGit`. Team `tick` reloads. Linked project from `team:workspaceProject`.
- **IPC:** `git:status`, `git:branches`, `team:workspaceProject`, `git:checkout`, `team:git` (`pull` | `push` | `fetch`), `git:commit` (`paths: []`), `git:show`, `fs:readFile`.
- **Feedback:** `run()` toasts the success string when one is passed, then `refreshGit` + reload. Throw → `errText` error toast. Busy label replaces the button text with `…` and disables pull/push/fetch/commit. Fetch has no success string. Checkout toasts `Switched to …` or `Created …`. Commit toasts `Committed` and clears the message. File-list / branch / link load failures become `[]` or `null` with no toast (`GitPanel.tsx:28–30`). Opening a diff: `git:show` has no catch (unhandled rejection, no diff, no toast). `fs:readFile` failure becomes empty “after” text (`GitPanel.tsx:50`) and the diff still opens. No branch → empty state with a link to Team hub. The panel is gated on `git.branch`, not on `git:status`.
- **Controls:** Report bug, Refresh, branch `<select>`, New branch, Cancel, Pull, Push, Fetch, team-link row, commit message, Commit (disabled without a message, without files, or while busy), one button per changed file.

### Chats sidebar

- **Store:** `chats`, `chatId`, `messages` (running dot), `selectChat`, `newChat`, `refreshChats`, `set({ agent: true })`.
- **IPC:** `chat:rename`, `chat:delete`. New chat → `chat:create` + `chat:list`. Select → `chat:messages`, `chat:activeTurn`, maybe `chat:subscribe`, `task:board`.
- **Feedback:** Select failure toasts `Could not load chat: …` and keeps any messages already in memory. Rename and delete have no `.catch` and no toast. Delete `confirm`s. Empty list copy: “No chats yet.”
- **Controls:** New chat, row click (select + open agent), double-click rename, Delete.

### Editor

- **Store:** `tabs`, `activeTab`, `activeSecondary`, `split`, `closeTab`, `focusTab`, `toggleSplit`, `moveTabToGroup`, `settings.editor.breadcrumbs`, `saveTab`, `openInBrowser`, `toast`, `treeVersion`. Monaco writes `diagnostics`, `selection`, `cursorLine`, `setTabContent`.
- **IPC:** `edits:resolve` for Keep / Revert when the diff has `editId`. Preview saves then `browser:navigate` via `openInBrowser`. Breadcrumb click does not call IPC.
- **Feedback:** Keep toasts `Edit kept`; Revert toasts `Edit reverted`; resolve failure toasts `errText`; tab closes and `treeVersion` bumps only after success. Breadcrumb click toasts the path segment (info, not an error). Binary files render “Binary file — not shown.” Dirty close `confirm`s. Preview failure toasts from `openInBrowser`.
- **Controls:** Tab select, tab close, middle-click close, right-click move (split only), Preview (html/svg file tabs), Split / Close split, breadcrumb buttons, diff Keep / Revert (only with `editId`). Empty state lists the shortcut cheat sheet and does not bind those keys itself.

### Bottom panel

- **Store:** `bottomTab`, `bottom`, `diagnostics`, `workspace`, `agentLog`, `openFile`.
- **IPC:** see the four tabs below. Terminal sessions are local state plus PTY channels inside `XTermHost`.
- **Feedback:** Close panel is local. Problems copy toasts `Copied`.

**Terminal.** `pty:profiles` failure sets profiles to `[]` (`TerminalPanel.tsx:94`) and the new-terminal menu shows “Default”. Create / write / resize / kill live in `XTermHost` (`pty:create`, `pty:write`, `pty:resize`, `pty:kill`). Link clicks → `shell:openExternal`, failure toasts. Restart kills the old PTY with `.catch(() => undefined)` (`XTermHost.tsx:267`) and still starts a new one. Copy failure toasts. Pin-as-agent toasts `Pinned as Agent terminal` / `Agent terminal unpinned`. Clear, find, split, reorder, and list-pin are local (xterm), no IPC. Ctrl/Cmd+F as above.

**Agent output.** Local `agentLog` plus a tree built from the open chat’s messages. Clear toasts `Agent log cleared`. Copy toasts `Copied`. Mode and filter toggles are local. “Jump to chat” dispatches `rlm-jump-block` for `AgentPanel` to scroll.

**MCP.** Polls `mcp:status`, `mcp:activity`, `mcp:outputDir` every 1.5s. Each failure clears that slice with no toast (`BottomPanel.tsx:92`, `:99`, `:106`). Clear activity → `mcp:clearActivity`, failure toasts. Refresh → `mcp:refresh`, no catch; the resolved value is stored as the server list (see web mock). Reveal → `shell:reveal` on the output dir; failure retries the parent directory; the second failure toasts (`:129–131`). No workspace and no output dir toasts `Open a workspace to use MCP output folder`. Row Open / Reveal call `shell:openPath` / `shell:reveal` with no catch. Empty servers offer a link to Settings.

**Problems.** Local `diagnostics`. Severity filter is local. A row calls `openFile(path, { line })`. Copy all toasts `Copied`.

### Agent panel and composer

- **Store:** `chatId`, `chats`, `messages`, `context`, `status.contextLength`, `settings`, `boards`, `attachments`, `selection`, `tabs` / `activeTab`, `sendMessage`, `stopTurn`, `newChat`, `selectChat`, `attach` / `detach`.
- **IPC:** `chat:export` (download blob in the renderer), `chat:feedback`, `chat:activeTurn` every 4s while a turn looks running (no catch — a miss re-selects the chat only when the call resolves `null`), `chat:send` / `chat:stop` / `chat:create` via the store, `skills:list`, `fs:listFiles`, `dialog:openFiles`, `fs:readFile`, `pinned:list` / `pinned:upsert` / `pinned:delete`, `task:cancelWakeup`, `chat:approve` (Blocks), `shell:openPath` / `shell:reveal` on tool-saved files (Blocks, no catch), `edits` open locally via `openDiff`. Model changes go through `selectAgentModel` → `settings:update`, and for the OmniRoute auto id also `omniroute:state` / `omniroute:service` / `omniroute:setup`.
- **Feedback:** Export failure toasts `String(e)` (not `errText`). Send failure toasts `Could not send: …` and restores the draft. Thumbs call `chat:feedback` and swallow failure (`AgentPanel.tsx:301`); the icon still toggles locally first. Copy toasts `Copied`. Wake-up in another chat toasts `A scheduled wake-up started a turn in another chat`. Approval failure toasts `errText`. Pinned save/delete failure toasts; list failure becomes `[]` (`PinnedCard.tsx:13`, rejection handler). Cancel wake-up failure toasts; success has no toast and waits for `onTaskBoard`. Starter prompts call `sendMessage` directly. Disabled composer placeholder: `Open a folder to start`.
- **Controls:** Model `<select>`, Export Markdown, Backup JSON, New chat, sub-agent chips, pinned goal (double-click edit, hide/show, add constraint/decision, delete), task card expand, Cancel wake-up, starter tiles, copy on user and assistant messages, thumbs up/down, approval Allow / Allow for session / Allow for workspace / Deny, diff Review button, Open / Reveal on saved tool output, sub-agent chat. Composer: `+` menu (Plan, Debug, Multitask, Ask, Files, Skills, Model, MCP), `/` slash menu, `@` mentions, attachment remove, mode chip clear, skill chip clear, model button, Send / Stop.

`+` / `/` file listing uses `Composer.tsx:11` (silent `[]`, cached 15s). Attach picker uses `:96` (silent `[]`, dialog cancel is indistinguishable from failure). Project-file attach uses `:110` (silent `null`, then returns without attaching). Skills list uses `:67` (silent empty catalog).

### Browser

- **Store:** `browser`, `browserState`, `palette` (hides the native view while the palette is open), `attach`, `workspace`, `toast`.
- **IPC:** `browser:command` (`back` `forward` `reload` `stop` `devtools` `close` `external` `cancelPick`), `browser:navigate`, `browser:tab` (`new` `close` `select`), `browser:screenshot`, `browser:pick`, `fs:listFiles` on the start page. Bounds are `api.browserBounds`, not `invoke`. State arrives on `onBrowserState`.
- **Feedback:** Command, navigate, and tab failures toast `errText`. Screenshot success toasts `Screenshot attached to the chat` and attaches. Pick attaches on a non-null result; cancel/null is silent; throw toasts. Console copy toasts `Console copied` or `Console is empty`. Start-page file list failure is silent (`BrowserPanel.tsx:225`) and the page shortcuts stay. A resolved `null` from navigate does not change the URL bar (the bar follows `browserState`).
- **Controls:** Tab select, tab close, New tab, Back, Forward, Reload/Stop, URL form, Screenshot, Pick element, Console toggle, DevTools, Open external (http/https only), Close browser, Copy console, start-page project HTML buttons and localhost / MDN shortcuts.

### Palette

- **Store:** entire `useApp` snapshot while open, plus `useTeam.reportBug`.
- **IPC:** `fs:listFiles` (failure → `() => undefined`, list stays empty, `Palette.tsx:79`). Commands: `history:list`, `history:restore`, `fs:writeFile`, `team:git` push/pull, plus the store actions above.
- **Feedback:** Local history: `Open a file first`, `No local history for this file`, `Invalid selection`, `Restored <date>`, or `errText`. Push toasts `Pushed`. Pull toasts `Pulled` and `refreshGit`. Theme command calls `updateSettings` with no local catch. Bug command only sets `bugDraft`.
- **Controls:** query input, result rows. Commands include open folder, open in new window, new window, new chat, focus agent, toggle sidebar, toggle panel, theme, save, split, local history, settings, models, memory, team, hub, report bug, push, pull, search, git, chats, stop agent, close all editors (keeps dirty tabs, clears `activeTab`).

### Settings

- **Store:** `settings` via `updateSettings` (`settings:update`). Local inference line reads `status.inference`. Category is component state, default `models`.
- **IPC by category:** Models — `models:status`, `models:install`, `models:import`, `models:detect`, `models:test`, `dialog:openFolder`, `secrets:setKey`, `onModelProgress`, plus OmniRoute channels in `FreeModelsSection` (`omniroute:state`, `install`, `service`, `dashboard`, `disconnect`, `connect`, `probe`, `setup`). Skills — `skills:list`, `mcp:refresh` once, `mcp:status` every 4s. About — `app:info`. Every other category is `settings:update` only.
- **Feedback:** Model install / import / detect / test / provider / key failures toast `errText` (install uses `.catch`, the others `try`). Detect with no context length toasts an info-or-error string. Progress `error` toasts `Download failed: …`. Duplicate model id toasts `That model already exists` before any IPC. OmniRoute and MCP-section actions toast a success string when the helper is given one, else only errors. `models:status` failure is silent (`ModelsSection.tsx:98`). `omniroute:state` failure is silent (`FreeModelsSection.tsx:11`). Skills list failure clears the project-skill list (`SettingsScreen.tsx:129`). MCP status/refresh failure clears the live badge (`:138`). `app:info` failure leaves About on `…` (`:816`). Settings patches themselves never toast; a thrown `settings:update` is an unhandled rejection and the control stays on the previous `settings` object.
- **Controls:** 12 tabs (Models, Memory, Tools & safety, Agent & compaction, Local inference, Appearance, Editor, Files, Search, Terminal, Skills & MCP, About). Each row is a toggle, select, number, or text field that patches settings on change/blur. Skills: add, remove, enable, edit name/description/body. MCP editor (inline in `SkillsMcpSection`, not `McpSection.tsx`): add/remove server, transport stdio|http|sse, command/args/env or URL/headers, enable. About shows version, platform, sandbox, secret storage, data folder, auto-update, channel.

`McpSection.tsx` is not mounted by `SettingsScreen`. If it were, `api.onMcpState` is not on `RlmApi` and not on the web mock, so the effect would throw. Its buttons (`mcp:state`, `plugins:mcp:installPlugin`, `plugins:mcp:updatePlugin`, `mcp:connect` / `restart` / `disconnect` / `remove` / `add` / `refreshCatalog` / `install`, `mcp:catalog`) toast through a local `act()` helper. Catalog and state load failures are silent (`McpSection.tsx:10`, `:60`).

### Memory screen

- **Store:** `toast`, `status.memory`, `settings.memory.longTermScope`, `workspace`.
- **IPC:** `memory:list`, `memory:stats`, `memory:export`, `memory:import`, `memory:forgetAll`, `memory:add`, `memory:update`, `memory:delete`.
- **Feedback:** Load and mutations toast `errText` on throw. Success toasts: `Imported`, `This project's memory cleared`, `Saved`. Update and delete have no success string. Export downloads `rlm-memory.json` with no toast and no catch (failure is unhandled). Forget-all `confirm`s. Search reloads after 250ms.
- **Controls:** Add memory, Export, Import, search, Forget all, per-fact edit and delete.

### Team

- **Store:** `useTeam` (`state`, `view`, `tick`, `unread`, `bugDraft`) and app `toast` / `workspace` / `settings.appearance.diffWordWrap` (project diff). `wireTeam` applies `onTeamState` and `onTeamEvent`.
- **IPC:** `team:state`, `team:profile`, `team:host`, `team:connect`, `team:reconnect`, `team:disconnect`, `team:share`, `team:clone`, `team:workspaceProject`, `team:reportBug`, `dialog:openFolder` (clone parent). Everything else is `team:call` via `hub()`: groups, projects, members, invites, notifications, tree, file, commits, issues, comments, pulls, reviews, merge, activity.
- **Feedback:** Home cards use `useRun`: success toast when passed (`Profile saved`, `Hub is running` / `Hub stopped`, `Connected`, invite created, and project mutations), else `errText`. Host start that returns `hostError` throws that string into the same toast. Copy SSH / URL toasts `Copied`. Unread count and inbox list swallow hub failures (`teamStore.ts:59`, `TeamScreen.tsx:524`). Mark-read swallows (`:531`, `:537`). Group list in the rail swallows (`:49–51`). Project GET failure toasts; members and `/api/me` failures are silent (`ProjectView.tsx:97–98`). Clone uses `run` (toast). Share uses `run`.
- **Controls:** Rail: Team hub, Inbox (unread), per-connection groups and projects. Home: name, email, Save, copy public key, host name / LAN / ports / discovery, Start/Stop hosting, copy connect URLs, join via LAN URL / SSH / jump host, discovered-hub chips, invite code or token, Connect, Reconnect, Forget connection (`confirm`). Group: create project, share current workspace, role `<select>`, remove member (`confirm`), create/revoke invite. Project tabs code / issues / bugs / pulls / activity: clone-and-open, tree and file browse, commit open, issue/PR create, comment, assign, close/reopen, review, merge, bug status. Report-bug dialog is global.

### Bug dialog

- **Store:** `bugDraft`, team `state` / `go`, app tabs / cursor / diagnostics / workspace / toast.
- **IPC:** `team:call` GET `/api/groups` and `/api/groups/:slug`, `team:workspaceProject`, `team:reportBug`.
- **Feedback:** Submit failure toasts `errText`. Success replaces the form with `Bug #N filed` (assignee / routed-by). Group list failure is `[]` (`BugDialog.tsx:50`). A group’s projects failure is `{ projects: [] }` (`:52`). Workspace link failure is `null` (`:57`). Members failure is `[]` (`:66`). With no target, Submit returns immediately (`if (!t) return`) and does not toast.
- **Controls:** backdrop and X close, project `<select>`, severity, title, summary, error, file, line, steps, expected, actual, logs, notes, assignee, Submit.

### Models hub

- **Store:** local `HubStateView` from `hub:state` + `onHubState`. Toasts and `settings:update` when a deployment is assigned to a role. `settings:get` is also read inside Deployments.
- **IPC:** `hub:state`, `hub:lookup`, `hub:download`, `hub:job` (pause/resume/cancel/remove), `hub:deleteModel`, `hub:targets`, `hub:tools`, `hub:deploy`, `hub:deployment` (test/start/stop/remove), `hub:log`, `hub:setToken`, `settings:get`, `settings:update`.
- **Feedback:** Lookup failure renders inline `hub-error` text (not only a toast — check `look()`). Download toasts `Downloading <repo>`. Job actions and delete and tools toast `errText` on throw (no success toast). Delete `confirm`s. Deploy toasts `Deploying <repo> with <target>`. Deployment test toasts `OK` or `Failed` plus detail; other deployment errors toast `errText` with default info tone (`HubScreen.tsx:518`). Use-as role toasts `<name> is now the <role> model`. Token save toasts `Token saved in the OS keychain`. Clear token has no toast and no catch. Initial `hub:state` failure is silent (`:26`) and the screen stays empty. Log toggle has no catch.
- **Controls:** repo, revision, Look up, select all / none / defaults, file checkboxes, Download. Per job: pause, resume, cancel, remove. Per library model: Deploy, Delete. Deploy form: target, install-missing, source, quant, kind, device, context, Deploy. Per deployment: use as agent / summarizer / embed, test, stop, start, log, remove. Tools: HF token save/clear, probe, setup Python, install packages, ONNX install, llama.cpp download (auto and CPU), llama.cpp build.

---

## Silent `.catch(() => [])` / `.catch(() => undefined)` — 10

| # | File:line | Handler | Call | What the user sees |
|---|---|---|---|---|
| 1 | `components/agent/Composer.tsx:11` | `() => []` | `fs:listFiles` | `@` mentions and the `+` file search stay empty. Cached 15s, including the empty result |
| 2 | `components/agent/Composer.tsx:96` | `() => []` | `dialog:openFiles` | Attach click does nothing. Cancel and failure look the same |
| 3 | `components/team/teamStore.ts:59` | `() => []` | `team:call` GET `/api/notifications?unread=1` | Unread badge under-counts. One dead hub does not toast |
| 4 | `components/team/BugDialog.tsx:50` | `() => []` | `team:call` GET `/api/groups` | That connection contributes no projects. Dialog can open with an empty target and a no-op Submit |
| 5 | `components/team/TeamScreen.tsx:524` | `() => [] as Notice[]` | `team:call` GET `/api/notifications` | Inbox hides that hub’s notices |
| 6 | `components/agent/AgentPanel.tsx:301` | `() => undefined` | `chat:feedback` | Thumb still toggles locally. Reload shows the old vote |
| 7 | `components/terminal/XTermHost.tsx:267` | `() => undefined` | `pty:kill` | Restart continues. Old PTY may keep running |
| 8 | `components/team/TeamScreen.tsx:531` | `() => undefined` | `team:call` POST `/api/notifications/read` | Opening a notice still navigates. Unread badge can stick |
| 9 | `components/team/TeamScreen.tsx:537` | `() => undefined` | `team:call` POST `/api/notifications/read` (all) | “Mark all read” still reloads the list. Badge can stick |
| 10 | `components/BrowserPanel.tsx:225` | `() => undefined` | `fs:listFiles` | Start page omits project HTML links. Localhost shortcuts remain |

---

## Other silent `.catch` handlers — 15 more (25 total)

These discard the error without `toast`. Counted separately because the handler is not exactly `() => []` or `() => undefined`. The last two rows are empty `catch` blocks, not `.catch`, and are not part of the 25.

| File:line | Handler | Call | What the user sees |
|---|---|---|---|
| `GitPanel.tsx:50` | `() => ({ content: "" })` | `fs:readFile` | Diff opens with an empty right side |
| `BottomPanel.tsx:92` | `setServers([])` | `mcp:status` | MCP server list blank. Polls again in 1.5s |
| `BottomPanel.tsx:99` | `setActivity([])` | `mcp:activity` | Activity list blank |
| `BottomPanel.tsx:106` | `setOutputDir(null)` | `mcp:outputDir` | Path label falls back to “(open a folder)”. Reveal then toasts the workspace message |
| `BottomPanel.tsx:129` | retry parent `shell:reveal` | `shell:reveal` | First failure is silent. Second failure toasts (`:131`) |
| `store.ts:344` | `() => {}` | `history:snapshot` | Save still clears the dirty dot. Local history misses that version |
| `store.ts:498` | `() => null` | `task:board` | Task card hides. No toast |
| `store.ts:505` | empty `catch` (not `.catch`) | `git:info` | Branch chip disappears. Treated as “not a repo” |
| `TerminalPanel.tsx:94` | `setProfiles([])` | `pty:profiles` | New-terminal menu shows only “Default” |
| `SettingsScreen.tsx:129` | `setProject([])` | `skills:list` | “No project skills yet” even when the call failed |
| `SettingsScreen.tsx:138` | `setMcpStatus([])` | `mcp:refresh` / `mcp:status` | Live badge stays “starting…” for enabled servers |
| `Explorer.tsx:20` | `setGit(new Map())` | `git:status` | No git colors in the tree. This also catches the web-mock shape bug (object has no `.map`) |
| `Composer.tsx:67` | `setSkillCatalog([])` | `skills:list` | Skills pane only offers “Add a skill” |
| `Composer.tsx:110` | `() => null` | `fs:readFile` | Choosing a project file in the menu attaches nothing |
| `BugDialog.tsx:52` | `() => ({ projects: [] })` | `team:call` GET `/api/groups/:slug` | That group is skipped |
| `BugDialog.tsx:57` | `() => null` | `team:workspaceProject` | Dialog does not preselect the linked project |
| `SearchPanel.tsx:236` | empty `catch` | `fs:readFile` | Open clean tabs keep stale text after replace |

`BottomPanel.tsx:129` is one handler. `store.ts:505` and `SearchPanel.tsx:236` are empty `catch` blocks, not `.catch`. The **25** is the `.catch` set only: the 10 above plus GitPanel 50, BottomPanel 92, 99, 106, 129, store 344, store 498, TerminalPanel 94, SettingsScreen 129, SettingsScreen 138, Explorer 20, Composer 67, Composer 110, BugDialog 52, BugDialog 57.

### Rejection handlers that are not `.catch` (also silent)

| File:line | Call | Fallback |
|---|---|---|
| `Welcome.tsx:12` | `models:status` | `undefined` — no “missing models” card |
| `Palette.tsx:79` | `fs:listFiles` | `undefined` — empty file palette |
| `FreeModelsSection.tsx:11` | `omniroute:state` | `undefined` — section stays empty until a push |
| `ModelsSection.tsx:98` | `models:status` | `undefined` — manager stays empty |
| `SettingsScreen.tsx:816` | `app:info` | `undefined` — About stays on `…` |
| `McpSection.tsx:10` | `mcp:state` | `undefined` (component currently unmounted) |
| `McpSection.tsx:60` | `mcp:catalog` | `undefined` |
| `HubScreen.tsx:26` | `hub:state` | `undefined` — hub body stays blank |
| `Explorer.tsx:116` | `fs:readDir` | `[]` |
| `GitPanel.tsx:28` | `git:status` | `[]` — only on rejection. A resolved non-array is kept (web mock) |
| `GitPanel.tsx:29` | `git:branches` | `[]` — only on rejection. Resolved `null` is kept |
| `GitPanel.tsx:30` | `team:workspaceProject` | `null` |
| `PinnedCard.tsx:13` | `pinned:list` | `[]` |
| `TeamScreen.tsx:51` | `team:call` GET `/api/groups` | `undefined` — rail omits that hub’s groups |
| `TeamScreen.tsx:596` | `team:workspaceProject` | `undefined` |
| `ProjectView.tsx:97` | `team:call` GET group members | `undefined` |
| `ProjectView.tsx:98` | `team:call` GET `/api/me` | `undefined` |
| `ProjectView.tsx:229` | tree | `[]` |
| `ProjectView.tsx:323` | commit | `undefined` |
| `ProjectView.tsx:397` | issues | `[]` |
| `ProjectView.tsx:658` | pulls | `[]` |
| `ProjectView.tsx:760` | pull detail | `undefined` |
| `ProjectView.tsx:876` | activity | `undefined` |
| `BugDialog.tsx:66` | group members | `[]` |

### Thrown IPC with no catch and no toast

`loadSettings`, `updateSettings` (every settings control), `refreshChats`, `newChat` (Ctrl+Shift+N and the agent/chats buttons), `stopTurn`, `ChatsPanel` rename and delete, `GitPanel.show`’s `git:show`, `MemoryScreen` export, `BottomPanel` MCP refresh and per-file Open/Reveal, `Blocks.tsx` Open/Reveal, `AgentPanel`’s 4s `chat:activeTurn` poll, `HubScreen` clear-token and log fetch.

---

## Web mock

`web-mock.ts` handles `invoke` with a `switch`. The `default` is `return null`. Every push subscription is `() => () => undefined`. `browserBounds`, `pushEditorState`, and the window chrome methods are no-ops. `window.platform` is `"web"`.

### Channels that return data

| Channel | Mock result | Fit |
|---|---|---|
| `settings:get` | in-memory `defaultSettings()`, then patches | Matches `Settings` after `Settings.parse` |
| `settings:update` | deep-merge + `Settings.parse` | Invalid patches throw. No toast (store does not catch) |
| `app:takeAutoOpen` | `null` | Correct “do not auto-open” |
| `dialog:openFolder` | always `D:/RLM/web-preview-workspace` | Cancel is impossible. `pickFolder` always opens that root |
| `workspace:open` | `{ root, name: "web-preview-workspace" }` | Matches the store |
| `fs:readDir` | README.md file + `src` dir | Ignores `path`. Expanding `src` repeats the same two entries |
| `fs:listFiles` | README.md and `src/main.ts` | Palette, composer, browser start page |
| `fs:readFile` | fixed markdown, `binary: false` | Ignores `path` |
| `pty:profiles` | PowerShell + cmd | Picker works |
| `pty:create` | `web-pty-<timestamp>` | No `onPtyData` / `onPtyExit`, so the terminal stays blank |
| `pty:write`, `pty:resize`, `pty:kill` | `true` | Accepted, no output |
| `mcp:status`, `mcp:activity` | `[]` | Panels render empty |
| `mcp:outputDir` | `<root>/.rlm/mcp-output` | Reveal then calls `shell:reveal`, which is `null` (see below) |
| `mcp:clearActivity` | `true` | Clear handler treats resolve as success and empties the list |
| `mcp:refresh` | `true` | **Not a `McpStatusRow[]`.** Bottom-panel Refresh does `setServers(true)`. The next `servers.map` throws |
| `chat:list`, `models:status` | `[]` | Empty chats; welcome “missing models” card stays off |
| `git:info` | `{ branch: "main", dirty: 0 }` | Matches `GitInfo`. Status bar shows `main`, badge 0 |
| `git:status` | **same `{ branch: "main", dirty: 0 }`** | **Does not match `GitFileStatus[]`.** See below |
| `team:state` | empty profile, host off, no connections | Home renders. Unread stays 0 |
| `hub:state` | empty jobs, models, deployments, `tools.items: []` | Hub renders empty sections |
| `omniroute:state` | `phase: "running"`, 16 preview models, 6 in the chain | Free-models UI can render |
| `app:info` | `{ version: "0.1.0-web-preview", platform: "web" }` | Missing `userDataDir`, `sandbox`, `secretsBackend`. About shows `…` for those rows. No throw (`info?.sandbox.mode`) |

### `git:status` shape mismatch

Contract (`packages/contracts/src/ipc.ts`):

```ts
interface GitInfo { branch: string | null; dirty: number }
interface GitFileStatus { path: string; code: string } // porcelain, e.g. " M", "??"
```

The mock uses one object for both channels:

```ts
case "git:info":
case "git:status":
  return { branch: "main", dirty: 0 };
```

`refreshGit` → `git:info` succeeds, so `git.branch` is `"main"` and `GitPanel` leaves the empty state.

`GitPanel` then:

- `git:status` **resolves** (it does not reject), so `.then(setFiles, () => setFiles([]))` stores the object.
- `git:branches` is unimplemented and **resolves `null`**, so `setBranches(null)` (the `[]` fallback runs only on rejection).
- First render after load calls `branches.find`. `null.find` throws. There is no error boundary in `App`. Opening Source control in the web preview crashes the tree.
- If branches were `[]`, `files.map` would throw the same way, because the status payload is not an array.

`Explorer` is safer: `files.map` throws inside `.then`, and `.catch(() => setGit(new Map()))` (`Explorer.tsx:20`) clears decorations. The tree shows the two mock entries with no git color and no toast.

`git:show`, `git:branches`, `git:checkout`, `git:commit`, and `team:git` all hit `default` and return `null`.

### Channels the renderer calls that return `null`

`app:newWindow`, `fs:writeFile`, `fs:rename`, `fs:delete`, `fs:create`, `fs:search`, `fs:replaceInFiles`, `history:snapshot`, `history:list`, `history:restore`, `chat:messages`, `chat:activeTurn`, `chat:subscribe`, `chat:create`, `chat:send`, `chat:stop`, `chat:rename`, `chat:delete`, `chat:export`, `chat:feedback`, `chat:approve`, `task:board`, `task:cancelWakeup`, `git:branches`, `git:show`, `git:checkout`, `git:commit`, `team:git`, `team:workspaceProject`, `team:profile`, `team:host`, `team:connect`, `team:reconnect`, `team:disconnect`, `team:share`, `team:clone`, `team:reportBug`, `team:call`, `dialog:openFiles`, `skills:list`, `edits:resolve`, `shell:reveal`, `shell:openPath`, `shell:openExternal`, `browser:command`, `browser:navigate`, `browser:tab`, `browser:screenshot`, `browser:pick`, `memory:*`, `pinned:*`, `models:install`, `models:import`, `models:detect`, `models:test`, `secrets:setKey`, `omniroute:install`, `omniroute:service`, `omniroute:dashboard`, `omniroute:disconnect`, `omniroute:connect`, `omniroute:probe`, `omniroute:setup`, `hub:lookup`, `hub:download`, `hub:job`, `hub:deleteModel`, `hub:targets`, `hub:tools`, `hub:deploy`, `hub:deployment`, `hub:log`, `hub:setToken`, `mcp:state`, `mcp:catalog`, `mcp:connect`, `mcp:restart`, `mcp:disconnect`, `mcp:remove`, `mcp:add`, `mcp:refreshCatalog`, `mcp:install`, `plugins:mcp:installPlugin`, `plugins:mcp:updatePlugin`, `preview:create`.

`null` is a fulfilled promise. Callers that only `.catch` still take the success path:

- `newChat` reads `c.id` on `null` and throws (unhandled). Ctrl+Shift+N in the web preview does not create a chat.
- `chat:send` reads `turnId` on `null` and toasts `Could not send: …` only if that throw happens inside `sendMessage`’s `try`. It does.
- `fs:search` returning `null` throws on the caller’s use of the array and toasts.
- `browser:navigate` returning `null` does not toast and does not move the URL, because nothing emits `onBrowserState`.
- `shell:reveal` returning `null` is success to the promise. Reveal looks like it worked.
- `team:state` is implemented, but every later `team:*` mutation returns `null` and the home `run()` helpers then throw when they read fields, which does toast.

### Events that never fire

`onTurnEvent`, `onPtyData`, `onPtyExit`, `onFsChanged`, `onStatus`, `onModelProgress`, `onSettings`, `onBrowserState`, `onTeamState`, `onHubState`, `onOmniRouteState`, `onTaskBoard`, `onTeamEvent`. Streaming chat, PTY output, live git refresh, browser chrome, hub job progress, and team notifications cannot be exercised on the mock. `pushEditorState` is a no-op, so the agent would not see the open file even if a turn existed.

`onMcpState` is called from the unmounted `McpSection.tsx:11` and is absent from both `RlmApi` and the mock.

### What the web preview can still show

Welcome, settings forms (local merge), a two-node explorer, file open of the fixed markdown, empty search-error or empty results depending on the `null` throw, status bar branch `main`, empty chats, empty hub, empty team home, OmniRoute preview list, terminal chrome with a silent PTY, browser chrome that does not navigate. Source control is the crash called out above. Design tokens are out of scope for this catalog.
