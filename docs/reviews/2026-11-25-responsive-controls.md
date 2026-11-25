# Review — Responsive density, controls, terminal chrome

| | |
|---|---|
| Date | 2026-11-25 |
| Scope | Settings controls, shell density, themed selects, terminal strip |
| Builds | Electron + web preview (`vite.web.config.ts`) |

## Verdict on “non-responsive”

RLM is a **desktop IDE**, not a mobile web app. Design system **LY window**: minimum **1100×700**, *no phone breakpoints*; panels collapse, they do not reflow into a phone column.

What looked “broken” in the web preview was real:

1. The Cursor browser pane was ~290 px wide (activity 52 + settings ~238). Electron never allows that (`minWidth: 1100`).
2. Settings rows stayed side-by-side with **fixed-width** native `<select>` (180 px) and **oversized toggles** (32×56 from `--control-h-sm`), so the page crushed instead of stacking.
3. Native OS `<select>` popups do not follow the shell theme — they looked like a foreign system menu.

So: Electron at normal window sizes was usable; **density and control sizing were wrong everywhere**; **narrow embeds** (web smoke pane) had no LY-10 stacking.

## Fixes shipped

| Issue | Fix |
|---|---|
| Toggle 56×32 | Spec track `--ctl-20` × 1.8, knob `ctl-20 − 4` |
| Native select popup | Themed `settings-select` menu (`surface`, elevation, inverted selected row) |
| Row crush under 360 px | `container-type` on `.settings-page` + `@container` stack (LY-10) |
| Settings nav wrap chaos | Single scrollable pill row, height `--ctl-32` |
| Choice / theme chips too tall | Segmented `--ctl-28`; choice height `--ctl-32` |
| Web pane crush | Settings stack under 640 px container width (LY-10); Electron keeps `minWidth: 1100` |
| Terminal chrome | Dense tab strip, shell labels, actions right, ANSI from tokens, less padding |

### Measured after fix (web preview ~300 px wide)

- Toggle: **36×20** (was 56×32)
- Select trigger: height **32**; open menu uses `--surface` + elevation, option height **28**, selected inverted
- Settings rows: `flex-direction: column`, controls stay in view (`switchInView: true`)

## Feature quality vs plan (honest)

| Area | Status | Gap |
|---|---|---|
| Closed-catalog settings + workspace merge | Done | — |
| Autosave modes + window close ask | Done | — |
| Monaco options + zoom | Done | — |
| Search toggles / exclude / replace | Done | Multi-file replace UX can deepen |
| Split / breadcrumbs / open editors / history | Done | — |
| applyEdits ask/diff/auto + history snapshot | Partial | `diff` still shares ask-style approval; dedicated accept-in-diff-tab is thinner than VS Code |
| Terminal profile / scrollback / cursor | Done | Shell integration (command detection) out of plan |
| Visual pass all screens | Spot-checked | Full `ui/` library still deferred |

## Still leftover

- Full `ui/` primitives library (Tooltip, Menu, Dialog as shared packages)
- Settings category overflow menu when many pills
- Deeper agent `diff` accept flow
- Panel auto-collapse when width approaches `--editor-min` (LY-5) — not yet automated beyond min window size
