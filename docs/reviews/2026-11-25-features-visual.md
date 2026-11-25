# Review — Features, visual, Electron journey

| | |
|---|---|
| Date | 2026-11-25 |
| Build | Electron (`apps/desktop/out`) |
| Display | `RLM_DISPLAY=secondary` (falls back to primary bounds if only one display) |
| Fixture | `C:\Users\Alex\Desktop\test` |
| User data | isolated under `evals/results/journey-*` |
| Latest run | [run-2026-11-25T15-06-05/REPORT.md](run-2026-11-25T15-06-05/REPORT.md) |

## What shipped

### Closed-catalog settings (`SETTINGS_VERSION` 5)

- `editor`: tabSize, insertSpaces, detectIndentation, stickyScroll, cursorStyle, cursorBlinking, lineNumbers, renderWhitespace, windowZoom, breadcrumbs, openEditors
- `files`: autoSave (`off` / `afterDelay` / `onFocusChange` / `onWindowChange`), autoSaveDelayMs
- `search`: caseSensitive, wholeWord, regex, excludePreset (`default` / `hideRlm`)
- `terminal`: scrollback, cursorStyle, profileId from discovered shells
- `tools.applyEdits`: `ask` / `diff` / `auto`; contextSelection / contextActiveFile / contextProblems
- Workspace overlay: `.rlm/settings.json` may override only whitelisted keys (mergeWorkspaceSettings)

### Behaviour

- Autosave modes in the renderer; dirty close confirm for the window (`window:close-ask`)
- Window zoom via main `webContents.setZoomFactor`
- Search + replace UI; FsService search options; replaceInFiles
- Editor split (two groups), breadcrumbs, Open editors, local history (snapshot on save + agent writes)
- Terminal profiles / scrollback / cursor from catalog

### Bug fixed during test

- Zustand selector in Open editors filtered inside `useApp(...)` and allocated a new array every time → React error #185 (max update depth). Fixed by selecting `tabs` by reference.

## Journey results (secondary display)

All harness checks passed in `run-2026-11-25T15-06-05` (settings tabs, search token, history, pty profiles, vendor visibility, zoom, autosave).

Screenshots under `docs/reviews/run-2026-11-25T15-06-05/screenshots/`.

## Visual notes vs DESIGN_SYSTEM.md

| Surface | Notes | Fixes / leftovers |
|---|---|---|
| Welcome / shell | Monochrome, pill tabs, line-art empty state | OK; raw `text-[…]` still widespread (phase 2 of design system) |
| Explorer | Open editors section; icon buttons have titles | OK |
| Search | Toggles + exclude preset; results readable | Replace UI present; confirm before multi-file write |
| Settings | New Editor/Files/Search/Terminal categories; Tools applyEdits Select | Pill nav crowded with 12 tabs — leftover: scroll or overflow menu |
| Editor empty | Shortcut hints | Normalised to `Ctrl+P` style (LY-22) |
| Terminal | PowerShell profile works in fixture | AttachConsole noise in log from node-pty helper — non-fatal |
| Agent | Unchanged visually | Live model edit not required for this pass |
| Light theme | Captured in harness | Spot-check only |

## Web preview smoke (`http://127.0.0.1:5174/`)

Welcome rendered (heading + Open folder). Settings opened; category pills include Editor / Files / Search / Terminal. Editor catalog controls present (tabSize 2/4/8, cursor, zoom steps, breadcrumbs / open editors). Mock still lacks real folder open, git, and PTY — those paths remain Electron-only and are covered by the journey above.

## Leftovers (not in this delivery)

- Full `ui/` primitive library (DESIGN_SYSTEM phase 4)
- Workspace Trust, debugger, format-on-save
- Settings pill overflow when many categories
- Agent `diff` apply mode opens approval preview (same path as ask); dedicated diff-tab accept flow can deepen later
