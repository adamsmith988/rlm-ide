# Wave2 surface queue — QA / test

Executable click queue for RLM IDE, in plan dependency order. Manual runner. One Electron desktop-input lane at a time (`docs/reviews/qc-2026-11-28/LOCKS.md`).

| | |
|---|---|
| Date | 2026-11-28 |
| Queue | Wave2 surfaces 1–10 |
| Fixture | `d:\RLM\rlm-ide-src\.qc-tmp\fixture-workspace` (git `master`, untracked `.rlm/` only) |
| User data | `RLM_USER_DATA=d:\RLM\rlm-ide-src\.qc-tmp\user-data` |
| DB | `RLM_DB_PATH=d:\RLM\rlm-ide-src\.qc-tmp\user-data\rlm-ide.db` |
| Agent model in that profile | `builtin:frognano-4b` (local). No API provider is configured. |
| Control checks | 272 (pass / fail / n/a each) |
| Web | `pnpm preview:web` from `d:\RLM\rlm-ide-src` → `http://127.0.0.1:5174` (mock IPC, fake root `D:/RLM/web-preview-workspace`) |
| Electron | desktop dev or built app with the env above |

## How to tick

Mark each id `pass`, `fail`, or `n/a`.

- **pass** — the pass line happened. No screenshot.
- **fail** — save `docs/reviews/qc-2026-11-28/evidence/<id>.png` and one line: renderer console **or** main/app log. Example: `FAIL S5-T12 | Uncaught TypeError: files.map is not a function`.
- **n/a** — platform rule below, or the control is absent (no recent folders, model already installed, no hub). Write the reason on the row. An n/a is still a completed check.

Personas, use where the row names one:

- **novice** — read the label, one obvious happy path.
- **pro** — shortcut or density control (split, replace, persistence).
- **hostile** — empty input, cancel the confirm, invalid regex, rapid toggle, dialog dismiss. The app stays up; draft text is kept when a send fails.

## Electron vs web

| Real operation | Electron | Web (`5174`) |
|---|---|---|
| Folder picker, real tree, create/rename/delete, search hits, replace-on-disk | run | **n/a** — `dialog:openFolder` returns the mock root; `fs:*` is a stub. Pass = panel stays mounted, toast or empty state, no uncaught exception. |
| Git status, commit, checkout, diff bytes | run on the fixture | **n/a** for real git. Mock `git:info` / `git:status` both return `{ branch, dirty }`. Pass = Source control stays mounted. A throw in the panel is a **fail**. |
| PTY / shell prompt | run | **n/a** — `pty:create` returns an id and writes nothing. Pass = terminal chrome clicks, blank xterm is ok. |
| BrowserView (navigation, screenshot, pick, DevTools, system browser) | run | **n/a** — no native view. Pass = browser chrome mounts. |
| Team hub real ops (host, join, clone, push, file a bug, merge) | Electron-only, and **only if a hub is already connected** in this user-data | **n/a**. Isolated QC user-data has no connection. Leave **Host a hub** off. |

Welcome is hidden when `RLM_OPEN_WORKSPACE` is set (`app:takeAutoOpen`). Surface 1 needs one launch **without** that variable. Surfaces 2–10 use the fixture (`RLM_OPEN_WORKSPACE` set, or Open folder onto the fixture). Same `RLM_USER_DATA` for both launches.

Settings persistence: **one process restart per settings tab, after that tab’s controls**, never per control. Web settings live in the page mock; a reload wipes them. Web persistence rows are **n/a**.

Scratch the queue is allowed to create: folder `qc-wave2/` and `qc-wave2/page.html` (`<!doctype html><button id="inc">Increment</button>`). Delete that folder in S10 before Close. Leave `.rlm/` untracked. Do not commit.

## Order

1. Welcome + TitleBar (no workspace, then open the fixture)
2. Activity bar (workspace open)
3. Explorer, Search, Git, Chats
4. Editor (empty state is ticked in S3 before the first file opens)
5. Bottom panel
6. Browser (needs `qc-wave2/page.html`)
7. Agent + Composer — empty states and the send-error path. No starter tile. No paid model. No waiting on FrogNano.
8. Palette
9. Settings (12 tabs) → Memory screen → Team + Bug dialog. Restarts live here.
10. Toast + Status bar, then Close

Appearance, zoom, and activity-bar side are restored before each settings restart so S1–S8 chrome is already recorded.

---

## 1. Welcome + TitleBar

Launch Electron **without** `RLM_OPEN_WORKSPACE`. Web always starts on Welcome (`takeAutoOpen` is null).

- [ ] **S1-01** novice — Welcome shows “Think in code.” and four buttons: **Open folder** (`welcome-open`), **Team hub** (`welcome-team`), **Models hub** (`welcome-hub`), **Settings** (gear). Pass: all four enabled.
- [ ] **S1-02** — Recent grid. Pass: absent, or ≤6 cards with folder name + path. **n/a** when the list is empty. Leave cards unclicked on this launch (a card opens a workspace and unmounts Welcome).
- [ ] **S1-03** — Built-in models card (“not installed yet” + “Open the Model Manager”). Pass: visible when the agent provider is local and a model is missing; absent when installed. Either state is pass.
- [ ] **S1-04** novice — Title bar is `RLM` with no workspace name, no center pill, no sidebar / panel / browser / agent toggles. **Open folder**, **New window**, **Minimize**, **Maximize**, **Close** are present.
- [ ] **S1-05** pro — **New window**. Electron: a second window opens; close that window only. Web: `window` bridge is a no-op; pass = no throw. **n/a** is wrong for “nothing happened” on web — that no-op is the pass.
- [ ] **S1-06** — **Minimize**, then restore the window. Web: no-op pass.
- [ ] **S1-07** — **Maximize**, then again to restore. Web: no-op pass.
- [ ] **S1-08** hostile — **Close** stays unclicked until S10-08. Pass: button enabled, window still open.
- [ ] **S1-09** novice — **Open folder**. Electron: choose `d:\RLM\rlm-ide-src\.qc-tmp\fixture-workspace` (cancel the dialog once first; window stays on Welcome). Web: click opens mock root `web-preview-workspace` with no dialog. Pass: workspace name in the title bar, explorer tree visible.
- [ ] **S1-10** novice — Center pill “Search files, run commands”. Click opens the file palette; Escape closes it. Full palette walk is S8.
- [ ] **S1-11** pro — **Toggle sidebar** (`Ctrl+B`). Off hides the sidebar; on brings it back. `aria-pressed` matches.
- [ ] **S1-12** pro — **Toggle panel** (`Ctrl+J`). Bottom panel shows and hides.
- [ ] **S1-13** — **Toggle browser** (`toggle-browser`). Panel mounts (`browser-panel`); click again to close. Deep browser is S6.
- [ ] **S1-14** — **Toggle agent** (`Ctrl+L`). Agent panel mounts; click again to close. Deep agent is S7.

Welcome’s Team hub / Models hub / Settings buttons unmount Welcome on the first click. Their destinations are the activity-bar checks in S2 (same `set({ activity })`). One extra Welcome click of those three is optional and needs a fresh no-workspace launch; it is not a separate required id.

---

## 2. Activity bar

Workspace is open. Bar test id `activity-bar`. Buttons: `activity-explorer`, `activity-search`, `activity-git`, `activity-chats`, `activity-team`, `activity-hub`, `activity-memory`, `activity-settings`. Explorer / Search / Git / Chats hide when no workspace.

- [ ] **S2-01** novice — Explorer. Sidebar shows the fixture name. Click Explorer again: sidebar closes. Click again: sidebar opens.
- [ ] **S2-02** novice — Search. Header “Search”, query field focused.
- [ ] **S2-03** novice — Source control. With a repo: `git-panel`, branch control. Without a branch: “Not a git repository”.
- [ ] **S2-04** novice — Chats. Header “Chats” and the new-chat icon.
- [ ] **S2-05** — Team hub. `team-main` mounts (home). Real hub ops are S9 and stay unused here.
- [ ] **S2-06** — Models hub. Screen mounts. Leave download / deploy / install unclicked. Hub depth is outside this queue.
- [ ] **S2-07** — Memory. “What I remember” mounts. Fact edits are S9.
- [ ] **S2-08** — Settings (`Ctrl+,`). “Settings” and the 12 tabs mount. Catalog edits are S9. Return with Explorer.
- [ ] **S2-09** hostile — Click Explorer five times quickly. Pass: ends with the sidebar visible and the explorer tree, no blank shell.
- [ ] **S2-10** — Git badge: tooltip counts changes when `git.dirty > 0`. Fixture has untracked `.rlm/`, so a badge is expected on Electron. Web: **n/a** if `dirty` is 0.
- [ ] **S2-11** — Team unread badge. Pass: hidden when unread is 0.

---

## 3. Explorer, Search, Git, Chats

### Explorer

Tick **S4-01** (empty editor) before the first file opens.

- [ ] **S3-E01** novice — **New folder**, name `qc-wave2`, Enter. Electron: directory exists on disk. Web: **n/a** for disk; pass = row or error toast, no throw.
- [ ] **S3-E02** novice — Context menu on `qc-wave2` → **New file** → `page.html`, Enter. File opens in the editor. Type the html in S4.
- [ ] **S3-E03** — **Refresh**. Tree reloads; `qc-wave2` still listed (Electron).
- [ ] **S3-E04** novice — Expand `src`. `search_target.txt`, `mixed.py`, `nested` visible.
- [ ] **S3-E05** novice — Click `src/search_target.txt`. Editor shows `UNIQUE_SEARCH_TOKEN_AAA`.
- [ ] **S3-E06** pro — Context menu on `README.md` → **Copy path**. Pass: clipboard is the relative path (spot-check by pasting into the search box, then clear it).
- [ ] **S3-E07** hostile — Context menu → **Rename**, Escape (and blur). Name unchanged.
- [ ] **S3-E08** hostile — Context menu on `src` → **New file**, Escape. No extra row.
- [ ] **S3-E09** hostile — **New file** at root, empty Enter does not create; Escape clears the input.
- [ ] **S3-E10** hostile — Context menu on `README.md` → **Delete** → cancel the confirm. README remains.
- [ ] **S3-E11** — Open editors list (on unless Settings turned it off). Click the `page.html` row; that tab focuses. Close control on the row asks before discarding unsaved edits; cancel.
- [ ] **S3-E12** — Git decoration on untracked names (green) while **Git badges in the explorer** is on. Electron pass = a mark on `qc-wave2` or `.rlm`. Web: **n/a** if status is not a file list.

### Search

Electron queries the fixture. Web: `fs:search` is unimplemented; pass = toast or empty list, and mark hit/replace rows **n/a**.

- [ ] **S3-S01** novice — Query `UNIQUE_SEARCH_TOKEN_AAA` (≥2 characters). Pass: a hit in `src/search_target.txt`. One character stays idle (no “searching…”).
- [ ] **S3-S02** novice — Click the hit. Editor opens that file at the line.
- [ ] **S3-S03** — **Aa** (match case). `uniquesearchtoken_aaa` goes to 0 hits; `UNIQUE_SEARCH_TOKEN_AAA` stays. Toggle Aa off.
- [ ] **S3-S04** — **ab** (whole word) on `caseSensitiveToken`. Toggle off after the count updates.
- [ ] **S3-S05** — **.\*** (regex). Query `UNIQUE_SEARCH_TOKEN_A+`. Hits remain. Toggle off.
- [ ] **S3-S06** hostile — Regex on, query `[`. Pass: error toast, panel still there. Toggle regex off.
- [ ] **S3-S07** — Chevron **Show replace**. **Replace** stays disabled until a hit is selected. **All** stays disabled while the query is blank.
- [ ] **S3-S08** hostile — Select a hit in `README.md`, Replace, **cancel** the confirm. File bytes unchanged.
- [ ] **S3-S09** pro — On `qc-wave2/page.html` only, replace `Increment` with `Inc`, accept the confirm. Electron: file on disk contains `Inc`. Then set the query back so you do not replace the fixture token.
- [ ] **S3-S10** — Exclude select **Also hide .rlm**. Query `aiva-canva` (lives under `.rlm/mcp-output`) drops those hits. Set the select back to **Exclude default** before leaving the panel. This writes `search.excludePreset`; S9 will set the settings-tab value explicitly.

### Git

Fixture branch is `master`. Web real git is **n/a** (see table). Still open the panel on web.

- [ ] **S3-G01** novice — Branch select (`git-branch`) shows `master`. Changing it to the same branch is a no-op checkout.
- [ ] **S3-G02** — **New branch**. Type `qc wave2` (spaces become dashes). **Cancel**. Branch stays `master`. Electron: `git branch` has no `qc-wave2`.
- [ ] **S3-G03** hostile — **Pull**, **Push**, **Fetch** (`git-pull`, `git-push`, Fetch). No team remote is configured. Pass: each ends in an error toast, branch still `master`, panel still mounted. Web: **n/a**.
- [ ] **S3-G04** — **Refresh** (header). File list reloads.
- [ ] **S3-G05** — **Report a bug** (bug icon). `bug-dialog` opens. **Cancel**. Field walk is S9-BG.
- [ ] **S3-G06** novice — “Not on a team hub” (or the linked project chip). Click opens Team. Return with Explorer. Linked-project navigation is **n/a** with no hub.
- [ ] **S3-G07** — Click a **text** change row (`.rlm/settings.json` if listed). Diff tab opens, titled “(AI edit)”, **without** Keep / Revert (`editId` is absent). Close the diff tab. Skip `.png` rows.
- [ ] **S3-G08** hostile — Commit message empty: **Commit** (`git-commit`) disabled. Type `qc wave2 do not commit`: button enables because `.rlm/` is dirty. Clear the message. Leave **Commit** unclicked.
- [ ] **S3-G09** — No-repo empty state (“Open Team hub”). **n/a** on this fixture (it is a repo). On web, if the panel shows that empty state instead of throwing, pass.

### Chats

- [ ] **S3-C01** novice — **New chat** (`Ctrl+Shift+N`). Row “New chat” appears; agent opens. This does not call a model.
- [ ] **S3-C02** novice — Click the row. Agent stays on that chat.
- [ ] **S3-C03** pro — Double-click the title, rename to `wave2-chat`, Enter. Escape on a second rename leaves the new name.
- [ ] **S3-C04** hostile — **Delete chat**, cancel the confirm. Row remains.
- [ ] **S3-C05** — Empty copy “No chats yet”. **n/a** once S3-C01 has created a chat. (Tick it only on a profile that truly has zero chats, before C01.)

---

## 4. Editor

- [ ] **S4-01** novice — Before any file is opened: “Nothing open”, shortcut list (Ctrl+P, Ctrl+Shift+P, Ctrl+L, Ctrl+Shift+N, Ctrl+J). Pass if you saw it at the start of S3.
- [ ] **S4-02** novice — Click two tabs (README and `page.html`). The clicked tab is the active one. Middle-click a **saved** scratch tab closes it; if you still need `page.html`, reopen it from the tree.
- [ ] **S4-03** — In `page.html`, ensure the body is `<!doctype html><button id="inc">Increment</button>` (S3-S09 may have changed the label to `Inc`; set it back to `Increment` and save). Dirty dot shows while unsaved.
- [ ] **S4-04** hostile — Close the dirty tab; **cancel** “Discard unsaved changes”. Tab remains.
- [ ] **S4-05** pro — `Ctrl+S` on `page.html`. Dirty dot clears. Electron: disk matches the buffer.
- [ ] **S4-06** pro — **Split editor**. Two panes. Right-click a tab (title says “right-click to move”) and it jumps panes. **Close editor split** returns to one pane.
- [ ] **S4-07** novice — Breadcrumb segments. Click a parent segment: toast is the folder path. Click the file segment: toast is the file path.
- [ ] **S4-08** — **Preview** on `page.html` (html/svg only). Browser opens on that file (saves first). Toggle the browser closed afterward; S6 reopens it. **n/a** on web (no BrowserView).
- [ ] **S4-09** — Binary buffer (“Binary file — not shown.”). **n/a** unless you open a non-text file on purpose. Do not use the `.rlm` png as the main path.
- [ ] **S4-10** — Diff tab from S3-G07 has no Keep and no Revert. **n/a** if you already closed it and the row is the same observation.
- [ ] **S4-11** pro — `Ctrl+P`, type `sticky.js`, Enter. `src/nested/deep/sticky.js` opens. Breadcrumbs show the nested path.
- [ ] **S4-12** hostile — With one unsaved character, `Ctrl+S` then Undo in the editor. Pass: editor stays mounted; saved state matches the buffer after the next save.

---

## 5. Bottom panel

Open with **Toggle panel** if it is closed. Tabs: **TERMINAL**, **AGENT**, **MCP**, **PROBLEMS**.

- [ ] **S5-01** novice — Each of the four tabs mounts its body (`terminal-panel`, `agent-output`, `mcp-panel`, `problems-panel`).
- [ ] **S5-02** — **Close panel**. `Ctrl+J` brings it back on the same tab.

### Terminal

Shell prompt and typed commands are Electron-only. Web: chrome only.

- [ ] **S5-T01** novice — Electron: a prompt appears (PowerShell or the configured profile). Web: **n/a** for the prompt; the session tab is still there.
- [ ] **S5-T02** — Click the session label. Double-click to rename, Escape. Title unchanged.
- [ ] **S5-T03** — **Pin to top** and **Pin as Agent terminal**, then unpin both. Pressed/title state flips.
- [ ] **S5-T04** pro — **Toggle session list layout** (vertical rail vs horizontal tabs). End on horizontal.
- [ ] **S5-T05** — **Find**. Type `PS` or `$`. **Aa**, **Previous**, **Next**. Escape closes find. Web: buttons run against an empty buffer; pass = no throw.
- [ ] **S5-T06** — **Clear**, **Copy**, **Scroll to bottom**, **Restart**. Electron: restart shows a new prompt. Copy toasts or fills the clipboard.
- [ ] **S5-T07** pro — **Split** (`|||`) then **Unsplit**.
- [ ] **S5-T08** novice — **New terminal**. Picker lists discovered shells (Electron: PowerShell / cmd when present). Pick one. A second session appears.
- [ ] **S5-T09** hostile — **Kill terminal** on the extra session. Kill the last session too: a fresh session is created (the panel never stays at zero). Pass: one live session remains.
- [ ] **S5-T10** — “Shell exited.” **Restart** banner. **n/a** unless a session has exited. Forcing `exit` in the Electron PTY then clicking **Restart** is the pro path and counts as this row.

### Agent output

No live turn in this queue, so the forest is empty. That is the pass.

- [ ] **S5-A01** novice — **Timeline**, **Detail**, **Code**. Detail reads “Select a node in the timeline.” when nothing is selected. Empty chat shows “No chat selected” only when no chat id exists; after S3-C01 the label is absent and the tree is empty.
- [ ] **S5-A02** — Filters **All**, **Subs**, **Tools**, **Code** (hidden while Code mode is on). Each toggles `panel-seg--on`.
- [ ] **S5-A03** — Code mode: **Filter**, **Clear** (toast “Agent log cleared”), **Copy** (toast “Copied”). Empty log copy shows “The agent's code output shows up here while it runs.”
- [ ] **S5-A04** — **Jump to chat**. **n/a** with no run node.

### MCP

- [ ] **S5-M01** novice — Empty servers: “No MCP servers connected” and **Open Settings → Skills & MCP**. Click it, land on Settings, return with the panel (`Ctrl+J`) and the MCP tab. (Settings may open on the last tab you used; the link only switches activity.)
- [ ] **S5-M02** — **Filter**, Escape. **Clear activity**. **Refresh**. Pass: still empty, no throw.
- [ ] **S5-M03** — **Reveal outputs folder**. Electron: file manager opens on `.rlm/mcp-output` (or a toast if the folder is missing). Web: **n/a** (`shell:reveal` is null).

### Problems

- [ ] **S5-P01** novice — **All**, **Errors**, **Warnings**. Empty copy: “No problems in open files”.
- [ ] **S5-P02** — **Copy all** is disabled while the list is empty. If Monaco shows a diagnostic, the row click opens that file at the line, and Copy all toasts “Copied”.

---

## 6. Browser

Electron BrowserView. Web: chrome only; navigation, screenshot, pick, DevTools, and “open outside” are **n/a**.

Reopen with **Toggle browser**. Start page is “Browse, inspect, reference” while `st.open` is false.

- [ ] **S6-01** novice — **New tab** (`browser-new-tab`). Two tabs. Click the first tab (select). Close the extra tab (x on hover).
- [ ] **S6-02** novice — Click the `qc-wave2/page.html` chip, or type `qc-wave2/page.html` in `#browser-url` and Enter. Electron: page loads, button `#inc` exists. Web: **n/a**.
- [ ] **S6-03** — **Back** and **Forward** follow history after a second navigation (open `README.md` is not html; use the start-page chip list or go to the html file, then Back). Disabled when history is empty (dimmed). **Reload**.
- [ ] **S6-04** hostile — Submit an empty URL: no navigation. Escape while editing the URL restores the current display URL.
- [ ] **S6-05** hostile — Click **localhost:3000** on the start page (nothing is required to be listening). Pass: error banner or a failed load, panel still there. Leave **developer.mozilla.org** unclicked.
- [ ] **S6-06** pro — **Screenshot to chat**. Toast “Screenshot attached to the chat”; an attachment chip appears. **Remove** on the chip. Disabled when the browser is not open.
- [ ] **S6-07** pro — **Pick an element**. Banner tells you to click the page. Press Esc (or the same button) to cancel. Pass: picking clears, no new attachment. Completing a pick on `#inc` is allowed; remove the chip afterward. Either way, do not Send.
- [ ] **S6-08** — **Page console** (`browser-console-toggle`). Drawer opens. **Copy console** toasts “Console copied” or “Console is empty”.
- [ ] **S6-09** — **Inspect (DevTools)**. Electron: toggles on, then click again to toggle off. Web: **n/a**.
- [ ] **S6-10** — **Open in system browser**. Disabled unless the URL is `http:` or `https:`. On the file page, pass = disabled.
- [ ] **S6-11** — **Close browser**. Panel unmounts. `browser:command` close plus `browser: false`.

---

## 7. Agent + Composer

Scope: empty states and the send-error path. The QC profile’s agent is local FrogNano, not a paid API. Still do not wait for a generation.

Leave these unclicked: the four starter tiles (“Explain this codebase”, “Find and fix a bug”, “Write tests for the open file”, “Build a small app from scratch”). Each calls `sendMessage`.

If the status-bar model is any API provider, stop this surface and fail the precondition. Do not switch the role onto an API model.

- [ ] **S7-01** novice — Open the agent (`Ctrl+L`). Empty transcript: “What are we building?” and the four tiles. Composer placeholder “Ask, plan, or build…”. Context meter (`context-meter`) shows `context`.
- [ ] **S7-02** novice — Header model select stays on **FrogNano 4B (local)**. Reselect that same option. **New chat** creates another empty chat (no model call). You may delete the extra row in Chats (confirm).
- [ ] **S7-03** — **Export this chat as Markdown** and **Backup this chat as JSON**. Enabled once a chat id exists. Pass: a download starts. Both disabled when `chatId` is null (only before the first chat).
- [ ] **S7-04** pro — **Attach** (`attach`, plus). Menu lists Plan, Debug, Multitask, Ask, Files, Skills, Model, MCP. Pick **Plan**: a chip appears; the turn does not start. **Clear mode** removes the chip. Repeat once for **Ask**, then clear it.
- [ ] **S7-05** — Plus → **Model**. List shows the current model. **Back**. Close the plus menu. Leave the role unchanged.
- [ ] **S7-06** — Plus → **Skills** and **MCP**. With no skills/servers: “Add a skill” / “Add an MCP server” goes to Settings. Return to the agent. **Files** opens the file dialog; cancel it (Electron). Web: `dialog:openFiles` returns null; pass = menu closes or stays, no throw.
- [ ] **S7-07** pro — In the composer type `@sea` (or `@src`). A file list appears. Escape dismisses it. Type `/plan`, pick **Plan** from the slash menu, then clear the chip. Delete the draft.
- [ ] **S7-08** hostile — **Send** with an empty composer: no toast, no new chat row, button stays dim. Shift+Enter inserts a newline and does not send. Clear the box.
- [ ] **S7-09** hostile — Send-error path. Type `wave2-probe`. Click **Send** once.
  - Web: `chat:send` returns null, so the pass is a toast `Could not send:` and the draft restored in the composer.
  - Electron: `chat:send` starts a turn in the background (FrogNano). Within 2 seconds click **Stop** if the round button flipped to Stop. Pass = toast `Could not send:`, **or** the assistant bubble is cancelled/errored and its text did not grow into a reply. Fail = assistant prose streams, or the turn is still running when you leave the surface.
- [ ] **S7-10** — Sub-agent chips, pinned goal card, task card, approval buttons (Allow / Allow for this chat / Allow in this workspace / Deny), thumbs, copy-answer. **n/a** on an empty or just-stopped probe with no blocks. If Stop left a user bubble, copy on that bubble is in S7-11.
- [ ] **S7-11** — If a user bubble exists, **Copy message** toasts or writes the clipboard. Pass = clipboard equals the bubble. **n/a** when send was rejected and no bubble exists.

---

## 8. Palette

`Ctrl+Shift+P` (commands, input starts with `>`) and `Ctrl+P` (files). Backdrop click and Escape close it.

Run a command, then run it again when it toggles, so chrome matches the pre-palette state before S9.

- [ ] **S8-01** novice — File mode, type `README`, Enter. README opens. Close the palette if it stayed open.
- [ ] **S8-02** hostile — File mode, query `zzzz-no-such`. “No matching files”. Escape.
- [ ] **S8-03** novice — `>` then **Toggle sidebar** (`Ctrl B`). Sidebar flips; run again to restore.
- [ ] **S8-04** — **Toggle terminal panel**. Restore.
- [ ] **S8-05** — **Focus agent**. Composer (`#composer`) focuses.
- [ ] **S8-06** — **New chat**. Another empty chat. Delete it from Chats if you want a single `wave2-chat`.
- [ ] **S8-07** pro — **Switch to light theme** (label follows the current theme). Run the command again so the theme returns to dark. This writes settings; do it before S9 so the appearance baseline is dark / sharp / ink.
- [ ] **S8-08** pro — **Save file** (`Ctrl S`) on the active editor. **Toggle editor split**, then run it again to unsplit.
- [ ] **S8-09** — **Local History: Restore Active File**. Electron: prompt listing snapshots, or toast “No local history for this file” / “Open a file first”. Cancel the prompt. Web: stub returns null; pass = error toast.
- [ ] **S8-10** — **Search in files**, **Source control**, **Show chats**. Each shows that sidebar. End on Explorer.
- [ ] **S8-11** — **Open settings**, **Open memory**, **Open team hub**, **Open models hub**, **Manage models**. Each screen mounts. After each, Explorer (or `Ctrl+P` then Escape and the activity icon) returns to the workbench. Change nothing on those screens.
- [ ] **S8-12** — **Stop agent**. Idle chat: no throw. If S7 left a running turn, this must stop it (S7-09 should already have).
- [ ] **S8-13** hostile — `>zzzz`. “No matching command”.
- [ ] **S8-14** — Leave these unrun: **Open folder…**, **Open folder in new window…**, **New window**, **Git: push to team hub**, **Git: pull from team hub**, **Report a bug to the team** (S9), **Close all editors** (drops every saved tab and clears the active tab). Pass = you finished S8 without running them.

---

## 9. Settings, Memory, Team, Bug dialog

Open Settings from the activity bar. Twelve tabs, in the nav order: Models, Memory, Tools & safety, Agent & compaction, Local inference, Appearance, Editor, Files, Search, Terminal, Skills & MCP, About. Test ids `settings-<id>`.

### Click rule (every tab)

For each control: change it, see the control and any live chrome update, then put it back to the value it had when you entered the tab. That round trip is the click tick. Do not restart yet.

Then set **only the sentinel**, restart the Electron process once (same `RLM_USER_DATA`), reopen **that** tab, confirm the sentinel. Set the sentinel back. No second restart. Web: do the click ticks; mark `S9-R-*` **n/a**.

Sentinels (QC profile defaults in parentheses):

| Tab | Sentinel | Set to | Put back |
|---|---|---|---|
| Models | Switch models on failure | off (on) | on |
| Memory | Recent turns kept | current + 1 | previous |
| Tools & safety | Second-opinion check | flipped | previous |
| Agent & compaction | Max steps per turn | current + 1 | previous |
| Local inference | Thinking | flipped | previous |
| Appearance | Chrome | Soft (Sharp) | Sharp |
| Editor | Tab size | 4 (file is 2) | 2 |
| Files | Auto save | After delay (Off) | Off |
| Search | Case sensitive | on (off) | off |
| Terminal | Scrollback | 1000 lines (5000) | 5000 |
| Skills & MCP | a skill named `qc-wave2` | present | Remove after the restart proves it |
| About | Channel | Beta (Stable) | Stable |

Leave **Apply edits** on “Ask every time”. Leave **Always allowed tools** without `*`. Leave **Auto save** Off before you exit the Files tab. Leave **Activity bar** on the left and **Window zoom** at 100 before any restart.

`components/settings/McpSection.tsx` (connect / restart / disconnect) is not mounted. The live MCP editor is the Skills & MCP tab.

### Models (`settings-models`)

- [ ] **S9-MO-01** novice — Role **Agent**, **Summarizer**, **Embeddings**. Open each and reselect the current id. Embeddings hint: changing the model starts a new memory table — reselecting the same id avoids that.
- [ ] **S9-MO-02** — “Add an API provider below to use remote models.” is shown (no OpenAI-compatible provider in this profile). **Add API model** is absent. Pass = that hint.
- [ ] **S9-MO-03** hostile — **Add provider**: click a preset tile (highlight moves). Type a label and a fake key, then clear all three fields. Leave **Add** unclicked.
- [ ] **S9-MO-04** — Built-in FrogNano row. **Import folder**: cancel the folder dialog (Electron). Web: dialog returns the mock root and import may toast; pass = toast or no throw, and leave **Download** / **Resume** unclicked. If the row already says **Installed**, Import and Download are absent — pass on the Installed chip.
- [ ] **S9-MO-05** — bge-m3 row: same rule as MO-04 (cancel import, no Download).
- [ ] **S9-MO-06** — Free models / OmniRoute: **Install**, **Start**, **Stop**, probe, and **Save chain** stay unclicked (network and a local service). Pass: the section renders, or a loading/error line, and no install starts.
- [ ] **S9-MO-07** — **Switch models on failure** (sentinel). **Continue cut-off replies**: flip and restore. **Wait when every model is down** and **First cooldown**: nudge and restore.
- [ ] **S9-MO-08** — “Agent backups, in order” is empty (no Earlier / Later / Remove). Pass = the empty chain. **n/a** for those icon buttons.
- [ ] **S9-R-models** — Restart. Sentinel off. Restore on.

### Memory tab (`settings-memory`)

Click, restore, then sentinel **Recent turns kept**.

- [ ] **S9-ME-01** Enable memory
- [ ] **S9-ME-02** Long-term scope (Per project / All projects)
- [ ] **S9-ME-03** Only learn what I said
- [ ] **S9-ME-04** Minimum similarity
- [ ] **S9-ME-05** Same-chat recalls
- [ ] **S9-ME-06** Long-term recalls
- [ ] **S9-ME-07** Duplicate threshold
- [ ] **S9-ME-08** Always recall
- [ ] **S9-ME-09** New facts per turn
- [ ] **S9-ME-10** Fact length
- [ ] **S9-ME-11** Skip short messages
- [ ] **S9-ME-12** Recent turns kept (sentinel)
- [ ] **S9-ME-13** Memory in the prompt
- [ ] **S9-R-memory** — Restart. Sentinel matches. Restore.

### Tools & safety (`settings-tools`)

- [ ] **S9-TO-01** Default approval (Ask every time / Per chat / Per workspace). Restore **Ask every time**.
- [ ] **S9-TO-02** Apply edits. Open the select, land back on **Ask every time**.
- [ ] **S9-TO-03** Second-opinion check (sentinel)
- [ ] **S9-TO-04** hostile — Always allowed tools. Focus the field. Do not save `*`. Restore the previous lines.
- [ ] **S9-TO-05** Include selection
- [ ] **S9-TO-06** Include active file
- [ ] **S9-TO-07** Include problems
- [ ] **S9-TO-08** Allowed without asking (shell regex list). Add a nonsense line and remove it.
- [ ] **S9-TO-09** Always blocked. Same round trip.
- [ ] **S9-TO-10** Command timeout
- [ ] **S9-TO-11** Block network in the kernel (the hint says Linux bubblewrap; the toggle still persists)
- [ ] **S9-TO-12** Kernel memory limit
- [ ] **S9-TO-13** Cell timeout
- [ ] **S9-TO-14** Model stall timeout
- [ ] **S9-R-tools** — Restart. Restore sentinel.

### Agent & compaction (`settings-agent`)

- [ ] **S9-AG-01** Max steps per turn (sentinel)
- [ ] **S9-AG-02** Check work before answering
- [ ] **S9-AG-03** Sub-agent depth
- [ ] **S9-AG-04** Parallel sub-agents
- [ ] **S9-AG-05** Cell output limit
- [ ] **S9-AG-06** Reasoning per step
- [ ] **S9-AG-07** Reasoning time per step
- [ ] **S9-AG-08** Stops in a row before giving up
- [ ] **S9-AG-09** Hand large messages to the REPL
- [ ] **S9-AG-10** History share of window
- [ ] **S9-AG-11** Compact at
- [ ] **S9-AG-12** Keep recent verbatim
- [ ] **S9-AG-13** Output reserve cap
- [ ] **S9-AG-14** In-turn compaction
- [ ] **S9-R-agent** — Restart. Restore sentinel.

### Local inference (`settings-local`)

- [ ] **S9-LO-01** Device
- [ ] **S9-LO-02** CPU threads
- [ ] **S9-LO-03** GPU memory headroom
- [ ] **S9-LO-04** Context cap
- [ ] **S9-LO-05** Max output tokens
- [ ] **S9-LO-06** Thinking (sentinel)
- [ ] **S9-R-local** — Restart. Restore sentinel.

### Appearance (`settings-appearance`)

Live chrome: flipping these moves the UI. Restore non-sentinels before the restart.

- [ ] **S9-AP-01** hostile — Look sample buttons **Secondary** and **Primary** have no click handler. Pass: they do not navigate or toast.
- [ ] **S9-AP-02** Chrome Sharp / Soft (sentinel is Soft for the restart only)
- [ ] **S9-AP-03** Palette Ink / Mist. Flip to Mist, see the preview line, return to Ink before restart.
- [ ] **S9-AP-04** App font (Inter / Playfair Display / Vazirmatn). Return to Inter.
- [ ] **S9-AP-05** Code font (JetBrains Mono / Vazirmatn). Return to JetBrains Mono.
- [ ] **S9-AP-06** Interface size
- [ ] **S9-AP-07** Chat size
- [ ] **S9-AP-08** Editor size
- [ ] **S9-AP-09** Terminal size
- [ ] **S9-AP-10** Editor line height
- [ ] **S9-AP-11** Terminal line height
- [ ] **S9-AP-12** Color scheme Dark / Light / System. Visit Light, return to Dark. (Palette command in S8 already round-tripped theme.)
- [ ] **S9-AP-13** Background. Type `#112233`, see the shell change, clear the field (empty = palette default).
- [ ] **S9-AP-14** Surface. Same round trip, then clear.
- [ ] **S9-AP-15** Text. Same round trip, then clear.
- [ ] **S9-AP-16** Accent. Same round trip, then clear.
- [ ] **S9-AP-17** Diff added. Same round trip, then clear.
- [ ] **S9-AP-18** Diff removed. Same round trip, then clear.
- [ ] **S9-AP-19** Activity bar Left / Right. Bar moves to the right edge (`data-edge="right"`). Return to Left before restart.
- [ ] **S9-AP-20** Editor minimap
- [ ] **S9-AP-21** Wrap lines in the editor
- [ ] **S9-AP-22** Diff layout Side by side / Inline
- [ ] **S9-AP-23** Ignore trailing whitespace in diffs
- [ ] **S9-AP-24** Wrap lines in diffs
- [ ] **S9-AP-25** Git badges in the explorer
- [ ] **S9-AP-26** Persona. Type `qc-wave2`, clear it before restart.
- [ ] **S9-R-appearance** — Restart on Chrome = Soft. Confirm. Set Sharp.

### Editor (`settings-editor`)

- [ ] **S9-ED-01** Tab size 2 / 4 / 8 (sentinel 4; QC file is currently 2)
- [ ] **S9-ED-02** Insert spaces
- [ ] **S9-ED-03** Detect indentation
- [ ] **S9-ED-04** Sticky scroll
- [ ] **S9-ED-05** Cursor style Line / Block / Underline
- [ ] **S9-ED-06** Cursor blinking
- [ ] **S9-ED-07** Line numbers
- [ ] **S9-ED-08** Render whitespace
- [ ] **S9-ED-09** Window zoom. Set 110, see the window zoom, set 100 before restart.
- [ ] **S9-ED-10** Breadcrumbs
- [ ] **S9-ED-11** Open editors
- [ ] **S9-R-editor** — Restart. Tab size 4. Set 2.

### Files (`settings-files`)

- [ ] **S9-FI-01** Auto save: Off / After delay / On focus change / On window change (sentinel After delay). After the restart proof, set Off before any further typing.
- [ ] **S9-FI-02** Auto save delay 500 / 1000 / 2000 ms. Return to 1000 ms.
- [ ] **S9-R-files** — Restart. Restore Off.

### Search (`settings-search`)

- [ ] **S9-SE-01** Case sensitive (sentinel)
- [ ] **S9-SE-02** Whole word
- [ ] **S9-SE-03** Regular expression
- [ ] **S9-SE-04** Exclude folders Default / Also hide .rlm. Return to Default (S3-S10 may have left it on hide).
- [ ] **S9-R-search** — Restart. Restore off.

### Terminal (`settings-terminal`)

- [ ] **S9-TE-01** Scrollback 1000 / 5000 / 10000 (sentinel 1000)
- [ ] **S9-TE-02** Cursor style Block / Underline / Bar
- [ ] **S9-TE-03** Profile: OS default plus shells from `pty:profiles`. Reselect the value you started with. Web still returns PowerShell and cmd stubs; the select is tickable.
- [ ] **S9-R-terminal** — Restart. Restore 5000.

### Skills & MCP (`settings-skills`)

- [ ] **S9-SK-01** novice — Project skills empty line, or a list of `/.rlm/skills` names. No remove button on project skills.
- [ ] **S9-SK-02** — **Add skill**. Name field becomes `qc-wave2` (the default `skill-N` is overwritten). Description `wave2`. Body `do nothing`. Enabled toggle flips and ends **on**. This row is the sentinel.
- [ ] **S9-SK-03** hostile — **Add MCP server**. Name `server-N`, transport stdio / http / sse (visit http, return to stdio), enabled stays **off** (new servers are created disabled). Command field round trip. **Remove** this server before the restart so it is not in the sentinel snapshot.
- [ ] **S9-R-skills** — Restart. `qc-wave2` still there, enabled. **Remove** it. Pass after remove: the skill is gone.

### About (`settings-about`)

- [ ] **S9-AB-01** novice — Version, Platform, Kernel sandbox, Secret storage, Data folder are read-only and non-empty. Electron data folder is the QC `RLM_USER_DATA`. Web version string contains `web`.
- [ ] **S9-AB-02** Check for updates automatically. Flip and restore. Leave it off for the restart.
- [ ] **S9-AB-03** Channel Stable / Beta (sentinel Beta)
- [ ] **S9-R-about** — Restart. Channel Beta. Set Stable.

### Memory screen

Activity **Memory**. This writes facts in the QC database. Use a unique string `wave2-fact` and delete it before you leave.

- [ ] **S9-MS-01** novice — Header counts (facts, chats, status). Empty copy “No memories yet” or a list. Both pass.
- [ ] **S9-MS-02** — **Add memory**. Type `wave2-fact`. Scope select (`fact-about`): **About you** and, when a workspace is open, **About &lt;project&gt; only**. Save as **About you**. Toast “Saved”. Card shows the text.
- [ ] **S9-MS-03** — Search `wave2-fact` filters to that card. Search `zzzz` shows “Nothing matches”. Clear the search.
- [ ] **S9-MS-04** pro — **Edit** on that card, change to `wave2-fact-edited`, save. **Delete** removes it.
- [ ] **S9-MS-05** — **Export** downloads `rlm-memory.json`. **Import**: choose no file (cancel the picker). Pass = dialog closed, list unchanged.
- [ ] **S9-MS-06** hostile — **Forget all**, cancel the confirm. Facts you did not mean to drop are still there. Leave the button unconfirmed.

### Team + Bug dialog

No hub in the QC user-data. Home, inbox, profile, and the bug dialog’s disabled submit are in scope. Host, join, create group, clone, issues, and pulls that need a connection are Electron-only real ops: one row marks them **n/a** unless a connection is already online. Do not turn hosting on.

- [ ] **S9-TM-01** novice — **Team hub** rail (`team-home`) and **Inbox** (`team-inbox`). Inbox empty state or an empty list. **Read all** if it is shown: click once.
- [ ] **S9-TM-02** — Profile name and email. Change them, **Save** (`team-save-profile`) enables only when dirty. Save, then set the previous name and email back and save again. **Copy SSH public key**: clipboard non-empty.
- [ ] **S9-TM-03** hostile — **Host a hub** (`team-host-toggle`) stays off. Pass: button shows the off label, no “host info” URL block from a hub you started.
- [ ] **S9-TM-04** hostile — **Join a hub**. Kind tabs (`team-kind-*`). Empty code: **Connect** (`team-connect`) disabled. Click it anyway. Toggle the token/code link (`Use token` / code). Clear the fields. Discovered row (`team-discovered`): **n/a** when none are listed.
- [ ] **S9-TM-05** — Hubs list empty: no Reconnect, Leave, or Create group. Pass = the empty hubs card. When a connection is already online, those buttons are **not** this queue (see TM-06).
- [ ] **S9-TM-06** — Real hub ops, Electron-only: create group, invite, share workspace, clone, code browser, issues, pull requests, merge, bug status. **n/a** with zero connections. Web: **n/a**. If a connection is online, do not drive them in Wave2; the team smoke script covers that lane.
- [ ] **S9-BG-01** novice — Open **Report a bug** from the git bug icon or the palette command. Dialog `bug-dialog`. Project select (`bug-target`) reads “Join a hub and a project first”.
- [ ] **S9-BG-02** — Fill **Title** `wave2 bug`, Severity (visit high, return to medium), Send-to (only the automatic option), File, Line, Summary, Error, Steps, Expected, Actual, Logs, Notes. Pass: fields hold text.
- [ ] **S9-BG-03** hostile — **Send report** (`bug-submit`) stays disabled with no target. Click it. Dialog remains. **Cancel**, then open again and close with the X. Click the backdrop: dialog closes.

---

## 10. Toast + Status bar

Do this after S9 sentinels are restored (dark theme, sharp chrome, zoom 100, activity bar left, auto save off, no `qc-wave2` skill).

- [ ] **S10-01** novice — Delete `qc-wave2` from the explorer (confirm). Electron: folder gone from disk. Web: **n/a** for disk; pass = confirm UI and no throw. Git badge should return to “only `.rlm/`” or whatever was dirty before the scratch folder.
- [ ] **S10-02** novice — Cause an info toast (click a breadcrumb). `role="status"`, accent background, up to four stacked. It dismisses on its own (~3.5s). Clicking the toast does not dismiss it early (no click handler).
- [ ] **S10-03** hostile — Cause an error toast (Git **Fetch** on Electron, or the web send path if you still have the composer draft). Error styling, longer hold (~7s). One console/log line only if the toast never appears.
- [ ] **S10-04** novice — Status bar git branch button. Opens Source control. Shows `master` and the dirty count when `.rlm/` is untracked.
- [ ] **S10-05** — **Agent model** (`status-agent-model`). Opens Settings. Label is FrogNano (local), not “no model”. Return with Explorer.
- [ ] **S10-06** — Kernel dot is not a button. Pass: text `kernel` plus a state word (ready / busy / down).
- [ ] **S10-07** — **Memory** button. Opens the memory screen. Status word matches the header. Return with Explorer.
- [ ] **S10-08** — **Close** (title bar). Last action. Workspace is clean of `qc-wave2` and of unsaved editors (save or discard first). Electron: window exits, no unsaved confirm. If the confirm appears, cancel, save, then Close. Web: close is a no-op; pass = click, page still usable. **n/a** for “process exited” on web.

---

## Automated coverage (inventory)

`pnpm test` from `d:\RLM\rlm-ide-src` is `vitest run` (`vitest.config.ts`). Include:

- `packages/*/test/**/*.test.ts`
- `apps/*/test/**/*.test.ts`

Node environment, 20s timeout. It does **not** launch Electron, click the renderer, or run `evals/`. There are no React component tests under `apps/desktop/test`.

### Wave2 vitest lane

```text
cd /d d:\RLM\rlm-ide-src
pnpm test
```

Leave unset: `HUB_LIVE`, `RLM_LIVE_OLLAMA`, `RLM_LIVE_MEMORY`. Those gates skip the live files. On this Windows host, `packages/adapters/test/shell.test.ts` is skipped (`skipIf(win32)`), and the llama “relative library links” case in `packages/hub/test/llama_release.test.ts` is skipped. Record the vitest summary line (passed / failed / skipped). A failed unit test fails the lane even when the click queue passed.

### `apps/desktop/test`

| File | Covers |
|---|---|
| `format_count.test.ts` | Activity-bar / git count badge and tooltip text |
| `run_tree.test.ts` | Agent output timeline forest (`buildRunForest`) |
| `agent_log_blocks.test.ts` | Agent code-log parser |
| `mcp_artifacts.test.ts` | MCP saved-artifact paths |
| `features.test.ts` | Skipped approvals, sub-agent stream, MCP command lines, MCP stdio, MCP http |
| `instance.test.ts` | `canonicalFolder`, folder locks, process helpers |
| `pty_shell.test.ts` | Windows shell profile helper |
| `memory.live.test.ts` | **Skipped** unless `RLM_LIVE_MEMORY` is set. Out of the Wave2 lane. |

### `packages/*/test`

| File | Covers |
|---|---|
| `packages/contracts/test/settings.test.ts` | Settings migration, workspace merge, appearance defaults, `resolvedTheme` |
| `packages/inference/test/prefill.test.ts` | Prefill chunk, CPU session options |
| `packages/inference/test/cpu.test.ts` | Physical core count |
| `packages/hub/test/llama_release.test.ts` | Version compare, asset pick, release list, unpack (one case skipped on win32) |
| `packages/hub/test/omniroute.test.ts` | OmniRoute helpers and a fake gateway |
| `packages/hub/test/hub.test.ts` | Repo refs, model profile, llama introspection, deploy targets, downloader |
| `packages/hub/test/live.test.ts` | **Skipped** unless `HUB_LIVE=1`. Out of the Wave2 lane. |
| `packages/core/test/guard.test.ts` | Reply guard, `stripThinking` |
| `packages/core/test/tool_executor.test.ts` | Tool de-duplication |
| `packages/core/test/cells.test.ts` | REPL cells |
| `packages/core/test/compactor.test.ts` | Budget, cut plan, session compactor, checkpoints |
| `packages/adapters/test/ollama.test.ts` | Ollama adapter (stubbed) |
| `packages/adapters/test/ollama.live.test.ts` | **Skipped** unless `RLM_LIVE_OLLAMA` is set |
| `packages/adapters/test/providers.test.ts` | OpenAI-compat quirks, Anthropic, router protocol, token estimates |
| `packages/adapters/test/skills.test.ts` | Skill files |
| `packages/adapters/test/failover.test.ts` | Failover chain and router HTTP |
| `packages/adapters/test/integration.test.ts` | Engine end-to-end with a scripted model (kernel + tools + memory) |
| `packages/adapters/test/long_tasks.test.ts` | Task board, wake-ups, compaction, model switch, step budget |
| `packages/adapters/test/provider_keys.test.ts` | Provider API keys |
| `packages/adapters/test/shell.test.ts` | **Skipped on win32** |
| `packages/team/test/hub.test.ts` | Team hub end-to-end against the in-process hub (not the IDE UI) |

### Evals that touch UI (not the vitest lane)

Run these only as separate lanes. Wave2 click work does **not** depend on them. Scripts that call a live model stay out of Wave2.

| Script | Wave2? | What it already clicks or drives |
|---|---|---|
| `evals/harness/toolbar-smoke.mjs` | optional, CDP, no model | Activity icons, sidebar, panel, agent, browser, maximize, new window. Needs an existing CDP port. |
| `evals/harness/phase-journey.mjs` | optional, CDP, no model | Workspace, search token, settings tabs (editor, files, search, terminal, appearance, tools), tab size, sticky scroll, zoom, auto save, local history, PTY profiles. Writes `docs/reviews/run-*`. |
| `evals/harness/toggle-agent.mjs` | optional, CDP | Toggle agent, panel mount. |
| `evals/ui-smoke.mjs` | **no** — live model (`EVAL_API_URL` / `EVAL_API_MODEL`) | Chat markdown (table, mermaid, html preview, canvas) and BrowserView screenshot/pick. |
| `evals/sections-run.mjs` | **no** — live model, plus it hosts a team hub | Every section in dark and light, after seeding git, chat, memory, hub, bug. |
| `evals/feature-check.mjs` | **no** — drives chat, browser, git, skills, sub-agent, approval, memory against a launched IDE | Overlaps S3–S7 with a live session. |
| `evals/attach-mcp-check.mjs` | **no** — MCP server + attachments | Composer attach path with a real tool call. |
| `evals/team-smoke.mjs` | separate Electron lane, no paid model | Two IDE instances: host, invite, clone, push, review, merge, bug route. This is the real-ops coverage that S9-TM-06 marks n/a. |
| `evals/live-chat.mjs`, `evals/glm-live-smoke.mjs`, `evals/scenarios/*` | **no** | Model dogfood, not the click queue. |

---

## Control-check count

Each `- [ ]` id is one check (pass, fail, or n/a), including rows that resolve to n/a on web.

| Surface | Ids | Checks |
|---|---|---|
| 1 Welcome + TitleBar | S1-01 … S1-14 | 14 |
| 2 Activity bar | S2-01 … S2-11 | 11 |
| 3 Explorer, Search, Git, Chats | S3-E 12, S3-S 10, S3-G 9, S3-C 5 | 36 |
| 4 Editor | S4-01 … S4-12 | 12 |
| 5 Bottom panel | S5 tabs 2, terminal 10, agent output 4, MCP 3, problems 2 | 21 |
| 6 Browser | S6-01 … S6-11 | 11 |
| 7 Agent + Composer | S7-01 … S7-11 | 11 |
| 8 Palette | S8-01 … S8-14 | 14 |
| 9 Settings, Memory, Team, Bug | 12 tab restarts included | 134 |
| 10 Toast + Status bar | S10-01 … S10-08 | 8 |
| **Total** | | **272** |

S9 breakdown: Models 9, Memory tab 14, Tools 15, Agent 15, Local 7, Appearance 27 (26 controls + restart), Editor 12, Files 3, Search 5, Terminal 4, Skills 4, About 4, Memory screen 6, Team 6, Bug dialog 3.
