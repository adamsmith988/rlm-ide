# UX / design-system control catalog

Read-only inventory for QC. Source of truth is renderer code under `apps/desktop/src/renderer/src/` plus `docs/DESIGN_SYSTEM.md` (§5 foundations, §6 states, §8 accessibility, §14.5 definition of done). No app code was changed and the running app was not clicked.

Date of code read: 2026-11-29. Design system draft: 1.0.0-draft (2026-11-25).

## How to use this catalog

Each row is one **control definition** (stable slug). Repeating instances (tree rows, chat rows, recent folders, MCP calls) are one slug. A later persona pass should hit the slug once on the happy path and again on the edges named in **Personas**.

| Persona | Apply when |
|---|---|
| **N** novice | Empty state, Escape, Cancel, double-click, blur-without-commit, Persian (Vazirmatn), long text, first-run with no folder |
| **P** pro | Happy path plus the shortcut in the row |
| **H** hostile | Only path, command, URL, markdown, or secret inputs. Try traversal, quotes, newlines, huge paste, `javascript:` / `file:` URLs, markdown injection, key material in the wrong field |

**Std** in the design column means the shared contract below. The cell adds only the checks that this control is likely to fail.

### Shared design contract (std)

From §5, §6, §8, §14.5. Score every interactive control against this, then the row-specific note.

- **Focus.** 2 px `--focus-ring` (`var(--text)`), offset 2 px, only after keyboard (`:focus-visible`). Hover must not replace the ring (ST-3). In a 24 or 28 px row the offset is −2 px so the ring is not clipped (ST-5). Text inputs show focus by turning the border `--text` and may use `outline: none` only for that (ST-4).
- **Name.** Visible text, `<label>`, `aria-label`, or `aria-labelledby` (COL-6, A11Y-7, DoD). Icon-only controls also need a Tooltip. `title=` alone is a review reject (§14.6). Decorative icons are `aria-hidden` (A11Y-8).
- **Tokens.** No raw hex or rgba in components (COL-8). Status is a word or icon plus colour (COL-4). `--text-faint` is never the only label, error, or placeholder (COL-2). A control whose border is its only edge uses `--border-control` (COL-5).
- **Type and size.** A role from §5.2, not `text-[Npx]` or `font-size: Npx` (TY-1). Nothing under 10 px; anything the user must act on is at least 11 px on Windows (TY-11). Paths, hashes, token counts, and terminal text use the code font and are never uppercase (TY-7). Pointer target at least 24×24; icon buttons should be 28×28 where space allows (SZ-2). Icon sizes only 12 / 14 / 16 / 20 / 24 (IC-2).
- **States.** Hover is `--state-hover`. Pressed is `--state-press`. Selected tabs and tiles invert (`--accent` / `--accent-ink`); selected rows use `--surface-2` (or the spec’s inverted rule for tabs). Disabled is opacity 0.45, no hover, not tabbable (current code often uses 0.35 or 0.4). Loading keeps the label and sets `aria-busy`.
- **Keys.** Tab order follows the visual order. Escape closes the top layer and returns focus to the opener (A11Y-2). Buttons and toggles take Enter and Space. Tabs, trees, menus, and listboxes follow §8.1. Shortcuts are written `Ctrl+Shift+P`, never `Ctrl P` (LY-22).
- **Persian.** Vazirmatn is a font axis (Settings → Appearance), not a layout direction. The UI is still LTR. Logical properties (CX-10) are not in the components. QC with Vazirmatn should look for clipping on headings, pills, and the title bar, including the preview strings `نمونه تیتر` and `نمونه رابط`.
- **Empty.** A panel with nothing to show has a title and a next step, not a blank scrollport.
- **Motion.** `prefers-reduced-motion` is global (MO-5). Do not animate width or height (MO-2). Panel drag has no transition (MO-4).

### Shell visibility

`App.tsx` paints TitleBar and StatusBar always (after settings load). With no workspace and activity not a full screen, the body is Welcome and the activity bar is hidden. Memory, Settings, Team, and Models hub replace the editor column but keep the activity bar. Explorer, Search, Git, and Chats are the sidebar and need a workspace. Palette, Bug dialog, and Toasts float above everything. Agent, browser, and the bottom panel are toggles and only exist in the workspace layout.

### Settings field contract

Used by every Settings row. Do not re-test the primitive; do test that the row’s value survives a reload.

| Primitive | Type | Commit | Keyboard | Name gap |
|---|---|---|---|---|
| `Toggle` | toggle | click flips and `updateSettings` immediately | Enter/Space on the `<button role="switch">` | `aria-labelledby` is on the wrapper, not passed into the switch (`labelledBy` is unused). The switch may be unnamed. |
| `Select` | select | click an option, then menu closes | Escape and outside click close. No Arrow Up/Down, Home, End, or typeahead. | Trigger can take `aria-label`; rows rely on the visible row label. |
| `Segmented` | toggle | click a `role="radio"` inside `role="radiogroup"` | No arrow-key roving tabindex | Group has no accessible name. |
| `Num` | input | Enter or blur. Clamp to min/max. Non-numeric reverts. Empty becomes null and the caller substitutes a default. | Enter commits | Unnamed except by the row label. |
| `Ratio` | input | `mouseup` / `keyup` only. Dragging without release does not save. | Arrow keys on the range, then keyup | Range has no name. Readout is percent, value is 0–1. |
| `Text` | input | Blur or Enter if changed | Enter commits | Placeholder is not a name (COL-2 / COL-6). |
| `Lines` | input | Blur. Split on newlines, trim, drop blanks. | — | Same. |
| `ListFilter` | input | Live filter, no settings write | — | `type="search"`, placeholder only, `data-testid="list-filter"`. |

---

## Dead code (not user-facing)

| File | Why it is not a surface |
|---|---|
| `components/terminal/AgentLogPanel.tsx` | Exported, never imported. The live agent log is the bottom **AGENT** tab (`RunInspector` in `BottomPanel.tsx`). |
| `components/settings/McpSection.tsx` | Exported, never imported. MCP configuration is **Settings → Skills & MCP** (`SkillsMcpSection`). The bottom **MCP** tab is live server status and call history, not this file. |

Do not file bugs against those two components unless a later change mounts them.

---

## 0. Shell

Global shortcuts are in `App.tsx` (`ctrl` or `meta`). They `preventDefault` when handled. They do not check whether a text field is focused, so they fire inside the composer, Monaco, and the terminal host unless the target stops them. Monaco also binds Ctrl+S itself.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| shell-shortcut-open-folder | shortcut | Open folder (Ctrl+O) | `pickFolder()`. Same as the title-bar folder button. | LY-22 plus-sign form. Must not steal an OS shortcut (A11Y-5). | P |
| shell-shortcut-quick-open | shortcut | Quick open (Ctrl+P) | Sets `palette: "files"`. | Hint text in the title bar is `Ctrl P` (space, no plus) — LY-22 defect. | P |
| shell-shortcut-commands | shortcut | Commands (Ctrl+Shift+P) | Sets `palette: "commands"`. Palette input is prefilled with `>`. | Same hint defect anywhere the chord is written with spaces. | P |
| shell-shortcut-save | shortcut | Save (Ctrl+S) | `saveTab(activeTab)` when a tab is active. No-op otherwise. | Editor also registers Ctrl+S on the Monaco instance. | P |
| shell-shortcut-sidebar | shortcut | Toggle sidebar (Ctrl+B) | Flips `sidebar`. | — | P |
| shell-shortcut-panel | shortcut | Toggle panel (Ctrl+J and Ctrl+`) | Flips `bottom`. Both chords do the same thing. | Empty-editor hint only mentions Ctrl+J. | P |
| shell-shortcut-agent | shortcut | Focus agent (Ctrl+L) | Sets `agent: true` and focuses `#composer` after 30 ms. Does not toggle closed. | Title-bar agent button toggles; this shortcut only opens. | P |
| shell-shortcut-new-chat | shortcut | New chat (Ctrl+Shift+N) | `newChat()`. | — | P |
| shell-shortcut-settings | shortcut | Settings (Ctrl+,) | Sets `activity: "settings"`. | — | P |
| shell-confirm-close-dirty | confirm | “You have N unsaved file(s). Close anyway?” | Main asks the renderer on close. Native `confirm`. Cancel leaves the window open. OK calls `window.closeOk()`. | Should be a Dialog (§9), focus trapped, Escape = cancel (A11Y-2). Native confirm is outside the token system. | N |
| shell-splitter-sidebar | splitter | (none) | Drag the 4 px hit area. Width starts at 264, clamp 180–520. Side depends on which edge is dragged. | Not a Splitter. No `role="separator"`, no value text, no keyboard, no double-click reset, not persisted (LY-1–LY-4). Min 180 vs `--panel-min` 160. | N, P |
| shell-splitter-bottom | splitter | (none) | Drag. Height starts at 220, clamp 100–600. | Same gaps. No label naming the panel. | N, P |
| shell-splitter-browser | splitter | (none) | Drag. Width starts at 560, clamp 340–1200. | Same gaps. | N, P |
| shell-splitter-agent | splitter | (none) | Drag. Width starts at 420, clamp 320–760. | `--panel-min` is 160; this panel refuses to go under 320. | N, P |

Title bar is `header.drag` (LY-19). There is no double-click handler to toggle maximise (LY-21 gap). Custom caption buttons are Min, Max, Close in that order (LY-17). Inactive-window dimming (LY-18) is not implemented in `TitleBar.tsx`.

---

## 1. Welcome

Shown only when there is no workspace and activity is not Memory, Settings, Team, or Hub. Activity bar is not on screen. Title bar still is, without the workspace cluster.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| welcome-open-folder | button | Open folder (`data-testid="welcome-open"`) | `pickFolder()`. | `btn-primary`, inline height 42 and padding, icon `size={15}` (IC-2). Heading is `text-[64px]` not the `display-lg` role (TY-1). | N, P |
| welcome-team-hub | button | Team hub (`welcome-team`) | `activity: "team"`. | Same inline sizing. | N |
| welcome-models-hub | button | Models hub (`welcome-hub`) | `activity: "hub"`. Destination is Hub, appendix. | Same. | N |
| welcome-settings | button | Settings | `activity: "settings"`. No test id. | Same. | N |
| welcome-open-model-manager | button | Open the Model Manager | Only if the agent role’s provider is `local_onnx` and a built-in model is not installed. Goes to Settings (Models is the default tab), not a deep link. | Underline text button. Card copy is the only label. | N |
| welcome-recent-folder | button | Folder name, path in mono under it | Up to 6 `recentWorkspaces`. Click calls `openWorkspace(path)`. | Long path truncates (LY-13) but full path is visible in the second line, not a tooltip. Grid `gap-2.5` is off the spacing scale (SP-2). | N, P |

Empty recent list: the Recent block is omitted. No empty-state sentence. Persian: the welcome title is English display type; check Vazirmatn clipping on the 64 px heading.

---

## 2. Title bar

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| titlebar-quick-open | button | “Search files, run commands” | Only with a workspace. Opens the file palette. | Pill (`rounded-full`) on a control that is not Button/Badge/Toggle/Segmented/send (SH-1). Text is `--text-faint` and it is the only label (COL-2). Hint `Ctrl P` violates LY-22. Icon 13 (IC-2). Height 24. | N, P |
| titlebar-open-folder | button | aria-label Open folder; title Open folder (Ctrl+O); `open-folder` | `pickFolder()`. | Icon 15. `title` plus aria-label; Tooltip primitive still missing. | P |
| titlebar-new-window | button | aria-label New window; `new-window` | `newWindow()`. | Icon 14. | P |
| titlebar-toggle-sidebar | button | aria-label Toggle sidebar; `aria-pressed` | Only with a workspace. Flips `sidebar`. Pressed state is inline `color: var(--text)`. | Should invert in a radius square per §7.1, not only recolour the glyph. | P |
| titlebar-toggle-panel | button | aria-label Toggle panel; `aria-pressed` | Flips `bottom`. | Same. | P |
| titlebar-toggle-browser | button | aria-label Toggle browser; `toggle-browser` | Flips `browser`. | Same. | P |
| titlebar-toggle-agent | button | aria-label Toggle agent; `aria-pressed` | Flips `agent`. Does not focus the composer (Ctrl+L does). | Same. | P |
| titlebar-minimize | button | aria-label Minimize | `api.window.minimize()`. | Order is min, max, close (LY-17). Hit size is whatever `.titlebar-btn` is; must be ≥ 24. | P |
| titlebar-maximize | button | aria-label Maximize | `api.window.maximize()`. Label does not switch to Restore. | LY-17 requires maximise or restore. | N, P |
| titlebar-close | button | aria-label Close window | `api.window.close()`, which may raise `shell-confirm-close-dirty`. | Close variant class `titlebar-btn--close`. | N, P |

---

## 3. Activity bar

`nav`, `data-testid="activity-bar"`, width `--activity-w`. `edge` is `left` or `right` from `appearance.activityBarSide`. Clicking the current sidebar activity toggles the sidebar. Clicking a different one selects it and opens the sidebar. Team, Hub, Memory, and Settings are full screens: the “on” style stays while that screen is showing.

Explorer, Search, Git, and Chats are hidden until a workspace is open. Team, Hub, Memory, and Settings are always shown.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| activity-explorer | button | aria-label Explorer; `activity-explorer` | Sidebar explorer. | Icon 16; spec is `--icon-20` and a 40×40 hit (§7.1). Selected treatment is `activity-btn--on` plus a rail, not an inverted `--r-sm` square. | N, P |
| activity-search | button | Search; `activity-search` | Sidebar search. | Same. | P |
| activity-git | button | Source control, plus “N changes” when dirty | Sidebar git. Badge is `formatCountBadge`. | Badge must not be colour-only (COL-4); the accessible name includes the count. | N, P |
| activity-chats | button | Chats; `activity-chats` | Sidebar chats. | Same icon-size note. | P |
| activity-team | button | Team hub, plus unread count | Full-screen team. Badge is unread. | Same. | N, P |
| activity-hub | button | Models hub; `activity-hub` | Full-screen hub (appendix). | Same. | N |
| activity-memory | button | Memory; `activity-memory` | Full-screen memory. | Sits after a flex spacer, with Settings. | N, P |
| activity-settings | button | Settings (Ctrl+,) | Full-screen settings, default tab Models. | Chord in the name uses a comma, which matches the shortcut. | P |

No roving tabindex (A11Y-1). Arrow keys do nothing. Long Persian labels are not shown; the buttons are icon-only, so Vazirmatn does not apply to the glyphs. Tooltips are `title=`.

---

## 4. Explorer

Header title is the workspace name or “Explorer”.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| explorer-new-file | button | title New file | Starts an inline name field at the workspace root (`kind: file`). | Icon-only, `title` only, icon 15. | N, P |
| explorer-new-folder | button | title New folder | Same for `kind: dir`. | Icon 14. | N, P |
| explorer-refresh | button | title Refresh | Bumps `treeVersion` and refetches. | Icon 14. | P |
| explorer-open-editor-row | button | File title; title=full path | Section hidden when `editor.openEditors` is false or there are no file/diff tabs. Click focuses the tab. Row is a `div` with `onClick`, not a button (§14.6). | Selected row is raw `var(--surface-3)`. Dirty is a dot that becomes a close icon on hover only. | N, P |
| explorer-open-editor-close | button | title Close | Stop-propagation. If dirty, native confirm `Discard unsaved changes to {title}?`. Then `closeTab`. | Hit target is 16×16 (under SZ-2). Close icon is 12. Keyboard users cannot reach it if the row is not tabbable. | N |
| explorer-confirm-discard | confirm | Discard unsaved changes to {title}? | Shared wording with editor tab close. Cancel keeps the tab. | Native confirm. | N |
| explorer-tree-row | button | File or folder name | Dir toggles expand. File calls `openFile`. Right-click opens the context menu. Deleted git paths are listed with a strikethrough colour. | `div` click. Indent 12 px (LY-12). Git colour for add/delete is colour-only except modified, which also shows `+−`. COL-4 miss on add/delete. Chevron animates `transform` (allowed). | N, P |
| explorer-rename-input | input | (no label) defaultValue = current name | Enter renames via `fs:rename` and refreshes. Escape or blur cancels without writing. | Blur-cancels is the novice trap. No `aria-label` (COL-6). Border must be `--border-control` (COL-5). | N, H |
| explorer-menu-new-file | menu | New file | Dirs only. Expands the dir and shows the name field inside it. | Menu is a `card` at `z-50` (EL-1 wants `--z-dropdown`). Closes on any window click. No arrow keys, no Escape handler of its own. | P |
| explorer-menu-new-folder | menu | New folder | Same for a directory. | Same. | P |
| explorer-menu-rename | menu | Rename | Switches the row into `explorer-rename-input`. | Same. | N, P |
| explorer-menu-copy-path | menu | Copy path | `clipboard.writeText(entry.path)`. No toast. | Path is the workspace-relative path. | P, H |
| explorer-menu-delete | menu | Delete | Native confirm `Delete {path}?`, then `fs:delete`. | Danger colour `--err`. | N, H |
| explorer-confirm-delete | confirm | Delete {path}? | Cancel does nothing. | Native confirm. Hostile path should be shown in full, not executed as HTML. | N, H |
| explorer-new-name-input | input | placeholder “file name” or “folder name” | Enter with a non-empty trim calls `fs:create`. Files then open. Escape or blur cancels. Empty Enter does nothing. | No aria-label. Error toast on failure. | N, H |

---

## 5. Search

Search runs 250 ms after the query changes, minimum 2 characters, max 500 hits. Options are the same settings object as Settings → Search.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| search-toggle-replace | button | title Show replace / Hide replace; `aria-expanded` | Toggles the replace row. | Icon 12 as the only content (IC-3 forbids an icon under 16 as the only content). | N, P |
| search-query | input | placeholder Search | Live search. Under 2 characters clears hits. | No aria-label (COL-6). Placeholder is `--text-faint` risk if the class uses faint for the placeholder. | N, P, H |
| search-match-case | toggle | Aa; title Match case; `aria-pressed` | Flips `search.caseSensitive` and re-runs. | Short label is fine (TY-6). | P |
| search-whole-word | toggle | ab; title Match whole word; `aria-pressed` | Flips `wholeWord`. | Same. | P |
| search-regex | toggle | .*; title Use regular expression | Flips `regex`. Invalid regex is caught and the line is shown unhighlighted; search errors toast. | Hostile regex should not hang the UI. | P, H |
| search-replace-query | input | placeholder Replace | The replacement string. Not expanded until the chevron is on. | No aria-label. | N, H |
| search-replace-one | button | Replace; title Replace selected | Disabled until a hit is selected, a query exists, and a replace is not already running. Confirm, then `fs:replaceInFiles` for that hit. | Confirm copy: `Replace N occurrence(s)?` with N = 1. | N, P |
| search-replace-all | button | All; title Replace all | Disabled when there are no hits. Confirm for every current hit. | Label “All” is vague; title carries the meaning. | N, P, H |
| search-exclude | select | title Folders to exclude | `default` or `hideRlm` (also hide `.rlm`). Native `<select>`, not the settings Select. | Native popup is off-token. | P |
| search-hit | button | Line number and snippet | Selects the hit and `openFile(path, { line })`. | Mark highlight uses `bg-ink` / `text-bg`. Long lines truncate. | N, P, H |
| search-confirm-replace | confirm | Replace / Replace all N occurrences? | Cancel leaves files untouched. Success toasts `Updated N file(s)` and reloads clean open tabs only (dirty tabs are left alone). | Native confirm. | N |

Empty: query shorter than 2 characters shows no status line. Zero hits still shows “0 results in 0 files”. No illustrated empty state.

---

## 6. Git

If `git.branch` is missing, the panel is the empty state below and the rest of the controls are absent.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| git-open-team-empty | button | Open Team hub | Empty state when the folder is not a repo. | `panel-empty` title “Not a git repository” plus hint. | N |
| git-report-bug | button | title Report a bug to the team | `reportBug({})` opens Bug dialog. | Icon-only, title only, icon 14. | P |
| git-refresh | button | title Refresh | Reloads status and branches. | Same. | P |
| git-branch | select | (no aria-label); `git-branch` | Lists branches with ahead `↑` and behind `↓`. Change checks out (`create: false`) and toasts `Switched to {name}`. | Native select. | N, P |
| git-new-branch | button | title New branch; `git-new-branch` | Replaces the select with the name field. | Icon 14 inside a 28 px hit. | P |
| git-branch-name | input | placeholder feature/my-change; `git-new-branch-name` | Spaces become hyphens as you type. Enter with a non-empty trim creates and checks out, then closes the field. Escape clears the field without creating. | No aria-label. Hostile branch names (dots, `..`, leading slash) go to git. | N, H |
| git-branch-cancel | button | Cancel | Clears the new-branch field. | — | N |
| git-pull | button | Pull; `git-pull` | `team:git` op `pull`. Disabled while any git op is busy. Chip shows behind count. | Busy label becomes `…`. | P |
| git-push | button | Push; `git-push` | op `push`. Chip shows ahead count. | Same. | P |
| git-fetch | button | Fetch | op `fetch`. No success toast (pull and push toast). | — | P |
| git-team-link | button | `{group}/{project}` or “Not on a team hub” | Linked: opens Team on that project. Unlinked: opens Team home. | 11 px text. Unlinked uses `--text-faint` as the only label (COL-2). | N |
| git-message | input | placeholder Message on {branch}; `git-message` | Commit message. Not submitted with Ctrl+Enter. | Textarea, no aria-label. | N, P, H |
| git-commit | button | Commit · {count}; `git-commit` | Disabled when the message is blank, there are no files, or an op is busy. `git:commit` with `paths: []` (all). Clears the message on success. | Primary, height `--ctl-28`. | P, H |
| git-file | button | File name, directory, status letter | Opens a read-only diff tab (`git:show` vs working tree). Title is the status word plus path. | Letter colour is paired with the letter (COL-4). Empty list copy is “No changes.” | N, P |

---

## 7. Chats

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| chats-new | button | title New chat (Ctrl+Shift+N) | `newChat()`. | Icon-only. | N, P |
| chats-row | button | Chat title and timestamp, or “running…” | `div` click. Selects the chat and opens the agent panel. Double-click starts rename. | Selected row inverts accent / accent-ink. Running uses a pulse, not colour alone. | N, P |
| chats-rename | input | (no label) defaultValue = title | Enter `chat:rename` and refresh. Escape or blur cancels without saving. | Blur-cancels. Long titles truncate when not editing. | N, H |
| chats-delete | button | title Delete chat | Confirm `Delete "{title}"?`. If it was selected, selection clears. | Icon opacity 0 until hover. Not keyboard-reachable if the row is not tabbable (LY-15). | N |
| chats-confirm-delete | confirm | Delete "{title}"? | Cancel keeps the chat. | Native confirm. | N |

Empty copy: “No chats yet.” No action in the empty text (the header plus still works).

---

## 8. Editor area

One pane, or two when split. Right-click a tab while split moves it to the other group. Middle-click closes. There is no keyboard tab strip.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| editor-tab | tab | File or diff title; title = path, plus “right-click to move” when split | `div` click focuses the tab. Diff titles are italic. | Height 30, max-width 220 (`--tabs-max-w`). Not a tablist (A11Y-1, A11Y-6). | N, P |
| editor-tab-close | button | (no accessible name) | Confirm if dirty, then `closeTab`. Middle-click on the tab closes without that button and **without** the dirty confirm. | 16×16 hit. Dirty dot is colour-only until hover. Middle-click bypass is a novice footgun. | N |
| editor-tab-move | menu | (context menu is immediate, no menu UI) | Right-click while split moves the tab to the other group. No menu is drawn. | Discoverable only from the title tooltip. | P |
| editor-confirm-discard | confirm | Discard unsaved changes to {title}? | Same string as the explorer open-editors close. | Native confirm. | N |
| editor-preview | button | Preview | Only on the primary pane (or the only pane) when the active file matches `.html`, `.htm`, or `.svg`. Saves first if dirty, then `openInBrowser(path)`. | Title explains the save. | P |
| editor-split | button | title Split editor / Close editor split | `toggleSplit()`. Hidden on the secondary pane. | Icon-only. Inline SVG, not `ui/icons.tsx`. | P |
| editor-breadcrumb | button | Each path segment | Hidden when `editor.breadcrumbs` is false. Click toasts the partial path (last segment toasts the full path). Does not navigate. | 11.5 px. Buttons have `title` = path. | N, P |
| editor-monaco | input | (Monaco textbox) | File tabs that are not binary. Options come from Settings → Editor and Appearance (font, wrap, minimap, sticky scroll, cursor, whitespace, line numbers). Selection is pushed to the agent (truncated at 8000 chars). | Binary tabs show “Binary file — not shown.” Theme follows palette dark/light. Ctrl+S saves. Monaco’s own find, goto, and command palette are Monaco’s, not this catalog. | N, P, H |
| editor-report-bug | menu | Report a bug on this line to the team | Monaco context-menu action `rlm.reportBug`. Prefills file, line, and a nearby diagnostic. | Only via the editor context menu. | P |
| editor-diff-revert | button | Revert | Only when the diff has an `editId`. `edits:resolve` accept false, toast “Edit reverted”, close the tab. | Read-only diff. | N, P |
| editor-diff-keep | button | Keep | accept true, toast “Edit kept”, close the tab. | Primary, height `--ctl-24` which is tight for a primary (SZ-1 wants 32). | P |

Empty editor (no tab): “Nothing open”, short hint, and a static list of chords (Quick open, Commands, Ask the agent, New chat, Toggle terminal). Those lines are not buttons. Chords are written `Ctrl+P` here (correct) unlike the title-bar pill.

---

## 9. Bottom panel

Tabs are ordinary buttons, not a tablist. Problems label includes the diagnostic count.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| bottom-tab-terminal | tab | TERMINAL | Selects the terminal page. The terminal stays mounted when another tab is showing (`active` flag). | Uppercase label (TY-6, three words or fewer — one word, ok). Active style is `panel-bottom__tab--on`. Spec §7.1 wants an accent pill. | P |
| bottom-tab-agent | tab | AGENT | `RunInspector`. This is the real agent log. | Same. | P |
| bottom-tab-mcp | tab | MCP | Live MCP status and calls. Not Settings. | Same. | P |
| bottom-tab-problems | tab | PROBLEMS or PROBLEMS (N) | Diagnostics from Monaco markers. | Count in the label, not colour-only. | N, P |
| bottom-close | button | aria-label Close panel; title Close panel | `bottom: false`. | 24 px hit, icon 12 (IC-3). | P |

### 9.1 Terminal

Sessions start as one shell. Killing the last session replaces it with a fresh one. Profiles come from `pty:profiles`.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| term-session | tab | Short shell name (ps, pwsh, cmd, …) plus cwd | Click selects. Double-click starts rename. | Title tooltip. Horizontal or vertical list. | N, P |
| term-rename | input | (no label) | Enter commits a custom title (sliced to 18 characters on display). Escape cancels. | No aria-label. | N, H |
| term-pin-list | button | aria-label Pin to top; title Unpin from top when pinned | Reorders the session to the top of the list. | Icon-only. | P |
| term-pin-agent | button | aria-label Pin as Agent terminal | Pins this PTY as the one the agent uses. Toasts “Pinned as Agent terminal” or “Agent terminal unpinned”. | Same. | P |
| term-session-close | button | aria-label Close {title} | Kills that session. | — | N, P |
| term-drag | button | title Drag to reorder; aria-hidden on the grip | Drag sessions to reorder. | Grip is `aria-hidden`, so there is no keyboard alternative (A11Y-4). | P |
| term-find | input | placeholder Find | Enter finds next, Shift+Enter finds previous. Escape closes the find bar. | No aria-label. | N, P, H |
| term-find-case | toggle | Aa; title Match case | Native checkbox. | Checkbox is not the settings Toggle. No programmatic name beyond the title on the label. | P |
| term-find-prev | button | title Previous | `findPrev`. | 24 px, icon 11 (IC-2, IC-3). | P |
| term-find-next | button | title Next | `findNext`. | Same. | P |
| term-layout | button | aria-label Toggle session list layout | Toggles horizontal tabs vs vertical list. Title flips with the mode. | — | P |
| term-find-toggle | button | aria-label Find | Shows or hides the find bar. | — | P |
| term-clear | button | aria-label Clear | Clears the focused xterm scrollback on screen (not the PTY). | — | P |
| term-copy | button | aria-label Copy | Copies the xterm selection. | — | P |
| term-scroll-end | button | title Scroll to bottom | No aria-label. | Title only. | P |
| term-restart | button | title Restart | Restarts the focused PTY. | Title only. | N, P |
| term-split | button | title Split / Unsplit | Second pane. No aria-label. | Title only. | P |
| term-new | button | aria-label New terminal | Toggles the profile menu. | — | N, P |
| term-profile | menu | Profile label | `addSession(profileId)` and closes the menu. Outside click closes. | Menu is not arrow-key operable. | P |
| term-kill | button | title Kill terminal | Kills the focused session. No aria-label. | Title only. | N, P |
| term-restart-dead | button | (button text from the exited banner) | When the PTY has exited, a Restart button calls the same restart. | Confirm the banner is readable, not colour-only. | N |
| term-pty | input | xterm textarea | Keystrokes go to the shell. This is the hostile command surface. | Font and line height come from Appearance. ANSI colours should follow the terminal theme (§11.3). | N, P, H |

### 9.2 Agent output (bottom AGENT tab)

Not `AgentLogPanel`. Modes: Timeline, Detail, Code. Filters (hidden in Code mode): All, Subs, Tools, Code.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| agentout-mode | tab | Timeline, Detail, Code | Switches the view. Not a tablist. | `panel-seg`. | P |
| agentout-filter | toggle | All, Subs, Tools, Code | Filters the run tree. Hidden when mode is Code. | Same. | P |
| agentout-node | button | kind word + label | Selects the node. Indent 12 px per depth. | Status dot is colour plus the status word in the detail pane. The tree dot is colour-heavy. | N, P |
| agentout-jump | button | Jump to chat | Scrolls the agent panel to the turn, cell, call, or sub-agent (`rlm-jump-block`). | — | P |
| agentout-code-filter-toggle | button | title Filter | Toggles the code-log filter field. | 24 px, icon 12. | P |
| agentout-code-filter | input | placeholder Filter code log | Filters parsed agent-log blocks. No Escape handler. | No aria-label. | N, H |
| agentout-code-clear | button | title Clear | Sets `agentLog` to `""` and toasts “Agent log cleared”. | No confirm. | N |
| agentout-code-copy | button | title Copy | Copies the visible code log. | Title only. | P |

Empty tree: “No runs yet. Agent turns appear here with sub-agents and tools.” No chat: “No chat selected”.

### 9.3 MCP (bottom tab)

Polls status, activity, and output dir every 1.5 s. This is observation, not configuration.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| mcp-filter-toggle | button | title Filter | Toggles the filter field. Escape in the field closes it. | Icon 12, 24 px hit. | P |
| mcp-filter | input | placeholder Filter server / tool | Substring match on server, tool, preview, args. | No aria-label. | H |
| mcp-clear | button | title Clear activity | `mcp:clearActivity`, clears the list. No confirm. | — | N |
| mcp-refresh | button | title Refresh | `mcp:refresh` and replaces the server list. | — | P |
| mcp-reveal-dir | button | title Reveal outputs folder | `shell:reveal` on the output dir. Without a workspace, toasts an error. Falls back to the parent folder. | — | N, P |
| mcp-open-settings | button | Open Settings → Skills & MCP | Empty servers state. Sets activity to settings. Does not select the Skills tab (settings tab state is local and always starts on Models). | The label promises a tab the code does not open. QC should treat that as a bug. | N |
| mcp-call | button | server, tool, ok/err, duration, time | Expands request and effect. | Status word ok/err plus a coloured dot. | N, P |
| mcp-open-file | button | Open | `shell:openPath` on the saved artifact. | — | P, H |
| mcp-reveal-file | button | Reveal | `shell:reveal` on that path. | — | P, H |

Empty calls: “Waiting for agent MCP calls” plus a hint. Args and text are `<pre>` (not HTML), which is the right hostile default.

### 9.4 Problems

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| problems-severity | toggle | All, Errors, Warnings | Filters Monaco markers. Info is only in All. | Segment buttons, not a tablist. | P |
| problems-copy | button | title Copy all | Copies `SEVERITY path:line message` lines. Disabled when the filtered list is empty. Toasts “Copied”. | Disabled button has no wrapper tooltip (ST-6). | P |
| problems-row | button | message and `path:line` | `openFile` at the line. | Severity is a glyph plus the filter context. Colour is `--err` or `--warn`. | N, P |

Empty: “No problems in open files” and a hint.

---

## 10. Browser

The page is a native view positioned over the host box. Palette open hides it. Controls are the Chromium-style chrome around that view.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| browser-tab | tab | Page title or “New tab” | `browser:tab` select. | Pill, max-width 160. Not a tablist. | P |
| browser-tab-close | button | (no name) | `browser:tab` close. Opacity 0 until hover. | 16×16, icon 10 (IC-2, IC-3, SZ-2). | N |
| browser-new-tab | button | title New tab | `browser:tab` new. | Icon 13. | P |
| browser-back | button | title Back | Disabled at opacity 0.35 when `canGoBack` is false (spec is 0.45). | — | P |
| browser-forward | button | title Forward | Same for forward. | — | P |
| browser-reload | button | title Stop or Reload | Stop while loading, else reload. | — | P |
| browser-url | input | placeholder Search or enter a URL or project file; id `browser-url` | Submit navigates. Focus selects all. Escape restores the current URL and blurs. `rlm-preview://` displays as “Chat preview”. | No aria-label. Pill field (SH-1). Hostile URL surface. | N, P, H |
| browser-screenshot | button | title Screenshot to chat | Disabled until a page is open. Attaches a screenshot to the composer and toasts. | — | P |
| browser-pick | button | title Pick an element… / Cancel picking (Esc) | Toggles element pick. A picked element is attached to the chat. | Pressed style is raw inverted colours, not a token state. Banner tells the user Esc cancels. | N, P |
| browser-console | button | title Page console; `browser-console-toggle` | Toggles a 160 px console. Label is `{}`. | Icon text, not an aria-label. | P |
| browser-devtools | button | title Inspect (DevTools) | `browser:command` devtools. | — | P |
| browser-external | button | title Open in system browser | Disabled unless the URL is `http:` or `https:`. | — | P, H |
| browser-close | button | title Close browser | Closes the view and hides the panel. | — | P |
| browser-console-copy | button | title Copy console | Copies `level: text` lines. Toasts “Console copied” or “Console is empty”. | — | P |
| browser-project-page | button | Project html path | Start page, up to 8 html files. Navigates to that path. | Pill, long paths can overflow. | N, P, H |
| browser-quick-host | button | localhost:3000, localhost:5173, developer.mozilla.org | Start-page shortcuts. `onGo` passes the string through. | Three fixed buttons. | N |

Start page empty of project files: the html chips are omitted; the three host buttons remain. Banner shows agent activity, pick instructions, or `st.error` in `--err`.

---

## 11. Agent panel and composer

Panel is a `<section class="agent-panel">`. Hidden until `agent` is on and a workspace layout is showing. Composer is disabled with placeholder “Open a folder to start” when there is no workspace; starter tiles are hidden in that case.

### 11.1 Chrome, transcript, pins, tasks

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| agent-model | select | title Agent model | Native select of `agentPickerModels`. Change calls `selectAgentModel`. | Native popup. Max-width 150, label truncates. | P |
| agent-export-md | button | title Export this chat as Markdown | Disabled with no chat. Downloads `{title}.md`. | Icon-only. | P |
| agent-export-json | button | title Backup this chat as JSON | Downloads `{title}.json` (the backup string). | Same. | P |
| agent-new-chat | button | title New chat (Ctrl+Shift+N) | `newChat()`. | Same. | N, P |
| agent-sub-chip | button | “done/failed/running · {task}” | Toggles which sub-agent the sub-chat box targets. Click again clears. | Task sliced to 28 chars. | N, P |
| agent-starter | button | Explain this codebase; Find and fix a bug; Write tests for the open file; Build a small app from scratch | Empty transcript only. Sends that string immediately. | `tile`, inline `fontSize: 10` (under TY-11 for an action). | N |
| agent-copy-user | button | title Copy message | Copies the raw user text (including skill/mode preface). Hover-only opacity. | 24 px, icon 12. Off the keyboard tab order if opacity and absolute position still leave it tabbable — it is tabbable, which is correct, but invisible until focus. | P |
| agent-feedback-up | button | title Good answer | Toggles `chat:feedback` up. Click again clears. Shown when the turn is finished. | 24 px, icon 13. Colour change is not the only sign if the title is exposed; there is no aria-pressed. | P |
| agent-feedback-down | button | title Bad answer | Same for down. | Same. | P |
| agent-copy-answer | button | title Copy answer | Copies the assistant’s final text. | Same. | P |
| agent-sub-input | input | placeholder Message this sub-agent; id `subchat-{agentId}` | Shown when a sub-agent chip is open. Enter sends a wrapped “continue this sub-agent” turn. Disabled while the parent turn runs, placeholder “Wait for the current turn to finish”. | No aria-label. | N, P, H |
| agent-sub-send | button | Send | Same submit. Disabled when empty or the parent is running. | — | P |
| pin-toggle | button | Hide, or “N pinned”, or Pin | Only rendered when a goal or other pin exists. Expands constraints and decisions. | 10.5 px on an inverted `bg-ink` card. “Goal” eyebrow is 9.5 px (under TY-2). | N |
| pin-goal | input | title Double-click to edit | Double-click the quote to edit. Enter blurs and saves. Shift+Enter inserts a newline. Blur saves. Empty text deletes. | The quote is a `div` with double-click, not a button. | N |
| pin-remove | button | (no name) close icon | Deletes that constraint or decision (`pinned:delete` via empty text). Hover-only. | No confirm. | N |
| pin-add | button | Add constraint or decision | Shows the kind select and text field. | — | P |
| pin-kind | select | constraint / decision | Native select on the inverted card. | Off-token (`bg-bg/10`). | P |
| pin-text | input | (no placeholder) | Enter saves. Escape cancels. | No aria-label. | N, H |
| task-toggle | button | Task, progress, goal; Show/Hide | Expands the step list. | Eyebrow 9.5 px. | N, P |
| task-cancel | button | Cancel | Cancels a scheduled wake-up. No confirm. | 10.5 px. | N |

`ContextMeter` is status, not a control (`title` with usage numbers, `data-testid="context-meter"`). Live activity text (“Waiting for your approval”, “Thinking”, …) is status. It is not in an `aria-live` region; streamed text must not be live (A11Y-11). Turn status should be one polite `role="status"` (A11Y-12) — not present on the panel.

### 11.2 Composer

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| composer-input | input | id `composer`; placeholder Ask, plan, or build… or Send follow-up | Enter sends. Shift+Enter newline. Disabled placeholder is the reason string. Paste of an image attaches it. `@` opens file mentions. `/` opens the slash menu. Grows to 220 px. | No aria-label (COL-6). Placeholder must not be faint-as-only-label if it is the instruction. Border `--border-control` (COL-5). Focus ring is border-ink via `focus-within`. | N, P, H |
| composer-attach | button | title Attach, skills, and tools; `attach` | Toggles the plus menu. Icon rotates 45° when open. | Disabled with the composer. | N, P |
| composer-menu-search | input | placeholder Search skills, context, chats... | Filters the menu. Typing here also rewrites the `/query` in the composer when the menu was opened with a slash. | No aria-label. Menu is not `role="listbox"`. | N, P, H |
| composer-menu-back | button | Back | From Model, Skills, or MCP panes back to main. | — | N |
| composer-menu-item | menu | See the menu table | Arrow Up/Down move the highlight, Enter or Tab runs it, Escape closes. Mouse highlight follows hover. | Highlight is `--surface-2`, not inverted. Mode icons use raw hex, not `--mode-*` (COL-8). | N, P |
| composer-mention | menu | File name and path | `@` query, up to 8 files. Enter or Tab inserts `@path `. Escape closes. | Not a listbox. | P, H |
| composer-detach | button | title Remove | Removes one attachment chip. | 20×20 hit (under SZ-2), icon 11. | N |
| composer-clear-mode | button | title Clear mode; label is Plan, Debug, Multitask, or Ask | Clears the mode preface. | Pill. Mode colour is a raw hex on the icon. | N, P |
| composer-clear-skill | button | title Clear skill; `skill-chip` | Clears the skill preface. | Skill name can be long. | N |
| composer-model | button | title Model; visible model label | Opens the plus menu on the model pane. | Truncates at 140 px. | P |
| composer-stop | button | title Stop | Shown instead of Send while a turn runs. `stopTurn()`. | 34×34 circle. Stop is not `aria-label`. | N, P |
| composer-send | button | title Send (Enter) | Sends. Visually dimmed at opacity 0.4 when there is nothing to send, but the button is still clickable and submit no-ops. | Opacity dim is not the disabled attribute (ST disabled). Circle send is an allowed pill (SH-1). | N, P |

Slash / plus menu rows when the query is empty:

| id | type | label | expected behavior | personas |
|---|---|---|---|---|
| composer-mode-plan | menu | Plan — Generate an implementation plan | Sets mode. Preface forbids edits. | P |
| composer-mode-debug | menu | Debug — Pinpoint the root cause | Sets mode. | P |
| composer-mode-multitask | menu | Multitask — Orchestrate subagents | Sets mode. | P |
| composer-mode-ask | menu | Ask — Answer without edits | Sets mode. | P |
| composer-menu-files | menu | Files | Closes the menu and opens the OS file dialog (`dialog:openFiles`). | P, H |
| composer-menu-skills | menu | Skills | Opens the skills pane. | P |
| composer-menu-model | menu | Model | Opens the model pane. Choosing one calls `selectAgentModel`. | P |
| composer-menu-mcp | menu | MCP | Lists enabled and disabled servers. Choosing one inserts `Use the {name} MCP server. ` | P |
| composer-menu-manage-skills | menu | Manage skills / Add a skill | Closes menu, `activity: "settings"` (lands on Models, not Skills). | N |
| composer-menu-manage-mcp | menu | Manage MCP servers / Add an MCP server | Same settings jump. | N |

With a query, the menu also lists matching skills, up to 6 project files (attach), and up to 4 chats (select that chat). Cap 12 rows.

Send payload: optional skill preface, optional mode preface, then the typed text, plus `@` mentions passed separately. If send fails, the typed text is restored.

### 11.3 Blocks inside a turn

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| block-disclosure | button | Tool name, thinking, memory, sub-agent task | Toggles the body. Thinking shows a token estimate. | Chevron 12. Error tone is colour plus the word in the sub-agent case. | N, P |
| block-open-saved | button | Open | On a tool result that saved a file. `shell:openPath`. | — | P, H |
| block-reveal-saved | button | Reveal | `shell:reveal`. | — | P, H |
| block-review-diff | button | Review | Opens a diff tab with before/after and `editId` so Keep / Revert appear. | This is the accept-in-tab path. It is a separate tab, not an inline accept. | N, P |
| approval-once | button | Allow once | `chat:approve` remember `once`. | Primary. Disabled when resolved or skipped. | N, P |
| approval-chat | button | This chat | remember `session`. | — | P |
| approval-workspace | button | Always here | remember `workspace`. | Broad allow. Novice should see that it persists. | N |
| approval-deny | button | Deny | `approved: false`. | Danger, `ml-auto`. | N, P |
| block-compaction | button | Earlier conversation summarized / Working notes compacted | Toggles the checkpoint markdown. | Faint 11 px. | N |
| block-subagent-chat | button | Chat; `subagent-chat` | Opens that sub-agent’s chip (`onOpenSub`). Does not sit inside the disclosure toggle button. | Pill. | P |

Approval errors toast and re-enable the buttons. Resolved state is the word Allowed, Denied, or Skipped plus colour.

Markdown in the transcript is `ui/Markdown.tsx`. Hostile markdown is rendered there; QC should check that raw HTML and scripts do not execute (the component’s own rules). Not a separate control.

---

## 12. Palette

`fixed` scrim, `z-50` (should be `--z-modal`). Clicking the scrim closes. Clicking the card does not.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| palette-scrim | button | (no name) | Mouse-down on the backdrop closes and does not run a command. | No Escape on the scrim itself; Escape is on the input. Focus is not restored (A11Y-2). | N |
| palette-query | input | placeholder Go to file ( > for commands ) or Run a command | Autofocus. `>` prefix is command mode. Arrow Up/Down move selection, Enter runs and closes, Escape closes. | No aria-label, not a listbox. Hint uses spaces in command subtitles (`Ctrl O`). | N, P |
| palette-file | menu | File name; hint is the path | Up to 60 fuzzy matches. Runs `openFile`. Empty copy: “No matching files” or “Open a folder first”. | Selected row inverts. | N, P, H |
| palette-history-prompt | input | Native `prompt`: Local history — {title} | Only from the history command. Enter a 1-based index. Cancel or blank aborts. Bad number toasts “Invalid selection”. Restores file contents and marks the tab clean. | `window.prompt` is outside the design system. | N, H |

Command rows (`palette-cmd-*`), all type `menu`. They run after the palette closes.

| id | label | behavior | personas |
|---|---|---|---|
| palette-cmd-open | Open folder… | `pickFolder()`. Hint Ctrl O. | P |
| palette-cmd-open-new | Open folder in new window… | `pickFolder({ newWindow: true })`. | P |
| palette-cmd-new-window | New window | `newWindow()`. | P |
| palette-cmd-new-chat | New chat | `newChat()`. | P |
| palette-cmd-focus-agent | Focus agent | Opens agent and focuses `#composer`. | P |
| palette-cmd-sidebar | Toggle sidebar | Flips sidebar. | P |
| palette-cmd-panel | Toggle terminal panel | Flips bottom. | P |
| palette-cmd-theme | Switch to light/dark theme | Writes `theme` and `appearance.colorScheme`. Does not offer `system`. | P |
| palette-cmd-save | Save file | `saveTab` if a tab is active. | P |
| palette-cmd-split | Toggle editor split | `toggleSplit()`. | P |
| palette-cmd-history | Local History: Restore Active File | Opens `palette-history-prompt`. Toasts if no file or no history. | N, P |
| palette-cmd-settings | Open settings | Activity settings. | P |
| palette-cmd-models | Manage models | Activity settings (Models tab is the default). | P |
| palette-cmd-memory | Open memory | Activity memory. | P |
| palette-cmd-team | Open team hub | Activity team. | P |
| palette-cmd-hub | Open models hub (…) | Activity hub. | P |
| palette-cmd-bug | Report a bug to the team | `reportBug({})`. | P |
| palette-cmd-push | Git: push to team hub | `team:git` push, toast. | P |
| palette-cmd-pull | Git: pull from team hub | pull, toast, `refreshGit`. | P |
| palette-cmd-search | Search in files | Activity search, sidebar on. | P |
| palette-cmd-git | Source control | Activity git, sidebar on. | P |
| palette-cmd-chats | Show chats | Activity chats, sidebar on. | P |
| palette-cmd-stop | Stop agent | `stopTurn()`. | P |
| palette-cmd-close-all | Close all editors | Drops clean tabs only (`tabs.filter` keeps dirty). Does not ask. | N |

---

## 13. Settings

Full screen. `nav` `aria-label="Settings sections"`. Twelve tabs are buttons, not a tablist (no arrows, Home, End). The active tab is component state and resets to Models whenever Settings remounts. Page heading is `text-[44px]` rather than the `display` role class.

Overflow of many pills is a known leftover (see Gaps).

| id | type | label | behavior | personas |
|---|---|---|---|---|
| settings-tab-models | tab | Models; `settings-models` | Roles, free models, failover, built-ins, model list, providers. | P |
| settings-tab-memory | tab | Memory | Memory tuning. Not the Memory screen. | P |
| settings-tab-tools | tab | Tools & safety | Approvals, context, shell, sandbox. | P |
| settings-tab-agent | tab | Agent & compaction | Loop limits and compaction ratios. | P |
| settings-tab-local | tab | Local inference | FrogNano device and caps. | P |
| settings-tab-appearance | tab | Appearance | Look, fonts, colours, layout, persona. | N, P |
| settings-tab-editor | tab | Editor | Monaco behaviour and window zoom. | P |
| settings-tab-files | tab | Files | Auto save. | P |
| settings-tab-search | tab | Search | Defaults shared with the Search panel. | P |
| settings-tab-terminal | tab | Terminal | Scrollback, cursor, profile. | P |
| settings-tab-skills | tab | Skills & MCP | Skills and MCP servers. | P |
| settings-tab-about | tab | About | Version readout and updates. | P |

Field commit rules are in the settings field contract. Personas: every numeric and text row is **N** (empty, blur, long value) and **P** (set and reload). Rows marked **H** take paths, commands, regex, URLs, markdown, or secrets.

### 13.1 Models

| id | type | label | behavior | design | personas |
|---|---|---|---|---|---|
| models-role-agent | select | Agent | `selectAgentModel`. Options from `agentPickerModels`. | Width 260. | P |
| models-role-summarizer | select | Summarizer | Includes “Same as agent” (`""`). | — | P |
| models-role-embed | select | Embeddings | Changing embeddings starts a fresh memory table (hint says so). | — | N, P |
| omni-install | button | Install or Retry; `omniroute-install` | Only in phase `not_installed`. `omniroute:install`. | Busy disables. | N, P |
| omni-start | button | Start; `omniroute-start` | Phase stopped or error. | — | P |
| omni-dashboard | button | Dashboard | Running only. Opens dashboard; toast says whether the password was copied. | Password-on-clipboard is a secret-handling moment. | P, H |
| omni-stop | button | Stop | `omniroute:service` stop. | — | P |
| omni-log | button | Show log / Hide log | Toggles a `<pre>` of `logTail`. | 10.5 px log. | P |
| omni-provider-filter | input | Search providers… | Filters keyed providers. | ListFilter. | N |
| omni-provider-key | input | placeholder free API key | `type="password"`. Local until Connect. | Secret. | H |
| omni-connect | button | Connect | `omniroute:connect`, clears the field, toast says to run Set up again. | Disabled when the key is blank or busy. | P, H |
| omni-disconnect | button | title Disconnect | `omniroute:disconnect`. No confirm. | Icon-only. | N |
| omni-test-models | button | Test models | `omniroute:probe`. | — | P |
| omni-save-order | button | Save order | Only when the chain order is dirty. `omniroute:setup` with the ordered ids. | — | P |
| omni-setup | button | Set up free models / Set up again; `omniroute-setup` | `omniroute:setup` with `models: []`. Toast says OmniRoute is now the agent model. | Primary. | N, P |
| omni-chain-filter | input | Search free models… | Filters chain and other models. | — | N |
| omni-earlier | button | title Earlier | Moves a chain row up. | Icon-only. | P |
| omni-later | button | title Later | Moves down. | — | P |
| omni-remove-chain | button | title Remove from chain | Drops the id from the local order (still needs Save if dirty). | No confirm. | N |
| omni-add-chain | button | Add | Appends a tested model. Disabled when that model failed (`ok === false`). | — | P |
| failover-enabled | toggle | Switch models on failure | `failover.enabled`. | — | P |
| failover-continue | toggle | Continue cut-off replies | `continueMidReply`. | — | P |
| failover-wait | input | Wait when every model is down | Seconds, min 0. | Num. | N, P |
| failover-cooldown | input | First cooldown | Seconds, min 1. | Num. | N, P |
| failover-earlier | button | title Earlier | Reorders `roles.agentFallbacks` immediately. | — | P |
| failover-later | button | title Later | Same. | — | P |
| failover-remove | button | title Remove | Removes a backup immediately. No confirm. | — | N |
| failover-add | select | Add a backup… | Appends a chat model that is not the agent and not already listed. | Empty option is the placeholder. | P |
| builtin-import | button | Import folder | Not-installed built-ins. OS folder dialog, then `models:import`. | — | P, H |
| builtin-download | button | Download or Resume | `models:install`. Disabled while a progress event is in flight. | Progress bar is colour plus byte text. | N, P |
| models-filter | input | Search models by name, provider, or kind… | Filters the model list. | Empty: “No models yet.” or “No models match this search.” | N |
| model-context | input | ctx suffix | Chat models. `contextLength`, min 512. | Num. | P |
| model-output | input | out suffix | `maxOutputTokens`, min 64. | Num. | P |
| model-dim | input | dim suffix | Embed models. min 8. | Num. | P |
| model-detect | button | Detect | Non-builtin chat models. `models:detect`, toast. Label `…` while busy. | — | P |
| model-test | button | Test | `models:test`. Label “Testing…”. | — | P |
| model-remove | button | title Remove | Non-builtin. Removes the model immediately. No confirm. | Icon-only. | N |
| model-add-open | button | Add API model | Hidden until an OpenAI-compatible provider exists. Otherwise a hint. | — | N |
| model-add-provider | select | (provider labels) | Local form state. | — | P |
| model-add-name | input | placeholder model name, e.g. gpt-4.1-mini | Id becomes `{providerId}:{name}`. Duplicate toasts. | Hostile model id. | H |
| model-add-kind | select | chat / embed | — | — | P |
| model-add-submit | button | Add | Disabled when the name is blank. | — | P |
| model-add-cancel | button | Cancel | Closes the form without adding. | — | N |
| provider-preset | toggle | OpenAI, OpenRouter, OmniRoute, Ollama, LM Studio, vLLM, Custom | Picks the placeholder base URL and whether a key is required. Does not submit. | `tile`, inline fontSize 10. | P |
| provider-label | input | placeholder = preset label | Display name. Id is slug plus random suffix. | — | H |
| provider-url | input | placeholder preset URL or https://host/v1 | Required. Trailing slashes stripped. | URL. | H |
| provider-key | input | API key or API key (optional); `type="password"` | Sent to `secrets:setKey` after the provider is saved. | Secret. | H |
| provider-add | button | Add | Toasts success or “key was not saved”. | — | P, H |
| provider-remove | button | title Remove provider | Confirm `Remove {label} and its models?`. Drops provider and its models. | Native confirm. | N |
| provider-key-edit | button | Key •••••• or Set key; `key-edit` | Reveals the password field. Managed providers skip this and say “Managed in Free models”. | — | P |
| provider-key-remove | button | Remove key; `key-remove` | Saves an empty key. No confirm. | — | N, H |
| provider-key-paste | input | placeholder paste API key, Enter to save | `Text` type password. Empty blur closes without saving. | Secret. | H |

### 13.2 Memory (settings)

All **N, P** unless noted. Scope change is the one novices misread.

| id | type | label | behavior |
|---|---|---|---|
| set-mem-enabled | toggle | Enable memory | `memory.enabled`. Off means nothing stored or recalled. |
| set-mem-scope | select | Long-term scope | `workspace` Per project, or `user` All projects. |
| set-mem-grounding | toggle | Only learn what I said | `factRequireUserGrounding`. |
| set-mem-minscore | input | Minimum similarity | Ratio. |
| set-mem-session | input | Same-chat recalls | Num 0–50. |
| set-mem-user | input | Long-term recalls | Num 0–50. |
| set-mem-dedup | input | Duplicate threshold | Ratio. |
| set-mem-always | input | Always recall | Num 0–50. |
| set-mem-adds | input | New facts per turn | Num 0–20. |
| set-mem-chars | input | Fact length | Num 40–2000, suffix chars. |
| set-mem-minuser | input | Skip short messages | Num 0–200, suffix chars. |
| set-mem-history | input | Recent turns kept | Num 0–50. |
| set-mem-prompt | input | Memory in the prompt | Num 200–20000, suffix chars. |

### 13.3 Tools and safety

| id | type | label | behavior | personas |
|---|---|---|---|---|
| set-tools-approval | select | Default approval | ask / session / workspace. | N, P |
| set-tools-edits | select | Apply edits | ask / diff / auto. | N, P |
| set-tools-actioncheck | toggle | Second-opinion check | `actionCheck`. | P |
| set-tools-allow | input | Always allowed tools | Lines of tool ids. `*` allows everything. | H |
| set-tools-selection | toggle | Include selection | `contextSelection`. | P |
| set-tools-activefile | toggle | Include active file | `contextActiveFile`. | P |
| set-tools-problems | toggle | Include problems | `contextProblems`. | P |
| set-tools-shell-allow | input | Allowed without asking | Regex lines. | H |
| set-tools-shell-deny | input | Always blocked | Regex lines. | H |
| set-tools-timeout | input | Command timeout | Num min 1, suffix sec. | P |
| set-tools-sandbox-net | toggle | Block network in the kernel | Linux bubblewrap only (hint). | P |
| set-tools-kernel-mem | input | Kernel memory limit | Num min 256, suffix MB. | P |
| set-tools-cell-timeout | input | Cell timeout | Num min 5, suffix sec. | P |
| set-tools-stall | input | Model stall timeout | Num min 10, suffix sec. | P |

### 13.4 Agent and compaction

All **N, P** (empty number, clamp).

| id | type | label | behavior |
|---|---|---|---|
| set-agent-steps | input | Max steps per turn | Num 1–1000. |
| set-agent-review | toggle | Check work before answering | `selfReview`. |
| set-agent-depth | input | Sub-agent depth | Num 0–5. 0 disables spawn. |
| set-agent-parallel | input | Parallel sub-agents | Num 1–16. |
| set-agent-cell-limit | input | Cell output limit | Num min 1024, suffix chars. |
| set-agent-think-tokens | input | Reasoning per step | Num min 256, suffix tokens. |
| set-agent-think-sec | input | Reasoning time per step | Num min 10, suffix sec. |
| set-agent-cuts | input | Stops in a row before giving up | Num 1–20. |
| set-agent-large | input | Hand large messages to the REPL | Ratio, min 0.05 max 0.9. |
| set-compact-history | input | History share of window | Ratio 0.1–0.95. |
| set-compact-trigger | input | Compact at | Ratio min 0.2. |
| set-compact-keep | input | Keep recent verbatim | Ratio 0.05–0.9. |
| set-compact-output | input | Output reserve cap | Ratio 0.05–0.5. |
| set-compact-inturn | input | In-turn compaction | Ratio 0.3–0.98. Stored on `rlm`, not `compact`. |

### 13.5 Local inference

| id | type | label | behavior | personas |
|---|---|---|---|---|
| set-local-device | select | Device | auto / webgpu / cpu. Hint shows the live inference status. | P |
| set-local-threads | input | CPU threads | Num min 0. 0 means one per core. | P |
| set-local-headroom | input | GPU memory headroom | Num min 0, suffix MB. | P |
| set-local-ctx | input | Context cap | Num min 2048, suffix tokens. | P |
| set-local-out | input | Max output tokens | Num min 256. | P |
| set-local-thinking | toggle | Thinking | `enableThinking`. | P |

### 13.6 Appearance

Look preview “Secondary” and “Primary” buttons have no click handler. They are samples, not controls. Font preview is also a sample (`نمونه تیتر`, `نمونه رابط`, a code line). Use it for Persian clipping, not as a control.

| id | type | label | behavior | design | personas |
|---|---|---|---|---|---|
| set-look-chrome | toggle | Chrome | Segmented Sharp / Soft. `testIdPrefix="chrome"`. | §11.1 form axis. | P |
| set-look-palette | toggle | Palette | Ink / Mist. `palette`. | §11.1. | P |
| set-font-ui | select | App font | inter / playfair / vazirmatn. | The Persian check starts here. | N, P |
| set-font-code | select | Code font | jetbrains / vazirmatn. | Code in Vazirmatn must not clip in editor, terminal, or chat mono. | N, P |
| set-size-ui | input | Interface size | Num 10–24. Catalog §11.1 allows only 13, 14, 16, 18, 20, 24 and the floor is 13 (CH-4). | Free integer is a defect. | N, P |
| set-size-chat | input | Chat size | Num 10–24. Catalog steps start at 10 and skip 11 and 15. | CH-4. | N |
| set-size-editor | input | Editor size | Writes top-level `fontSize`, not `appearance`. | Same. | N |
| set-size-terminal | input | Terminal size | `terminalFontSize`. | Same. | N |
| set-lh-editor | input | Editor line height | Num 1.4–1.8 step 0.05. Catalog is only 1.4, 1.6, 1.8. | CH-4. | N |
| set-lh-terminal | input | Terminal line height | Same. | CH-4. | N |
| set-scheme | toggle | Color scheme | Dark / Light / System. `theme` is also set when the choice is dark or light. `testIdPrefix="theme"`. | System follows OS. | P |
| set-color-bg | input | Background | Hex override. Placeholder `#0b0b0c`. | CH-3 / TH-3 forbid colour fields. | H |
| set-color-surface | input | Surface | Same. | CH-3. | H |
| set-color-text | input | Text | Same. | CH-3. | H |
| set-color-accent | input | Accent | Same. | CH-3. | H |
| set-color-diff-add | input | Diff added | Same. | CH-3. | H |
| set-color-diff-del | input | Diff removed | Same. | CH-3. | H |
| set-activity-side | select | Activity bar | left / right. | The only layout axis in §11.1. | P |
| set-minimap | toggle | Editor minimap | `editorMinimap`. | Boolean, not a theme axis. | P |
| set-wrap | toggle | Wrap lines in the editor | `editorWordWrap`. | — | P |
| set-diff-layout | select | Diff layout | Side by side / Inline. | — | P |
| set-diff-ws | toggle | Ignore trailing whitespace in diffs | — | — | P |
| set-diff-wrap | toggle | Wrap lines in diffs | — | — | P |
| set-git-badges | toggle | Git badges in the explorer | `showGitDecorations`. | — | P |
| set-persona | input | Persona | Free text the agent always sees. Width 360. | Long Persian and newlines. | N, H |

### 13.7 Editor

| id | type | label | behavior |
|---|---|---|---|
| set-ed-tabsize | select | Tab size | 2 / 4 / 8. |
| set-ed-spaces | toggle | Insert spaces | `insertSpaces`. |
| set-ed-detect | toggle | Detect indentation | `detectIndentation`. |
| set-ed-sticky | toggle | Sticky scroll | `stickyScroll`. |
| set-ed-cursor | select | Cursor style | line / block / underline. |
| set-ed-blink | select | Cursor blinking | solid / blink / smooth. |
| set-ed-lines | select | Line numbers | on / off / relative. |
| set-ed-ws | select | Render whitespace | none / boundary / all. |
| set-ed-zoom | select | Window zoom | 80, 90, 100, 110, 125, 150. Applied in `App` via `api.window.setZoom`. Separate from editor font. |
| set-ed-crumbs | toggle | Breadcrumbs | Hides `editor-breadcrumb`. |
| set-ed-open-editors | toggle | Open editors | Hides the explorer open-editors block. |

### 13.8 Files, Search, Terminal

| id | type | label | behavior |
|---|---|---|---|
| set-files-autosave | select | Auto save | off / afterDelay / onFocusChange / onWindowChange. App implements all four. |
| set-files-delay | select | Auto save delay | 500, 1000, 2000 ms. Used only for afterDelay. |
| set-search-case | toggle | Case sensitive | Same store as the Search panel Aa button. |
| set-search-word | toggle | Whole word | Same store as ab. |
| set-search-regex | toggle | Regular expression | Same store as .*. |
| set-search-exclude | select | Exclude folders | Default / Also hide .rlm. Same store as the Search panel select. |
| set-term-scrollback | select | Scrollback | 1000 / 5000 / 10000 lines. |
| set-term-cursor | select | Cursor style | block / underline / bar. |
| set-term-profile | select | Profile | “OS default” plus `pty:profiles`. Web builds may have an empty list. |

### 13.9 Skills and MCP

Project skills are read-only cards (name, description, files). Empty copy tells the user to add `.rlm/skills/<name>/SKILL.md`. Not controls.

| id | type | label | behavior | personas |
|---|---|---|---|---|
| skill-name | input | (the skill name, mono) | Sanitised to letters, numbers, dots, dashes, max 40. Empty sanitise keeps the old name. | H |
| skill-desc | input | placeholder What this skill is for | Free text. | N, H |
| skill-enabled | toggle | (unnamed switch) | `enabled`. The switch has no row label of its own. | P |
| skill-remove | button | Remove | Drops the skill immediately. No confirm. Danger. | N |
| skill-body | input | placeholder Full procedure… | Markdown-ish procedure the agent must follow. | H |
| skill-add | button | Add skill | Appends `skill-N`, enabled, empty body. | N, P |
| mcp-name | input | placeholder Name | Free text. | H |
| mcp-transport | select | stdio / http / sse; `mcp-transport-{id}` | Native select. Swaps the fields below. | P |
| mcp-enabled | toggle | (unnamed) | Off shows live status “disabled”. | P |
| mcp-remove | button | Remove | Immediate. No confirm. | N |
| mcp-command | input | placeholder npx | stdio only. | H |
| mcp-args | input | placeholder Arguments, quoted when they contain spaces | stdio only. | H |
| mcp-env | input | placeholder KEY=value | stdio only. Hint says not to put secrets here because settings are saved. | H |
| mcp-url | input | placeholder http://127.0.0.1:5178/mcp | http and sse. | H |
| mcp-headers | input | placeholder Authorization=Bearer … | http and sse. Secret-shaped. Same “do not put secrets” hint. | H |
| mcp-add | button | Add MCP server | Appends a disabled stdio server named `server-N`, command `npx`. | N, P |

Live status next to each server (`mcp-live-{id}`) is text, not a control: `starting…`, `N tools`, `error: …`, or `disabled`.

### 13.10 About

Readouts (not controls): Version, Platform, Kernel sandbox, Secret storage, Data folder. Data folder is `selectable` mono.

| id | type | label | behavior | personas |
|---|---|---|---|---|
| set-about-autoupdate | toggle | Check for updates automatically | `autoUpdate`. | P |
| set-about-channel | select | Channel | stable / beta. | P |

---

## 14. Memory screen

Full screen. Distinct from Settings → Memory.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| mem-add | button | Add memory | Shows the editor. | Primary. | N, P |
| mem-export | button | Export | Downloads `rlm-memory.json` via a temporary anchor. | No toast. | P |
| mem-import | button | Import | Hidden file input, `.json`. Then `memory:import` and toast “Imported”. | Bad JSON toasts the error. | N, H |
| mem-search | input | placeholder Search memories | 250 ms debounce. Reloads `memory:list`. | No aria-label. | N, H |
| mem-forget | button | Forget all | Confirm, then `memory:forgetAll`. Copy says project facts and chat memory go, facts about you stay. | Danger. | N |
| mem-confirm-forget | confirm | Clear this project's facts and chat memory?… | Cancel does nothing. | Native confirm. | N |
| mem-edit | button | title Edit | Replaces the card with the editor. Hover-only (opacity 0). | LY-15: must be tabbable. It is, but invisible until hover. | N, P |
| mem-delete | button | title Delete | `memory:delete` with no confirm. | Same hover-only issue. | N |
| mem-text | input | placeholder e.g. I prefer pnpm… | Fact body. | — | N, H |
| mem-about | select | About you / About {project} only; `fact-about` | Only when a workspace is open and the editor is for a new fact (not edit). Native select. | — | N, P |
| mem-cancel | button | Cancel | Closes the editor without writing. | — | N |
| mem-save | button | Save | Disabled when the text is blank. Add or update. | — | P |

Empty: “No memories yet” or “Nothing matches”, with a hint. Heading is `text-[44px]`. Status word is the kernel-style memory status (`online` / `offline` / other), capitalised.

---

## 15. Team and bug dialog

Team is a full screen: a 250 px rail plus a page. `teamStore` view is home, inbox, group, or project. Bug dialog is global (`BugDialog` in `App`), not only on the team screen.

### 15.1 Rail and home

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| team-home | button | Team hub; `team-home` | `go({ kind: "home" })`. | Selected row inverts. | P |
| team-inbox | button | Inbox; `team-inbox` | Inbox view. Unread count is a numeric chip. | Chip is ink on bg, plus the number. | N, P |
| team-rail-group | button | Group name | One per group on each online connection. Opens the group. | Long names truncate; `title` on the smallcaps label. | P |
| team-name | input | You / name; `team-name` | Profile name. Not saved until the save button. | The visible label is the card title “You”, not a `<label>` on the input. | N, H |
| team-email | input | placeholder you@company.dev; `team-email` | Profile email. | Same. | H |
| team-save-profile | button | (save); `team-save-profile` | Disabled until name or email differs. | Confirm the button’s visible word in the UI (the row is the submit). | P |
| team-copy-key | button | title Copy SSH public key | Copies `state.publicKey`. | Icon-only. The key text is truncated beside it. | P |
| team-host-toggle | button | Host on/off; `team-host-toggle` | Toggles `enabled` and applies host config. Busy disables. | Off state uses accent fill inline. | N, P |
| team-host-name | input | placeholder `{name}'s hub` | Hub display name. | — | H |
| team-host-bind | select | lan / local | Whether the hub listens beyond localhost. Native select. | — | P |
| team-host-http | input | HTTP port | `type="number"`. | — | H |
| team-host-ssh | input | SSH port | Empty means off (`null`). | — | H |
| team-host-discovery | toggle | Announce on the local network… | Native checkbox. The sentence is the label. | Checkbox not the settings Toggle. | P |
| team-copy-http | button | (copy icon) | Copies `http://{address}:{port}`. | No aria-label. | P |
| team-copy-ssh | button | (copy icon) | Copies `address:sshPort`. | No aria-label. | P |
| team-discovered | button | `{name} · {address}`; `team-discovered` | Fills the URL field and selects LAN/URL. | Only when hubs are discovered. | N, P |
| team-kind-http | toggle | LAN / URL; `team-kind-http` | Shows the URL field. | Segmented, not a tablist. | P |
| team-kind-ssh | toggle | SSH; `team-kind-ssh` | Host and SSH port. | — | P |
| team-kind-jump | toggle | SSH jump host; `team-kind-jump` | Host, port, user, password, hub host, hub port. | Password is `type="password"`. | H |
| team-url | input | Hub address; `team-url` | HTTP transport URL. | URL. | H |
| team-join-host | input | Hub host or SSH server | ssh and jump. | Host. | H |
| team-join-port | input | SSH port | number. | — | H |
| team-join-user | input | SSH user | jump only. | — | H |
| team-join-password | input | (password) | jump only. `type="password"`. Sent only if non-empty. | Secret. | H |
| team-join-hub-host | input | (hub host on the far side) | jump only. | — | H |
| team-join-hub-port | input | (hub port) | jump only. number. | — | H |
| team-token | input | placeholder rlmt_… | Shown when “use token” is on. | Secret. | H |
| team-code | input | placeholder ABCD-EFGH-JKLM; `team-code` | Invite code when token mode is off. | — | H |
| team-connect | button | Connect; `team-connect` | Disabled when busy or the code/token is blank. `team:connect`, toast “Connected”, clears code and token. | — | P, H |
| team-use-token | button | (toggles token vs code) | Flips `useToken`. Ghost button. | The label must say which mode you are entering. | N |
| team-reconnect | button | title Reconnect | `team:reconnect`. | Icon-only. | P |
| team-leave | button | title Leave this hub on this machine | Confirm, then `team:disconnect`. | Icon-only. | N |
| team-confirm-leave | confirm | Forget {hub} on this machine? Your account on the hub stays. | Cancel keeps the connection. | Native confirm. | N |
| team-group-name | input | placeholder e.g. Payments team; `team-group-name` | New group name. | — | H |
| team-group-hub | select | (online connections) | Which hub receives the group. | Native select. | P |
| team-create-group | button | (create) | Creates the group. Disabled while busy. | — | P |

### 15.2 Inbox and group

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| team-read-all | button | (read all) | Marks inbox read. | — | P |
| team-inbox-item | button | Notification title | Opens the related group, project, or item. | Card click. | N, P |
| group-tab-projects | tab | Projects (N); `group-tab-projects` | Project cards. | Segmented, not a tablist. | P |
| group-tab-members | tab | Members (N) | Member rows. | — | P |
| group-tab-invites | tab | Invites | Invite list. | — | P |
| group-project | button | Project name; `group-project` | Opens the project. | Long description clamps to 2 lines. | P |
| group-new-project | input | placeholder e.g. checkout-service; `group-new-project` | Developer role or higher. | Slug-like. | H |
| group-create-project | button | (create) | POST project. | — | P |
| group-member-role | select | role | PATCH member role. Width 130. Native. | — | P |
| group-member-remove | button | title Remove from group | `confirm` then DELETE. | Icon-only. | N |
| group-confirm-remove | confirm | Remove {name} from {group}? | Cancel keeps the member. | Native. The `confirm() &&` expression still prompts. | N |
| group-invite-role | select | role | Role for the next invite. | — | P |
| group-create-invite | button | (create invite); `group-create-invite` | POST invite, toast “Invite created”. | — | P |
| group-copy-invite | button | (copy) | Copies a multi-line join hint including the code. | Secret-ish code. | H |
| group-revoke-invite | button | title Revoke | DELETE invite. No confirm. | — | N |

### 15.3 Project

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| project-back-group | button | group slug | Back to the group page. | smallcaps link. | P |
| project-clone | button | Clone and open; `project-clone` | Hidden when the open folder is already this project. Folder dialog, `team:clone`, then `openWorkspace`. Label “Cloning…” while busy. | — | N, P, H |
| project-report-bug | button | Report a bug; `project-report-bug` | Opens Bug dialog with this project. | — | P |
| project-tab-code | tab | Code; `project-tab-code` | Tree and commits. | Segmented. | P |
| project-tab-issues | tab | Issues {count} | Issue list. | — | P |
| project-tab-bugs | tab | Bugs {count} | Bug list (same list component, kind bug). | — | P |
| project-tab-pulls | tab | Pull requests {count} | PR list. | — | P |
| project-tab-activity | tab | Activity | Activity feed. Read-only if there is no control in that tab. | — | N |
| code-branch | select | branches; `code-branch` | Ref for the tree. Resets directory and open file. | Native. | P |
| code-root | button | (repo root crumb) | Clears dir and file. | — | P |
| code-crumb | button | path segment | Sets dir to that prefix. | — | P |
| code-entry | button | file or folder name | Dirs drill in. Files load text. | — | P, H |
| code-commit | button | commit subject | Selects that commit. | — | P |
| issues-state | toggle | Open / Closed | Filters the list. Shared by issues and bugs. | — | P |
| issues-mine | toggle | Assigned to me | Native checkbox. | — | P |
| issues-new | button | New issue; `issue-new` | Issues only. Opens the create form. | — | N, P |
| issues-report | button | Report a bug | Bugs only. Opens Bug dialog. | — | P |
| issues-row | button | issue title | Opens detail. | Card. | P |
| issue-title | input | placeholder Title; `issue-title` | Create form. | — | H |
| issue-body | input | placeholder Describe it (markdown) | Markdown body. | H |
| issue-assignee | select | members | Optional assignee. | — | P |
| issue-create-cancel | button | (cancel) | Closes the form. | — | N |
| issue-create-submit | button | (submit) | POST issue, then opens it. | — | P, H |
| issue-back | button | Issues or Bugs | Back to the list. | — | P |
| issue-open-file | button | (open in editor) | Leaves team, activity explorer, `openFile` at the line. | — | P |
| issue-ask-agent | button | (ask agent); `bug-ask-agent` | Sends the report to the agent. | — | P |
| issue-save-md | button | (save markdown) | Downloads the report. | — | P |
| issue-copy | button | (copy) | Copies `body`, toast “Report copied”. | — | P |
| bug-status | toggle | new, acknowledged, in_progress, fixed, wont_fix; `bug-status-*` | Sets the status about to be saved. | Raw status ids, not title case. | P |
| bug-fix-commit | input | placeholder Fix commit or pull request (optional) | Only when status is fixed. | — | H |
| bug-comment | input | placeholder Feedback for the reporter…; `bug-comment` | Comment sent with the status update. | Markdown. | H |
| bug-update | button | (update) | PATCH the bug. | — | P |
| issue-toggle-state | button | Close or Reopen | Flips open/closed. | — | P |
| issue-comment | input | placeholder Comment (markdown) | Issue conversation, not the bug form. | H |
| issue-comment-submit | button | (comment) | POST comment. Disabled while busy. | — | P, H |
| pulls-state | toggle | Open / Closed | Same pattern as issues. | — | P |
| pulls-new | button | New pull request; `pull-new` | Opens the create form. | — | P |
| pulls-row | button | PR title | Opens detail. | — | P |
| pull-source | select | source branch; `pull-source` | Changing source also fills the title from the branch subject if present. | — | P |
| pull-target | select | target branch | — | — | P |
| pull-title | input | placeholder Title; `pull-title` | — | — | H |
| pull-body | input | placeholder What changed and why (markdown) | — | H |
| pull-create-cancel | button | (cancel) | Closes the form. | — | N |
| pull-create-submit | button | (submit) | POST pull, then opens it. | — | P, H |
| pull-back | button | Pull requests | Back to the list. | — | P |
| pull-close | button | Close | POST close. | — | N, P |
| pull-merge | button | Merge; `pull-merge` | Disabled when not mergeable or the user cannot merge. Title explains why when disabled (empty string when they can). | Disabled title is `""`, so the explanation disappears when enabled. ST-6 wants a tooltip on a wrapper. | N, P |
| pull-tab-conversation | tab | Conversation; `pull-tab-conversation` | Body markdown plus review box. | Markdown is rendered. | P, H |
| pull-tab-commits | tab | Commits (N) | Commit list. | — | P |
| pull-tab-files | tab | Files (N) | Diff. | — | P |
| pull-review | input | placeholder Leave a review (markdown) | Review text. | H |
| pull-comment-submit | button | (comment) | `review("comment")`. Disabled when empty or busy. | — | P |
| pull-request-changes | button | (request changes) | Danger. `review("request_changes")`. | — | P |
| pull-approve | button | (approve); `pull-approve` | Primary. `review("approve")`. | — | P |

Visible button words for a few team actions are set in the JSX as short English labels next to the icons (Save, Create, and similar). QC should use the accessible name on screen if a cell above says “(save)” or “(create)”. The test ids are the stable hooks.

### 15.4 Bug dialog

Mounted whenever `bugDraft` is set. Scrim click closes. Escape is not handled in the component (gap vs Dialog rules). Focus is not moved to the dialog or returned.

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| bug-scrim | button | (no name) | Mouse-down on the backdrop closes. | `z-50`, scrim is `bg-black/40` not `--scrim`. | N |
| bug-close | button | (no name) close icon | Closes. | Icon 15, no aria-label. | N |
| bug-project | select | Project; `bug-target` | Online hubs’ projects. Empty option: “Join a hub and a project first”. Prefers the draft, else the linked workspace project. | Native select. | N, P |
| bug-title | input | Title; `bug-title` | Required. Autofocus. | — | N, H |
| bug-severity | select | Severity | low / medium / high / critical. Default medium. | Native. | P |
| bug-assignee | select | Send to | Default “Automatic: the author of that code”, else members. | — | P |
| bug-file | input | File; `bug-file` | Prefilled from the draft, the active file, or blank. | Path. | H |
| bug-line | input | Line; `bug-line` | Prefilled. Sent as a number. | — | H |
| bug-summary | input | Summary | Optional. | — | H |
| bug-error | input | Error message or stack trace; `bug-error` | Prefilled from a nearby diagnostic. | Mono. | H |
| bug-steps | input | Steps to reproduce (one per line) | Split on lines, list markers stripped. | — | H |
| bug-expected | input | Expected | — | — | H |
| bug-actual | input | Actual | — | — | H |
| bug-logs | input | Logs | Mono. | — | H |
| bug-notes | input | Notes | — | — | H |
| bug-cancel | button | Cancel | Closes without sending. | — | N |
| bug-submit | button | Send report; `bug-submit` | Disabled when busy, no target, or blank title. Label “Sending…” while busy. | No `aria-busy`. | N, P, H |
| bug-view | button | View report | After success. Closes, opens Team on that project’s bug. | — | P |
| bug-done | button | Done | Closes the success state. | — | P |

---

## 16. Toasts

Not a control. `Toasts` renders the last 4 toasts. Each has `role="status"` even when `tone === "error"` (A11Y-14 wants `role="alert"` for errors). No dismiss button, no timeout control in the component, no focus. Container is `pointer-events-none` with `pointer-events-auto` on the toast, `z-[60]` (EL-1 wants `--z-toast` 400). Error fill uses raw `#fff` instead of `--accent-ink` or a token. Position is `bottom-10 left-1/2`, which collides with the status bar and ignores RTL (CX-11).

QC: an error toast must be readable on `--err`, must not cover the control that caused it (A11Y-3), and must not be announced as a polite status if it is an error.

---

## 17. Status bar

`footer`. Kernel is text, not a button. Dots are colour plus a word (COL-4).

| id | type | label / aria | expected behavior | design | personas |
|---|---|---|---|---|---|
| status-branch | button | branch name; title is the branch or “N changes” | Only with a workspace and a branch. Opens Git. Chip shows the dirty count. | Icon 12 (IC-3: an icon under 16 must not be the only content; the branch name is also there). 11.5 px bar vs `label` role. | N, P |
| status-model | button | model label; `status-agent-model` | Opens Settings. Title is “Agent model” or the inference detail for local models. Dot tone follows inference status. | Dot plus words. “no model” when unset. | N, P |
| status-memory | button | memory {status}; title Memory | Opens the Memory screen. Dot: ok / err / dim. | — | N, P |

The open file path in the middle is text, not a control. It truncates.

---

## Appendix. Models hub

Not in the requested surface list. It is user-visible: Welcome “Models hub” and the activity-bar download icon both set `activity: "hub"` (`HubScreen.tsx`). Included so those two buttons have a destination. Counts are separate from the main total.

| id | type | label / aria | expected behavior | personas |
|---|---|---|---|---|
| hub-repo | input | placeholder google/embeddinggemma-300m | Repo id or a huggingface.co link. | H |
| hub-revision | input | placeholder revision (main); `hub-revision` | Optional revision. | H |
| hub-lookup | button | (look up); `hub-lookup` | Disabled when repo is blank or busy. | P |
| hub-file-filter | input | placeholder filter files | Filters the file list. | N |
| hub-select-shown | button | (select shown) | Adds the filtered paths to the selection. | P |
| hub-clear-shown | button | (clear shown) | Removes filtered paths from the selection. | P |
| hub-reset-default | button | (default selection) | Restores `info.defaultSelection`. | N |
| hub-file-check | toggle | file path | Native checkbox per file. | P, H |
| hub-download | button | (download); `hub-download` | Disabled when nothing is selected, busy, or access is not ok. | P |
| hub-job-pause | button | pause | Per running job. | P |
| hub-job-resume | button | resume; `job-resume` | — | P |
| hub-job-cancel | button | cancel | — | N |
| hub-job-remove | button | remove | — | N |
| hub-deploy-toggle | button | Deploy… / Close; `model-deploy` | Opens the deploy form for that library row. | P |
| hub-model-delete | button | Delete; `model-delete` | Confirm `Delete {repo} ({size}) from disk?`, then `hub:deleteModel`. | N |
| hub-deploy-source | select | `deploy-source` | Format / source. Resets quant to the first option. | P |
| hub-deploy-quant | select | `deploy-quant` | Quantisation. | P |
| hub-deploy-kind | select | `deploy-kind` | chat / embed. | P |
| hub-deploy-device | select | `deploy-device` | cpu / cuda / gpu. | P |
| hub-deploy-dtype | select | dtype | When the tool exposes dtypes. | P |
| hub-deploy-ctx | input | placeholder context or auto; `deploy-ctx` | Digits only. | H |
| hub-deploy-remote | toggle | (remote checkbox) | Native checkbox. | P |
| hub-deploy-go | button | (deploy); `deploy-go` | Disabled while needs are unmet, quant or source is empty, or busy. | P |
| hub-install-need | button | per missing tool | Installs that prerequisite. | P |
| hub-use-agent | button | use as agent | Points the agent role at the deployment. | P |
| hub-use-summarizer | button | use as summarizer | — | P |
| hub-use-embed | button | use as embed | — | P |
| hub-deploy-test | button | test | — | P |
| hub-deploy-stop | button | stop | — | P |
| hub-deploy-start | button | start | — | P |
| hub-deploy-log | button | (log) | Toggles `hub:log` text for that deployment. | P |
| hub-deploy-remove | button | remove | Removes the deployment. Confirm in the handler if the click asks; the button itself calls `act(id, "remove")`. | N |
| hub-token | input | placeholder hf_…; `hf-token`; `type="password"` | Hugging Face token. | H |
| hub-token-save | button | (save token) | `hub:setToken`, clears the field, toast says the OS keychain. Disabled when empty. | H |
| hub-token-clear | button | (remove token) | `hub:setToken` with `""`. | N, H |
| hub-tools-probe | button | (probe) | `action: "probe"`. | P |
| hub-tools-python | button | (set up Python) | `setupPython`. | P |
| hub-pip | input | placeholder pip packages… | Space-separated package names. | H |
| hub-pip-install | button | (install) | Disabled when blank. | H |
| hub-onnx-install | button | `tools-onnx-install` | Installs optimum-onnx into the onnx env. | P |
| hub-llama-download | button | Download / Update; `llama-download` | Prebuilt backend auto. | P |
| hub-llama-cpu | button | CPU only; `llama-download-cpu` | Prebuilt CPU. | P |
| hub-llama-build-summary | button | Build from source | `<summary>`, opens CPU and optional CUDA build buttons. | P |
| hub-llama-build-cpu | button | CPU; `llama-build-cpu` | Build from source, CPU. | P |
| hub-llama-build-cuda | button | CUDA | Only if `tools.cudaToolkit`. | P |

Empty library: “Nothing downloaded yet.”

---

## Gap list

Known leftovers, then mismatches this read found between the code and the design system. Phase 4 is the headline.

1. **Primitive library still deferred** (`docs/reviews/LATEST.md`, DESIGN_SYSTEM phase 4). Tooltip, IconButton, Button, Kbd, Badge, TextInput, SearchInput, Tabs, Menu, Dialog, Tree, Splitter, Toast, CommandPalette, Toggle, Checkbox, SegmentedControl, Card, Tile, ListRow, Meter, and EmptyState are specified in §9.1 and not adopted. `title=` on icon buttons is still the tooltip. Definition of done for phase 4: every ad hoc control in that table is replaced and `title=` on interactive elements is zero.
2. **Settings pill overflow** with many categories (`LATEST.md`). The twelve tabs are a wrapping nav, not a scroll or a select.
3. **Agent diff accept-in-tab is shallow** (`LATEST.md`). Review opens a diff tab with Keep and Revert. There is no inline accept in the editor tab that already had the file open.
4. **Agent live edit with a model was out of scope** for the 2026-11-25 journey (`LATEST.md`). Approval buttons and Keep/Revert are in the code; a model-backed run was not required.
5. **Colour overrides are still settings** (`set-color-*`). §11 CH-3 and TH-3 say `appearance.colors` is not applied and Settings must not offer a colour field. The Appearance tab still has six hex inputs. Phase 1’s “settings drops the colour fields” is not done.
6. **Size and leading are free numbers** (`set-size-*`, `set-lh-*`). CH-4 requires the discrete steps in §11.1. The controls are min/max integers and a 0.05 line-height step. Interface size also allows 10, below the chrome floor of 13.
7. **Splitters are mouse-only divs** (`shell-splitter-*`). Missing `role="separator"`, keyboard, labels, double-click reset, and persistence (LY-1–LY-5). Widths reset on reload.
8. **Focus return is missing** on the palette, bug dialog, explorer context menu, and settings select. A11Y-2.
9. **Tabs, activity bar, and settings nav are not composite widgets.** No roving tabindex, no Arrow/Home/End (A11Y-1).
10. **Native `confirm` and `prompt`** stand in for Dialog: dirty close, discard tab, delete file, delete chat, replace in files, remove provider, forget memory, leave hub, remove member, delete hub model, local history. Escape and focus trap are the browser’s, not the app’s.
11. **Toasts** always use `role="status"`, including errors (A11Y-14). `z-[60]` is not `--z-toast`. Error text is raw `#fff`.
12. **Composer mode colours are raw hex**, not `--mode-plan` / `--mode-debug` / `--mode-multitask` / `--mode-ask` (COL-8). The catalogued token values also differ slightly from those hexes (`#d46a6a` and `#8b7cf7` in the composer vs the corrected tokens in §5.1.2).
13. **Icon sizes 10, 11, 13, and 15** appear on title bar, welcome, browser, terminal, and agent controls (IC-2, IC-3). Several icon-only hits are 16×16 or 20×20 (SZ-2).
14. **Settings → MCP link from the bottom panel does not select Skills & MCP.** The button label says it does. Tab state is local and initialises to Models.
15. **Slash-menu “Manage skills / MCP”** has the same settings-tab miss.
16. **Row switches are likely unnamed.** `Toggle` supports `labelledBy`, and `Row` never passes it. The name sits on a wrapper `div`.
17. **Select and segmented controls are pointer-only** inside the menu (no arrow keys). §8.1 listbox and radiogroup patterns are not met.
18. **Title bar** does not toggle maximise on double-click (LY-21), does not dim when inactive (LY-18), and the maximise button does not become Restore.
19. **Middle-click on an editor tab closes a dirty file without the confirm** that the close button shows.
20. **Blur cancels** explorer rename, new file/folder, and chat rename. Novices who click away lose the edit. Pin goal blur saves, which is the opposite pattern.
21. **RTL readiness (CX-10–CX-13) is not implemented.** Persian is font-only. Toasts are centered with `left-1/2`. Chevrons do not flip.
22. **Phase 5** (axe on every surface, zero serious/critical, dark and light) is still ahead of this catalog. This document is the control list that audit would walk.
23. **Phase 6** visual regression across palette × scheme × form is not a control bug, but appearance QC should not treat one theme as enough (§14.5).

---

## Count

Unique control definitions on the requested surfaces. Repeating rows count once. Palette commands are listed individually because each action differs. Settings fields are listed individually because each one writes a different key.

Counts below are the slug rows in this file (table header rows excluded).

| Surface | Definitions |
|---|---|
| Shell shortcuts, confirm, splitters | 14 |
| Welcome | 6 |
| Title bar | 10 |
| Activity bar | 8 |
| Explorer | 15 |
| Search | 11 |
| Git | 14 |
| Chats | 5 |
| Editor | 11 |
| Bottom tabs | 5 |
| Terminal | 22 |
| Agent output | 8 |
| MCP panel | 9 |
| Problems | 3 |
| Browser | 16 |
| Agent chrome, pins, tasks | 20 |
| Composer and its menu rows | 22 |
| Turn blocks and approvals | 10 |
| Palette (scrim, query, file, prompt, 24 commands) | 28 |
| Settings tabs | 12 |
| Settings → Models (including free models and providers) | 52 |
| Settings → Memory | 13 |
| Settings → Tools & safety | 14 |
| Settings → Agent & compaction | 14 |
| Settings → Local inference | 6 |
| Settings → Appearance | 25 |
| Settings → Editor | 11 |
| Settings → Files, Search, Terminal | 9 |
| Settings → Skills & MCP | 16 |
| Settings → About (interactive only) | 2 |
| Memory screen | 12 |
| Team rail and home | 36 |
| Team inbox and group | 15 |
| Team project (code, issues, bugs, pulls) | 54 |
| Bug dialog | 19 |
| Status bar | 3 |
| **Requested surfaces** | **550** |

Toasts are a live region, not a control (section 16). Kernel status, context meter, live activity text, breadcrumbs-as-text, and settings readouts are not in the 550.

**Hub appendix:** 45 more definitions. **550 + 45 = 595** if Models hub is in the same pass.

Dead files (`AgentLogPanel.tsx`, `settings/McpSection.tsx`) contribute 0.
