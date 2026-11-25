# RLM IDE — Design System Standard

| | |
|---|---|
| Version | 1.0.0-draft |
| Status | Proposed, awaiting owner approval |
| Last updated | 2026-11-25 |
| Applies to | `apps/desktop/src/renderer` (React 19, Tailwind CSS 4.3, Monaco, xterm.js) and every UI added to RLM IDE |
| Audience | Developers and AI coding agents working on the renderer |

**Normative language.** **MUST** and **MUST NOT** are requirements. **SHOULD** and **SHOULD NOT** need a written reason to break. **MAY** is optional.

**Relationship to other documents.** Section 10 of `docs/spec/MASTER_PROMPT_rlm_ide.md` defined the original look. Its §10.1 (source of the look) and §10.6 (quality bar) stay in force and are restated here. Where this document and §10.2–10.5 disagree, this document wins.

**How an agent should use this file.** Read §0, then the section for the thing you are building. Every rule has an ID; quote the ID in review comments.

## Contents

- [0. Quick rules](#0-quick-rules)
- [1. Why this standard exists](#1-why-this-standard-exists)
- [2. Principles](#2-principles)
- [3. Design language](#3-design-language)
- [4. Token system](#4-token-system)
- [5. Foundations](#5-foundations)
- [6. Interaction states](#6-interaction-states)
- [7. Layout and app shell](#7-layout-and-app-shell)
- [8. Accessibility standard](#8-accessibility-standard)
- [9. Components](#9-components)
- [10. Content](#10-content)
- [11. Theming](#11-theming)
- [12. Code standards](#12-code-standards)
- [13. Enforcement and tooling](#13-enforcement-and-tooling)
- [14. Process and governance](#14-process-and-governance)
- [15. Migration plan](#15-migration-plan)
- [Appendix A. Token reference](#appendix-a-token-reference)
- [Appendix B. Provenance and deliberate deviations](#appendix-b-provenance-and-deliberate-deviations)
- [Appendix C. Legacy to canonical mapping](#appendix-c-legacy-to-canonical-mapping)
- [Appendix D. Glossary](#appendix-d-glossary)
- [Appendix E. Sources](#appendix-e-sources)

---

## 0. Quick rules

These thirteen rules cover most day-to-day work. The rest of the document explains and extends them.

1. **No raw visual values in components.** No hex colours, no `rgb()`, no pixel font sizes, no arbitrary Tailwind values such as `text-[11px]` or `h-[24px]`. Use a token, or add one (§14.1).
2. **Type comes from the scale.** Ten roles (§5.2). Nothing renders below 10 px.
3. **Spacing is the 4 px grid.** Use the steps in §5.3 or their Tailwind equivalents. Nothing else.
4. **Colour means something.** The interface is monochrome. Hue is allowed only for status, diff, the four composer modes and restrained syntax colour.
5. **Build controls from `ui/` primitives.** If a primitive is missing, build it there first, then use it (§9).
6. **Native elements first.** `<button>`, `<input>`, `<select>`, `<dialog>`, `<nav>`, `<table>`. Never a `<div onClick>`.
7. **Keyboard and focus are not optional.** Every action is reachable by keyboard and shows the 2 px focus ring (§8).
8. **Icon-only controls need a name.** `aria-label` plus a Tooltip. `title=` alone is not a label.
9. **One component, one implementation.** Do not copy a button style into a new file.
10. **Motion explains, never decorates.** Use the three durations and three easings. Honour `prefers-reduced-motion`. Streaming text never animates.
11. **Editor and terminal follow the theme.** Monaco and xterm read the same tokens as the shell (§11).
12. **Leave the code cleaner than you found it.** Boundary counts may go down, never up (§13.1).
13. **The user picks from the catalog.** Scheme, palette, form, fonts, sizes, leading and activity-bar side are the options in §11.1. Nothing else is a setting.

---

## 1. Why this standard exists

The renderer has a deliberate, recognisable look and almost no system behind it. Development by several hands, human or agent, drifts without written, checkable rules.

Baseline measured on 2026-11-25 on branch `review/0.2.0` (including the uncommitted appearance work in `appearance.ts`, `theme/presets.ts` and `styles/tokens.css`):

| Area | Measured state | Fixed in |
|---|---|---|
| Typography | 23 distinct font sizes. The five most used are arbitrary values: `text-[11px]` ×77, `[12px]` ×74, `[11.5px]` ×57, `[12.5px]` ×39, `[10.5px]` ×21 | §5.2 |
| Spacing | `--space-1..8` are defined, used 7 times, all inside `tokens.css`, and 0 times in TSX. Layout uses Tailwind numeric utilities, including off-grid `py-[1px]` and `py-[7px]` | §5.3 |
| Tokens | One layer. No type, state, z-index, icon-size or easing tokens | §4, §5 |
| States | Hover fill uses a different mechanism in each preset. Primary-button hover lowers opacity to 0.88, which lowers text contrast with it | §6 |
| Colour | Control boundaries are 1.3–2.1:1. In light themes `--ok` is 4.41:1 (ink) and 3.95:1 (mist), `--warn` is 3.98:1 (mist). Composer mode colours are 1.9–3.1:1 in light | §5.1 |
| Editor and terminal | Monaco themes hard-code the ink palette. xterm uses the default ANSI colours | §11 |
| Accessibility | 3 `aria-label` / `aria-checked` attributes and 2 ARIA roles outside icon markup. 0 `htmlFor`. 129 `title=` doing tooltip and label duty | §8, §9 |
| Primitives | No Tooltip, Menu, Dialog, Tab, Tree or Splitter component. Buttons exist only as CSS classes | §9 |
| Icons | 52 icons drawn at sizes 10–15 px with no size scale | §5.7 |
| Enforcement | A `lint` script exists, but ESLint and Stylelint are not installed. No accessibility or visual tests | §13 |

What is already right and must be kept:

- The monochrome identity, pill buttons, serif display headings and line-art empty states.
- Native `<button>` everywhere (261 uses) and no `<div onClick>` (0).
- A light/dark screenshot pipeline in `evals/feature-check.mjs`.
- User-selectable appearance from the closed catalog (§11.1): scheme, palette, form, fonts, the listed size and leading steps, and activity-bar side.

---

## 2. Principles

| ID | Principle | What it implies |
|---|---|---|
| P1 | **Tokens are the only source of visual values.** | A colour, size, duration or radius that is not a token is a defect. |
| P2 | **Calm and monochrome.** Colour means status, mode or action. | Hue is rationed (§5.1). Fills are inverted (`--accent`) rather than tinted. |
| P3 | **Content before chrome.** | The editor, terminal and agent output get the space. Decoration is confined to welcome, empty states and page headers. |
| P4 | **One control, one implementation.** | Shared primitives live in `ui/`. Callers compose, they do not restyle. |
| P5 | **Keyboard first, pointer friendly.** | Every flow works without a mouse and is fast with one. |
| P6 | **Accessible by default, measurably.** | WCAG 2.2 AA is the floor. Contrast is asserted by a test, not judged by eye. |
| P7 | **Desktop density, with room to breathe.** | The default is compact. The `soft` preset is roomier. Nothing is touch-sized. |
| P8 | **Motion explains.** | Animate state changes and spatial transitions. Never animate streamed content. |
| P9 | **Native where the platform expects it.** | Window chrome, modifier keys and window controls follow the operating system. |
| P10 | **Deviations are deliberate and recorded.** | Breaking a rule requires an entry in Appendix B or a comment naming the rule ID and the reason. |
| P11 | **Choice is a closed catalog.** | The user selects an engineered option (§11.1). Every option already meets this standard. A raw colour, an off-list size, or a free layout is not a setting. |

---

## 3. Design language

RLM IDE looks like a quiet printed page that happens to contain a code editor.

### 3.1 Signature elements

| Element | Rule |
|---|---|
| Monochrome palette | Neutral ladder from near-black to near-white (§5.1). Hue appears only as status, diff, composer-mode and restrained syntax colour. |
| Pill buttons | Filled inverted = primary. Outlined = secondary. No outline = ghost (§9.3 Button). |
| Inverted selection | Selected tabs, tiles and chips invert (`--accent` fill, `--accent-ink` text). List and tree rows highlight with a surface step instead. |
| Serif display headings | `--font-head` in italic at `display` and `display-lg` only, on page titles, welcome and empty states. Never on controls, labels or table headers. |
| Small-caps labels | Uppercase with wide tracking for pills, eyebrows and badges only. Source text stays sentence case; the transform is CSS. |
| Strokes, not shadows, in dark mode | Depth in the dark theme comes from 1–1.5 px strokes. Shadows are for overlays. |
| Line-art and circles | `LineArt` illustrations and `Circles` appear on welcome, empty states and page headers only. Never behind code, chat or terminal. |

### 3.2 Fonts

| Role | Default | Options | Used for |
|---|---|---|---|
| UI | Inter | Vazirmatn, Playfair Display | Everything except code and display headings |
| Display | Same as UI | Playfair Display (italic) | `display`, `display-lg` |
| Code | JetBrains Mono | Vazirmatn | Editor, terminal, inline code, identifiers, file paths |

Fonts are bundled with `@fontsource/*`. The Content Security Policy allows self-hosted fonts only, so no font may load from a network.

---

## 4. Token system

### 4.1 Three layers

```
Layer 1  Primitive    raw values, defined once per palette × scheme
                      --n0 … --n9, status hues
                          │  only the theme layer may read these
Layer 2  Semantic      meaning, stable across palettes
                      --bg, --surface-2, --text-dim, --r-md, --space-12, --fs-body …
                          │  components read only this layer
Layer 3  Component     optional, only when one component must scale alone
                      --tabs-max-w, --page-max
```

- Layer 1 lives in `theme/presets.ts`.
- Layer 2 is emitted by `appearance.ts` onto `<html>` and has CSS defaults in `styles/tokens.css`.
- Layer 3 is defined next to the component that owns it.

### 4.2 Naming grammar

`--<category>-<name>[-<state>]`

| Category | Examples | Notes |
|---|---|---|
| colour (legacy short names) | `--bg`, `--surface-2`, `--text-dim`, `--border-strong`, `--ok` | Existing names are kept: they have 164 `var()` references in TSX alone. New colour tokens follow the grammar: `--border-control`, `--state-hover`, `--mode-plan`. |
| type size | `--fs-body-sm`, `--lh-body-sm` | `fs` = size, `lh` = line height |
| font | `--font-ui`, `--font-head`, `--font-code` | |
| space | `--space-12` | The number is the pixels at base scale |
| control size | `--ctl-28` | The number is the height in pixels at base scale |
| radius | `--r-xs`, `--r-sm`, `--r-md`, `--r-lg`, `--r-full` | |
| stroke | `--stroke`, `--stroke-strong`, `--stroke-divider` | |
| elevation | `--elevation-1`, `--elevation-2` | Exposed to Tailwind as `shadow-1`, `shadow-2` |
| motion | `--motion-fast`, `--motion-hover`, `--motion-slow`, `--motion-ease-out` | |
| layer | `--z-dropdown`, `--z-modal` | |
| icon | `--icon-16` | |
| tracking | `--tracking-tight`, `--tracking-wide`, `--tracking-wider` | |
| state | `--state-hover`, `--state-press` | Translucent layers |

Rules:

- **T-1** A token name describes intent, never appearance. `--text-dim` is right; `--grey-2` as a semantic name is wrong.
- **T-2** No component reads Layer 1. `var(--n3)` in a component is a defect.
- **T-3** No new token duplicates an existing one. Reuse or rename.
- **T-4** Every pixel token is expressed at base scale and multiplied by `--ui-scale` (§5.2).

### 4.3 Resolution order

`appearance.ts` applies, in this order, palette → form preset → fonts and catalog sizes (§11.1). There is no user-colour step (CH-3). Later steps may reference earlier tokens (`--hover-fill` uses `--text`). A later step MUST NOT silently break a contrast pair in §5.1.

### 4.4 Tailwind mapping

Tailwind utilities are token-backed through `@theme inline` in `styles/tokens.css`. Runtime custom properties keep names that differ from the Tailwind theme keys, so the mapping never references itself. The three exceptions are the font keys, which already share a name with their runtime variable: Tailwind emits `--font-ui: var(--font-ui)` and the plain `:root` declaration later in the file overrides it, so the `:root` block MUST stay after `@theme inline`.

```css
@theme inline {
  --color-bg: var(--bg);
  --color-surface: var(--surface);
  --color-surface-2: var(--surface-2);
  --color-surface-3: var(--surface-3);
  --color-line: var(--border);
  --color-line-strong: var(--border-strong);
  --color-ink: var(--text);
  --color-dim: var(--text-dim);
  --color-faint: var(--text-faint);
  --color-accent: var(--accent);
  --color-accent-ink: var(--accent-ink);
  --color-ok: var(--ok);
  --color-warn: var(--warn);
  --color-err: var(--err);

  --text-caption: var(--fs-caption);  --text-caption--line-height: var(--lh-caption);
  --text-label: var(--fs-label);      --text-label--line-height: var(--lh-label);
  --text-body-sm: var(--fs-body-sm);  --text-body-sm--line-height: var(--lh-body-sm);
  --text-body: var(--fs-body);        --text-body--line-height: var(--lh-body);
  --text-body-lg: var(--fs-body-lg);  --text-body-lg--line-height: var(--lh-body-lg);
  --text-title-3: var(--fs-title-3);  --text-title-3--line-height: var(--lh-title-3);
  --text-title-2: var(--fs-title-2);  --text-title-2--line-height: var(--lh-title-2);
  --text-title-1: var(--fs-title-1);  --text-title-1--line-height: var(--lh-title-1);
  --text-display: var(--fs-display);  --text-display--line-height: var(--lh-display);
  --text-display-lg: var(--fs-display-lg); --text-display-lg--line-height: var(--lh-display-lg);
  --leading-prose: var(--lh-prose);

  --radius-xs: var(--r-xs);
  --radius-sm: var(--r-sm);
  --radius-md: var(--r-md);
  --radius-lg: var(--r-lg);
  --radius-full: var(--r-full);

  --shadow-1: var(--elevation-1);
  --shadow-2: var(--elevation-2);

  --ease-out: var(--motion-ease-out);
  --ease-in: var(--motion-ease-in);
  --ease-in-out: var(--motion-ease-in-out);

  --font-ui: var(--font-ui);
  --font-head: var(--font-head);
  --font-code: var(--font-code);
}
```

Resulting utilities: `text-body`, `text-dim`, `bg-surface`, `border-line`, `rounded-md`, `shadow-2`, `ease-out`, `duration-(--motion-hover)`, `h-(--ctl-28)`, `gap-(--space-12)`, `z-(--z-modal)`.

---

## 5. Foundations

### 5.1 Colour

#### 5.1.1 Neutral ladder (Layer 1)

Each palette provides an ordered ladder, darkest to lightest. The two schemes read the same ladder in opposite directions.

| Step | ink dark | ink light | mist dark | mist light |
|---|---|---|---|---|
| n0 | `#0b0b0c` | `#111111` | `#16161a` | `#1a1916` |
| n1 | `#141415` | `#68686d` | `#1e1e24` | `#6c6860` |
| n2 | `#1c1c1e` | `#85858a` | `#28282f` | `#89847b` |
| n3 | `#252528` | `#bdbdb8` | `#32323b` | `#b8b2a6` |
| n4 | `#2a2a2d` | `#d9d9d6` | `#3a3a44` | `#d4cfc5` |
| n5 | `#3a3a3e` | `#deded9` | `#4a4a56` | `#e0dbd2` |
| n6 | `#6a6a70` | `#e9e9e7` | `#787884` | `#ebe8e1` |
| n7 | `#9a9a9f` | `#f2f2f0` | `#a4a4ae` | `#f4f3ef` |
| n8 | `#f4f4f2` | `#ffffff` | `#ececf0` | `#fffcf7` |
| n9 | `#ffffff` | — | `#f0f0f4` | — |

#### 5.1.2 Semantic mapping (Layer 2)

| Token | Dark | Light | Used for |
|---|---|---|---|
| `--bg` | n0 | n7 | Window and editor background (light editor uses `--editor-bg`) |
| `--surface` | n1 | n8 | Cards, panels, popovers |
| `--surface-2` | n2 | n6 | Inputs, code blocks, table headers, selected rows |
| `--surface-3` | n3 | n5 | Scrollbar thumb, hover step |
| `--border` | n4 | n4 | Dividers, subtle outlines |
| `--border-strong` | n5 | n3 | Emphasised outlines (tiles, secondary shapes) |
| `--text-faint` | n6 | n2 | Tertiary text, disabled-looking metadata |
| `--text-dim` | n7 | n1 | Secondary text |
| `--text` | n8 | n0 | Primary text |
| `--accent` | n9 | n0 | Filled primary, inverted selection |
| `--accent-ink` | n0 | n8 | Text on `--accent` |
| `--border-control` | `var(--text-faint)` | `var(--text-faint)` | Boundary of a control that has no other visible identifier |
| `--editor-bg` | n0 | n8 | Monaco and xterm background |

Status and accent tokens (Layer 2, one value per palette × scheme):

| Token | ink dark | ink light | mist dark | mist light |
|---|---|---|---|---|
| `--ok` | `#7fb48a` | `#377545` | `#8abf94` | `#397448` |
| `--warn` | `#d0b06a` | `#846417` | `#d4b87a` | `#826413` |
| `--err` | `#d98080` | `#a83a3a` | `#de9090` | `#b04545` |
| `--diff-add` | `rgba(110,180,120,.18)` | `rgba(60,140,80,.14)` | `rgba(110,180,120,.16)` | `rgba(60,140,80,.12)` |
| `--diff-del` | `rgba(220,110,110,.18)` | `rgba(180,60,60,.12)` | `rgba(220,110,110,.16)` | `rgba(180,60,60,.10)` |

Composer-mode tokens (Layer 2, per scheme):

| Token | Dark | Light | Mode |
|---|---|---|---|
| `--mode-plan` | `#d9a441` | `#8a5f14` | Plan |
| `--mode-debug` | `#da6f6f` | `#a13636` | Debug |
| `--mode-multitask` | `#8d7ef9` | `#5a48c4` | Multitask |
| `--mode-ask` | `#6faf7a` | `#2f7040` | Ask |

#### 5.1.3 Contrast contract

Measured against `--bg` / `--surface` / `--surface-2`. Values are the v1 tokens above.

| Token | ink dark | ink light | mist dark | mist light | Required |
|---|---|---|---|---|---|
| `--text` | 17.86 / 16.72 / 15.45 | 16.85 / 18.88 / 15.53 | 15.31 / 14.07 / 12.42 | 15.83 / 17.18 / 14.37 | ≥ 4.5 |
| `--text-dim` | 7.02 / 6.57 / 6.07 | 4.94 / 5.54 / 4.56 | 7.30 / 6.71 / 5.92 | 4.99 / 5.42 / 4.53 | ≥ 4.5 |
| `--text-faint` | 3.66 / 3.43 / 3.17 | 3.28 / 3.67 / 3.02 | 4.14 / 3.80 / 3.36 | 3.35 / 3.63 / 3.04 | ≥ 3.0 |
| `--ok` | 8.24 / 7.71 / 7.13 | 4.94 / 5.54 / 4.55 | 8.56 / 7.87 / 6.94 | 5.02 / 5.45 / 4.56 | ≥ 4.5 as text, ≥ 3.0 as fill |
| `--warn` | 9.46 / 8.85 / 8.18 | 4.91 / 5.50 / 4.53 | 9.40 / 8.64 / 7.62 | 5.00 / 5.43 / 4.54 | ≥ 4.5 as text, ≥ 3.0 as fill |
| `--err` | 6.89 / 6.44 / 5.95 | 5.62 / 6.30 / 5.19 | 7.30 / 6.71 / 5.92 | 5.00 / 5.42 / 4.54 | ≥ 4.5 as text, ≥ 3.0 as fill |
| `--mode-*` (lowest) | 6.07 / 5.68 / 5.25 | 5.03 / 5.63 / 4.63 | 5.57 / 5.12 / 4.52 | 5.07 / 5.50 / 4.60 | ≥ 4.5 as text |
| `--accent-ink` on `--accent` | 19.67 | 18.88 | 15.88 | 17.18 | ≥ 4.5 |

Ten values change from the current presets to meet the contract. Eight are in light schemes. The other two are dark-scheme mode colours that fell below 4.5:1 on the mist palette.

| Token | Palette | Was | Is | Reason |
|---|---|---|---|---|
| `--text-dim` | ink light | `#6b6b70` | `#68686d` | 4.36:1 on `--surface-2` |
| `--text-dim` | mist light | `#6e6a62` | `#6c6860` | 4.40:1 on `--surface-2` |
| `--text-faint` | ink light | `#96969b` | `#85858a` | 2.63:1 |
| `--text-faint` | mist light | `#9a958c` | `#89847b` | 2.68:1 |
| `--ok` | ink light | `#3f7d4c` | `#377545` | 4.41:1 on `--bg` |
| `--ok` | mist light | `#4a8558` | `#397448` | 3.95:1 on `--bg` |
| `--warn` | ink light | `#8a6a1f` | `#846417` | 4.15:1 on `--surface-2` |
| `--warn` | mist light | `#927428` | `#826413` | 3.98:1 on `--bg` |
| `--mode-debug` | dark (both palettes) | `#d46a6a` | `#da6f6f` | 4.07:1 on mist `--surface-2` |
| `--mode-multitask` | dark (both palettes) | `#8b7cf7` | `#8d7ef9` | 4.23:1 on mist `--surface-2` |

Rules:

- **COL-1** `--text` may sit on any surface. `--text-dim` and status colours may sit on `--bg`, `--surface` and `--surface-2`.
- **COL-2** `--text-faint` carries only non-essential text: disabled text, decorative markers, metadata that is also available elsewhere. It MUST NOT carry instructions, errors, placeholders or the only label of a control.
- **COL-3** `--surface-3` is a background for `--text` only.
- **COL-4** Status is never conveyed by colour alone. Every status colour is paired with a word or icon.
- **COL-5** A control whose boundary is its only visible identifier uses `--border-control`: checkboxes, toggles, and inputs without a visible label (composer, search, inline rename).
- **COL-6** Every form control has a programmatic label. Search, composer and inline inputs without a visible label use `aria-label`.
- **COL-7** `--accent-ink` is part of the palette: the higher-contrast of `#0b0b0c` and `#ffffff` against that palette's `--accent`. The user does not set it (CH-3).
- **COL-8** No component defines a colour. A hue outside the tokens above is a new palette, added through §14.1 and CH-5, not a setting and not a one-off hex.
- **COL-9** The contrast table is asserted by `apps/desktop/test/design-contrast.test.ts` for all four palette × scheme sets (§13.3).

### 5.2 Typography

#### 5.2.1 Scale

Pixels are at base scale (`uiFontSize` = 13). Every size and line height is multiplied by `--ui-scale` = `uiFontSize / 13`.

| Role | Size | Line height | Weight | Tracking | Used for |
|---|---|---|---|---|---|
| `display-lg` | 64 | 72 | 700 | −0.01em | Welcome title only |
| `display` | 44 | 52 | 700 | −0.01em | Page titles (Settings, Hub, Memory), empty-state titles |
| `title-1` | 28 | 36 | 700 | −0.01em | Largest heading inside a page |
| `title-2` | 22 | 26 | 700 | 0 | Section headings |
| `title-3` | 16 | 22 | 600 | 0 | Card and dialog titles, subsection headings |
| `body-lg` | 14 | 20 | 400 | 0 | Prose at the large reading size, Markdown h2 |
| `body` | 13 | 18 | 400 | 0 | Default UI text, chat prose |
| `body-sm` | 12 | 16 | 400 | 0 | Dense chrome: tree rows, tabs, table cells, tooltips, secondary text |
| `label` | 11 | 16 | 500 | 0.06em when uppercase | Buttons, badges, field labels |
| `caption` | 10 | 14 | 500 | 0.12em when uppercase | Eyebrows, keyboard hints, counts |

`display` and `display-lg` use `--font-head`. Every other role uses `--font-ui`.

Prose containers (chat, Markdown) use a relaxed leading: `--lh-prose` = 1.6 in `sharp`, 1.65 in `soft`.

#### 5.2.2 Rules

- **TY-1** Use a role. `text-[13px]` and `font-size: 13px` in a component are defects.
- **TY-2** Nothing renders below 10 px. Chrome sizes start at 13 (§11.1), so `--ui-scale` for chrome is never below 1 and chrome roles stay at or above their base size. Reading sizes start at 10 px.
- **TY-3** Weights: 400 body, 500 labels and emphasised UI text, 600 controls and small-caps, 700 headings. Never lighter than 400.
- **TY-4** Import every weight a role uses. Inter currently ships 400/500/600 while `.heading` asks for 700, and JetBrains Mono ships 400 only. Add `@fontsource/inter/700.css` and `@fontsource/jetbrains-mono/600.css` before relying on bold.
- **TY-5** Tracking: `--tracking-tight` (−0.01em) for `title-1` and above, `--tracking-wide` (0.06em) for uppercase `label`, `--tracking-wider` (0.12em) for uppercase `caption`, 0 everywhere else.
- **TY-6** Uppercase is a style for short labels of three words or fewer. Never uppercase a sentence, a message or body text.
- **TY-7** Code font for: the editor, the terminal, inline code, identifiers, file paths, commit hashes, token counts in tool cards. Code text is never uppercase.
- **TY-8** Numbers that line up in a column use `font-variant-numeric: tabular-nums` and are right-aligned.
- **TY-9** Inside prose, headings are multiples of the prose size: h1 = 1.23em / 700, h2 = 1.08em / 700, h3 and h4 = 1em / 700.
- **TY-10** Line length in prose SHOULD stay between 50 and 120 characters. Constrain the container, never the font size.
- **TY-11** Minimum text size on Windows and Linux is 10 px; 11 px for anything a user must act on.

### 5.3 Spacing

The scale is the Spectrum layout scale without the 56 px step. The number is the pixels.

| Token | px | Tailwind | | Token | px | Tailwind |
|---|---|---|---|---|---|---|
| `--space-1` | 1 | `px` | | `--space-20` | 20 | `5` |
| `--space-2` | 2 | `0.5` | | `--space-24` | 24 | `6` |
| `--space-4` | 4 | `1` | | `--space-32` | 32 | `8` |
| `--space-6` | 6 | `1.5` | | `--space-40` | 40 | `10` |
| `--space-8` | 8 | `2` | | `--space-48` | 48 | `12` |
| `--space-12` | 12 | `3` | | `--space-64` | 64 | `16` |
| `--space-16` | 16 | `4` | | `--space-80` | 80 | `20` |
| | | | | `--space-96` | 96 | `24` |

Rules:

- **SP-1** Spacing in TSX uses the Tailwind column. Spacing in CSS uses the token. Both resolve to the same grid.
- **SP-2** Only the steps above are allowed. `p-7` (28 px), `p-9` (36 px), `gap-2.5` (10 px), `gap-3.5` (14 px) and all literal arbitrary values are defects.
- **SP-3** Closely related items are 4–8 px apart. Groups are 12–16 px apart. Regions are 24 px or more apart.
- **SP-4** Padding inside a control is 6, 8, 12 or 16. A control with 10, 14 or 18 px padding is off-grid.
- **SP-5** One-off layout widths belong in a Layer 3 token (`--tabs-max-w`), not in `w-[220px]`.

### 5.4 Sizing and density

#### 5.4.1 Control sizes

Heights in pixels at base scale. The `sharp` preset is compact and default. `soft` is roomier.

| Token | sharp | soft | Used for |
|---|---|---|---|
| `--ctl-20` | 20 | 22 | Badges, inline chips, toggle track |
| `--ctl-24` | 24 | 26 | Tree rows, dense menu items, inline icon buttons |
| `--ctl-28` | 28 | 30 | Toolbar buttons, menu items, palette rows, compact buttons |
| `--ctl-32` | 32 | 34 | Default buttons and inputs, panel tab strip |
| `--ctl-40` | 40 | 44 | Large buttons, settings tabs, send button |
| `--ctl-48` | 48 | 48 | Comfortable-only surfaces |

Spectrum's desktop heights are 20 / 24 / 32 / 40 / 48. The 28 step is added for IDE chrome.

#### 5.4.2 Layout rhythm

Existing layout tokens are kept and snapped to the spacing scale.

| Token | sharp today → v1 | soft today → v1 |
|---|---|---|
| `--control-px` | 18 → 16 | 20 → 20 |
| `--control-px-sm` | 14 → 12 | 16 → 16 |
| `--control-gap` | 10 → 8 | 12 → 12 |
| `--row-py` | 18 → 16 | 20 → 20 |
| `--row-gap` | 8 → 8 | 10 → 12 |
| `--list-py` | 10 → 8 | 12 → 12 |
| `--section-gap` | 44 → 48 | 48 → 64 |
| `--section-body-gap` | 20 → 20 | 24 → 24 |
| `--hint-gap` | 6 → 6 | 8 → 8 |
| `--nav-gap` | 10 → 8 | 12 → 12 |
| `--page-px` | 40 → 40 | 48 → 48 |
| `--page-py` | 32 → 32 | 36 → 40 |
| `--card-px` | 16 → 16 | 20 → 20 |
| `--card-py` | 14 → 16 | 16 → 16 |
| `--gap-row` | 6 → 6 | 8 → 8 |

Rules:

- **SZ-1** Default control size is `--ctl-32`. `--ctl-40` is for primary actions on focused surfaces. `--ctl-24` and `--ctl-28` are for chrome.
- **SZ-2** Every pointer target is at least 24 × 24 CSS px (WCAG 2.5.8). Icon buttons SHOULD be 28 × 28 or larger where space allows.
- **SZ-3** Control heights, row heights, and every shell region in §7.1 that contains chrome type are multiplied by `--ui-scale` together with type, so text never overflows its control or the title bar, activity bar, tab strip, or status bar. `--ui-scale` comes only from the chrome-size steps in §11.1.
- **SZ-4** New layout tokens MUST be a step of the spacing scale.

### 5.5 Shape

| Token | sharp | soft | Used for |
|---|---|---|---|
| `--r-xs` | 4 px | 6 px | Inline code, checkboxes, keyboard hints |
| `--r-sm` | 8 px | 12 px | Icon buttons, inputs, popovers, code blocks |
| `--r-md` | 14 px | 18 px | Cards, tiles, dialogs |
| `--r-lg` | 20 px | 24 px | Composer, large panels |
| `--r-full` | 999 px | 999 px | Pills, badges, toggle, avatar |

| Token | sharp | soft | Used for |
|---|---|---|---|
| `--stroke-divider` | 1 px | 1 px | Dividers and separators, always |
| `--stroke` | 1.5 px | 1 px | Control outlines |
| `--stroke-strong` | 1.5 px | 1 px | Emphasised outlines |

Rules:

- **SH-1** A pill (`--r-full`) is allowed only on Button, Badge, Toggle, SegmentedControl and the composer send button. Inputs, cards, code blocks, panels and menus never use it.
- **SH-2** Nested corners are concentric: inner radius = outer radius − gap.
- **SH-3** No radius on elements that touch a window or panel edge.
- **SH-4** Stroke caps are round and joins are mitered for icons; strokes are never dashed except to show a drop target or a placeholder.

### 5.6 Elevation and layering

| Token | sharp dark | sharp light | Used for |
|---|---|---|---|
| `--elevation-1` | `0 0 0 1px var(--border)` | `0 1px 2px rgba(0,0,0,.04), 0 8px 24px rgba(0,0,0,.06)` | Cards in the page plane |
| `--elevation-2` | `0 0 0 1px var(--border-strong), 0 24px 60px rgba(0,0,0,.55)` | `0 2px 6px rgba(0,0,0,.06), 0 30px 70px rgba(0,0,0,.14)` | Menus, tooltips, dialogs, floating panels |
| `--scrim` | `rgba(0,0,0,.55)` | `rgba(17,17,17,.35)` | Behind modal dialogs and the command palette |

`soft` keeps its own shadow values. In the dark theme, panels in the shell are separated by 1 px dividers, not by shadow.

| Token | Value | Used for |
|---|---|---|
| `--z-raised` | 10 | Sticky headers, selected rows that overlap |
| `--z-dropdown` | 100 | Menus, context menus, selects, splitters' hover |
| `--z-tooltip` | 200 | Tooltips |
| `--z-modal` | 300 | Dialogs and their scrim, command palette |
| `--z-toast` | 400 | Toasts |
| `--z-drag` | 500 | Drag ghosts |

Rules:

- **EL-1** Only the tokens above. `z-50`, `z-[60]` and `zIndex` literals are defects.
- **EL-2** A toast is above a modal. A tooltip is above a menu. Nothing else overlaps a modal.
- **EL-3** Shadows appear on overlays only. Cards in the page plane use `--elevation-1`.

### 5.7 Icons and illustration

| Token | px | Used with |
|---|---|---|
| `--icon-12` | 12 | `label` text (11 px), badges |
| `--icon-14` | 14 | `body-sm` and `body` text (12–13 px): the default in chrome |
| `--icon-16` | 16 | `body-lg` text, standard buttons and inputs: the default in panels |
| `--icon-20` | 20 | Activity bar, empty-state bullets |
| `--icon-24` | 24 | Welcome and empty states |

Rules:

- **IC-1** Icons are drawn on a 24 × 24 grid with `stroke="currentColor"`, round caps and joins. Stroke 1.7 at 24; it scales with the icon.
- **IC-2** Only the five sizes above. `size={13}` and `size={15}` are defects.
- **IC-3** An icon smaller than 16 px is never the only content of a control.
- **IC-4** Decorative icons carry `aria-hidden`. An icon that conveys meaning has a text label beside it.
- **IC-5** New icons are original SVG in `ui/icons.tsx`, or come from a set under MIT or Apache-2.0 (Fluent UI System Icons, Material Symbols). SF Symbols and Adobe assets are not licensed for this app.
- **IC-6** Line-art illustrations are original, single-weight and appear only in welcome and empty states.

### 5.8 Motion

| Token | sharp | soft | Used for |
|---|---|---|---|
| `--motion-fast` | 80 ms | 120 ms | Press feedback, colour changes on small controls |
| `--motion-hover` | 150 ms | 220 ms | Hover and focus layers, tooltips |
| `--motion-slow` | 200 ms | 300 ms | Popovers, panels, dialogs, page transitions |
| `--motion-ease-out` | `cubic-bezier(0.1, 0.9, 0.2, 1)` | same | Entering, state changes. The default. |
| `--motion-ease-in` | `cubic-bezier(0.9, 0.1, 1, 0.2)` | same | Leaving |
| `--motion-ease-in-out` | `cubic-bezier(0.8, 0, 0.2, 1)` | same | Moving between two positions |

Rules:

- **MO-1** Only these durations and easings.
- **MO-2** Animate `transform` and `opacity`. Animate `background-color` and `border-color` for state changes only. Never animate `width`, `height`, `top` or `left`.
- **MO-3** Nothing streams with animation. Token output, tool output and status changes appear without transitions.
- **MO-4** Panel resizing by drag has no transition. The layout follows the pointer.
- **MO-5** `prefers-reduced-motion: reduce` disables all animation and transition. This is already global and MUST stay.
- **MO-6** The press scale (`transform: scale(0.98)`) is allowed on `--ctl-40` buttons only.

---

## 6. Interaction states

One matrix for every interactive component.

| State | Visual | Pointer | Keyboard | Semantics |
|---|---|---|---|---|
| Hover | `--state-hover` layer over the element's own background | Pointer over | Never triggered by focus alone | — |
| Focus | 2 px ring, `--focus-ring`, offset 2 px | — | `:focus-visible` after keyboard input | Element is focusable |
| Pressed | `--state-press` layer | Button held | Space or Enter held | — |
| Selected | Inverted (`--accent` / `--accent-ink`) for tabs, tiles, chips. `--surface-2` for rows | — | — | `aria-selected`, `aria-checked` or `aria-pressed` |
| Disabled | Opacity 0.45, no hover layer, `cursor: default` | Inert | Not tabbable | `disabled` attribute |
| Loading | Spinner, label kept, width unchanged, `aria-busy="true"` | Inert | Not tabbable | `aria-busy` |
| Read-only | `--surface-2` fill, focusable for copying | — | Tab | `aria-readonly="true"` |
| Dragged | `--state-drag` layer, drag cursor | — | A keyboard alternative exists | Announced |
| Error | 2 px `--err` outline and a message | — | — | `aria-invalid="true"`, message in `aria-describedby` |

State-layer tokens:

| Token | Value | Source |
|---|---|---|
| `--state-hover` | `color-mix(in srgb, var(--text) 8%, transparent)` | Material 3 hover 8 % |
| `--state-focus` | `color-mix(in srgb, var(--text) 10%, transparent)` | Material 3 focus 10 % |
| `--state-press` | `color-mix(in srgb, var(--text) 12%, transparent)` | Material 3 press 10 %, raised one step |
| `--state-drag` | `color-mix(in srgb, var(--text) 16%, transparent)` | Material 3 drag 16 % |
| `--focus-ring` | `var(--text)` | ≥ 3:1 against every surface |

Rules:

- **ST-1** `--hover-fill` becomes an alias of `--state-hover`. Both presets use the state-layer mechanism.
- **ST-2** On an inverted surface, the layer uses `--accent-ink` instead of `--text`. A primary button no longer dims by opacity.
- **ST-3** Focus and hover are independent. Never remove an outline without `:focus-visible` showing the ring.
- **ST-4** Inputs show focus by changing their border to `--text`. Textareas and inputs keep `outline: none` for that reason only.
- **ST-5** In a 24 px or 28 px row, the ring uses `outline-offset: -2px` so it is not clipped by the container.
- **ST-6** A disabled control that needs explanation gets a Tooltip on a wrapper span. Disabled elements do not fire pointer events.

---

## 7. Layout and app shell

### 7.1 Shell anatomy

| Region | Token | Value | Rule |
|---|---|---|---|
| Title bar | `--titlebar-h` | 38 px | §7.5 |
| Activity bar | `--activity-w` | 52 px | Icon buttons 40 × 40 hit area, `--icon-20` glyph. Selected item inverts in a `--r-sm` square. |
| Sidebar | `--panel-min` | 160 px minimum | Resizable. Default width is persisted. |
| Editor tab strip | `--tabs-h` | 36 px | Tabs 30 px tall, `max-width` `--tabs-max-w` (220 px), top corners `--r-sm` |
| Bottom panel strip | `--panel-tabs-h` | 32 px | Tabs `--ctl-28`. Active tab is a pill in `--accent`. |
| Status bar | `--statusbar-h` | 26 px | `label` text in `--text-dim`. Items are full-height targets. |
| Agent panel | `--panel-min` | 160 px minimum | Resizable. Prose uses `--chat-font-size` (default 13 px, a user setting). |
| Window | — | 1100 × 700 minimum | No responsive breakpoints. Layouts adapt by collapsing panels, never by reflowing into columns. |

Heights and `--activity-w` are at base scale (`uiFontSize` 13) and multiply by `--ui-scale` (SZ-3). The only arrangement the user picks is the activity-bar side (§11.1). Panel widths persist inside the minimums above (LY-5). They are not a theme.

### 7.2 Panels and splitters

- **LY-1** Every adjacent pair of panels is separated by a Splitter (`ui/Splitter.tsx`): a 1 px `--border` line with an 8 px hit area.
- **LY-2** The Splitter is focusable: `role="separator"`, `aria-orientation`, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, `aria-label` naming the panel it resizes.
- **LY-3** Keys: Arrow ±8 px, Shift+Arrow ±32 px, Home and End for minimum and maximum, Enter or double-click resets to the default.
- **LY-4** Panel sizes are persisted per workspace and restored on reopen.
- **LY-5** A panel never shrinks below `--panel-min`. The editor area never shrinks below `--editor-min` (320 px).

### 7.3 Pages, forms and settings

- **LY-6** Page content is centred with `max-width` 920 px and `--page-px` side padding.
- **LY-7** Page header: `caption` eyebrow (uppercase, `--tracking-wider`, `--text-dim`), then a `display` heading in italic serif, then an optional `body` subtitle in `--text-dim`.
- **LY-8** Section: `title-2` title, optional `body-sm` hint in `--text-dim` with a 640 px maximum width, then rows separated by `--stroke-divider`.
- **LY-9** Row: label (`body`, 500) and hint (`body-sm`, `--text-dim`) on the leading side, control on the trailing side with a minimum column of 180 px. Rows use `--row-py` padding.
- **LY-10** Label sits above its control in narrow panels (under 360 px) and beside it elsewhere. The pairing is `<label for>` or `aria-labelledby`.
- **LY-11** One column of controls. No multi-column forms.

### 7.4 Lists, trees and tables

- **LY-12** Tree rows are `--ctl-24`, indent 12 px per level, text `body-sm`. List rows are `--ctl-32` minimum.
- **LY-13** Truncation is end-ellipsis on one line. The full value is available in a Tooltip or via `title` on a non-interactive element.
- **LY-14** Selection persists until something else is selected. The focus ring moves independently of selection.
- **LY-15** Row actions appear on hover and `focus-within`, and stay reachable by Tab.
- **LY-16** Tables: header row inverted (`--text` background, `--bg` text, `caption` uppercase), cells `body-sm`, row dividers `--border`, numbers right-aligned with tabular figures.

### 7.5 Windows and the title bar

The app is frameless (`frame: false`, `titleBarStyle: "hidden"`) and draws its own title bar.

- **LY-17** Preferred: let the operating system draw the caption buttons with Electron's Window Controls Overlay (`titleBarOverlay`) on Windows and Linux. Until that lands, the custom caption buttons MUST be at least 24 × 24 CSS px and keep the system order: minimise, maximise or restore, close.
- **LY-18** When the window is inactive, title-bar text and icons use `--text-dim`.
- **LY-19** The bar is a drag region except for its interactive elements (`.drag` / `.nodrag`). At least 32 px of the bar height stays draggable across its width.
- **LY-20** No interactive content sits under the caption-button area.
- **LY-21** Double-clicking empty title bar toggles maximise.
- **LY-22** Shortcuts are written with plus signs and title case: `Ctrl+Shift+P`. `Ctrl P` is a defect.

---

## 8. Accessibility standard

**Target:** WCAG 2.2 Level AA, plus 2.4.13 Focus Appearance (AAA), measured in the running app (§13.6).

### 8.1 Keyboard model

| Context | Keys |
|---|---|
| Global | Tab and Shift+Tab in visual order. Escape closes the topmost layer and returns focus. |
| Buttons, toggles, checkboxes | Space and Enter |
| Tabs | Arrow Left / Right (or Up / Down when vertical), Home, End |
| Tree | Arrow Up / Down, Arrow Right expands, Arrow Left collapses, Home, End, Enter opens, typing jumps |
| Menu | Arrow Up / Down, Arrow Right opens a submenu, Arrow Left or Escape closes, Enter activates, Home, End, typing jumps |
| Dialog | Tab cycles inside. Escape closes unless an unsafe operation is running. Focus returns to the invoker. |
| Listbox, palette | Arrow Up / Down, Enter, Escape, typing jumps |
| Toolbar | Tab between controls |
| Splitter | §7.2 |

Follow the WAI-ARIA Authoring Practices patterns for anything not listed.

- **A11Y-1** Roving tabindex in composite widgets (tabs, trees, menus, toolbars, radio groups). One tab stop per widget.
- **A11Y-2** Focus is never lost. After a dialog, menu or palette closes, focus returns to the element that opened it.
- **A11Y-3** Focus is never fully hidden behind a sticky header, the title bar or a toast (WCAG 2.4.11).
- **A11Y-4** Every drag operation has a keyboard or menu alternative (WCAG 2.5.7).
- **A11Y-5** Shortcuts never override an operating-system shortcut. On macOS `Ctrl` becomes `Cmd` except for `Ctrl+C` and `Ctrl+V`. Build shortcuts through one helper so the platform modifier is applied in one place.

Current shortcuts, which stay as they are: `Ctrl+P` quick open, `Ctrl+Shift+P` commands, `Ctrl+O` open folder, `Ctrl+B` toggle sidebar, `Ctrl+J` toggle panel, `Ctrl+L` toggle agent, `Ctrl+Shift+N` new chat.

### 8.2 Semantics and names

- **A11Y-6** Native HTML before ARIA. ARIA only for widgets HTML lacks: tabs, tree, menu, dialog, listbox, separator, switch.
- **A11Y-7** Every interactive element has an accessible name: visible text, `<label>`, `aria-label` or `aria-labelledby`.
- **A11Y-8** Decorative icons and illustrations carry `aria-hidden="true"`. This is already done for all icons.
- **A11Y-9** Headings are real headings in order (`h1` once per page, then `h2`, `h3`). A styled `<div>` is not a heading.
- **A11Y-10** Landmarks: the title bar is `<header>`, the status bar is `<footer>`, each panel is a `<section>` or `<aside>` with `aria-label`, settings navigation is `<nav>` with `aria-label`.

### 8.3 Live output

- **A11Y-11** Streamed agent text MUST NOT be in an `aria-live` region.
- **A11Y-12** Turn-level status is announced politely once per change: "Agent is working", "Waiting for approval", "Turn finished". Use one `role="status"` region.
- **A11Y-13** Errors and approval requests are announced with `role="alert"` or by moving focus.
- **A11Y-14** Toasts use `role="status"` for information and `role="alert"` for errors.

### 8.4 Contrast, size and motion

- **A11Y-15** The contrast contract in §5.1 holds for every palette × scheme.
- **A11Y-16** The focus ring is 2 px thick with 2 px offset and at least 3:1 against adjacent colours.
- **A11Y-17** Pointer targets are at least 24 × 24 CSS px (§5.4).
- **A11Y-18** `prefers-reduced-motion` is honoured globally (§5.8).
- **A11Y-19** Content survives 200 % enlargement (WCAG 1.4.4): layout scrolls or wraps, never clips or overlaps. Window zoom MUST stay available (the default application menu's zoom commands: `Ctrl+=`, `Ctrl+-`, `Ctrl+0`) and MUST NOT be removed without an equivalent. Chrome size is a catalog step (§11.1), not the 200 % mechanism.
- **A11Y-20** Information is never conveyed by colour alone (COL-4).

### 8.5 Testing

- **A11Y-21** Each `ui/` primitive has a test for its keyboard behaviour and ARIA contract.
- **A11Y-22** The running app is audited with axe on every main surface in dark and light. Zero serious and zero critical violations (§13.6).

---

## 9. Components

### 9.1 Catalog

Status on 2026-11-25.

| Component | File | Status |
|---|---|---|
| Button | `ui/Button.tsx` | To build. Replaces `.btn`, `.btn-primary`, `.btn-sm`, `.btn-ghost`, `.btn-danger` |
| IconButton | `ui/IconButton.tsx` | To build. Replaces `.iconbtn`, `.round-btn` |
| Tooltip | `ui/Tooltip.tsx` | Missing. Replaces 129 `title=` |
| Toggle | `ui/Toggle.tsx` | Move from `settings/fields.tsx` |
| Checkbox | `ui/Checkbox.tsx` | To build. Replaces 4 native checkboxes |
| TextInput, TextArea | `ui/TextInput.tsx`, `ui/TextArea.tsx` | To build. Replaces `.input` and ad hoc inputs |
| Select | `ui/Select.tsx` | Move from `settings/fields.tsx`. Native `<select>` stays |
| SegmentedControl | `ui/SegmentedControl.tsx` | To build. Replaces `.seg`, `.md-seg` |
| Tabs | `ui/Tabs.tsx` | To build. Replaces three ad hoc implementations |
| Tree | `ui/Tree.tsx` | To build. Replaces the Explorer's inline tree |
| Menu, ContextMenu | `ui/Menu.tsx` | To build. Replaces the Explorer's ad hoc menu |
| Dialog | `ui/Dialog.tsx` | To build. Replaces `team/BugDialog.tsx` internals |
| Toast | `ui/Toast.tsx` | Move from `components/Toasts.tsx` |
| CommandPalette | `ui/CommandPalette.tsx` | Move from `components/Palette.tsx` |
| Badge | `ui/Badge.tsx` | To build |
| Kbd | `ui/Kbd.tsx` | Missing |
| Card, Tile, ListRow | `ui/Card.tsx`, `ui/Tile.tsx`, `ui/ListRow.tsx` | To build from `.card`, `.tile`, `.list-row` |
| Splitter | `ui/Splitter.tsx` | Missing |
| Meter | `ui/Meter.tsx` | Move from `agent/ContextMeter.tsx` |
| SearchInput | `ui/SearchInput.tsx` | To build from three ad hoc inputs |
| EmptyState | `ui/EmptyState.tsx` | To build from `components/Welcome.tsx` |
| Markdown | `ui/Markdown.tsx` | Exists |
| Icons, LineArt | `ui/icons.tsx`, `ui/LineArt.tsx` | Exist |
| Agent blocks | `components/agent/*` | Exist as composites. They consume the primitives above |

### 9.2 Conventions for every primitive

- **CP-1** One component per file in `ui/`, named export, TypeScript types exported.
- **CP-2** Render the native element. Props: `size` (`xs` to `lg`), `variant`, `disabled`, `loading` where relevant, `className` appended, `ref` and all `data-*` and `aria-*` attributes forwarded.
- **CP-3** `className` adds layout and spacing. It MUST NOT override colours, type roles, radii or sizes. To change those, add a `variant`.
- **CP-4** Visual styles live in one co-located class in `styles/components.css`. The component never sets colours or sizes inline.
- **CP-5** States follow §6 without extra props.
- **CP-6** Test hook: `data-testid="<component>-<purpose>"`.
- **CP-7** Callers MUST NOT copy a primitive's class list to build a look-alike.

### 9.3 Specifications

Sizes are `sharp` values at base scale.

#### Button

| Aspect | Spec |
|---|---|
| Variants | `primary`: fill `--accent`, text `--accent-ink`. `secondary`: outline `--stroke-strong` in `--text`. `ghost`: no outline, for toolbars and inline actions. `danger`: outline and text in `--err`. |
| Sizes | `xs` `--ctl-24`, `sm` `--ctl-28`, `md` `--ctl-32` (default), `lg` `--ctl-40`. Padding-inline 8 / 12 / 16 / 20. Minimum width 64 at `md` and `lg`. |
| Type | `label`, 600, uppercase, `--tracking-wide`. `lg` uses `body-sm`. |
| Shape | Pill for primary, secondary and danger. `--r-sm` for ghost. |
| DOM | `<button type="button">`. An icon-only Button is forbidden; use IconButton. |
| Rules | One primary per view region. Label is a verb or verb phrase. Never nest interactive elements. `loading` keeps the width. |

#### IconButton

| Aspect | Spec |
|---|---|
| Sizes | `xs` 24 (tree rows, inline), `sm` 28 (toolbars, tabs), `md` 32 (title bar, panel headers), `lg` 40 (activity bar, send button) |
| Shape | `--r-sm` square. `round` variant (`--r-full`) for the send button. |
| Colour | `--text-dim` at rest, `--text` on hover and when active. |
| Required | `aria-label` and a Tooltip. Both say the same thing. A shortcut may follow in the Tooltip. |
| Rules | Never smaller than 24. Never placed so that two targets are closer than 4 px edge to edge. |

#### Tooltip

| Aspect | Spec |
|---|---|
| Trigger | Hover after 500 ms, keyboard focus after 500 ms. Hides after 100 ms away, or on Escape, scroll or click. |
| Position | 4 px from the target, preferring above. Flips when it would leave the window. |
| Content | Plain text, `body-sm`, maximum 260 px wide. No interactive content. |
| Look | Fill `--text`, text `--bg`, `--r-sm`, padding 4 × 8, `--elevation-1`, `--z-tooltip`. |
| Semantics | `role="tooltip"`, linked by `aria-describedby`. |
| Rules | Never the only place for essential information. Never on a disabled element directly (ST-6). Replaces every `title=` on an interactive element. |

#### Toggle, Checkbox

| Aspect | Spec |
|---|---|
| Toggle | Track `--ctl-20` × 36, knob 16. On: `--accent` with `--accent-ink` knob. Off: `--border-control` outline with `--text-dim` knob. `<button role="switch">` with `aria-checked`. |
| Checkbox | Box 16 × 16, `--r-xs`, hit area 24 × 24 including the label. Checked: `--accent` fill, `--bg` tick. Unchecked: `--border-control` outline. Native `<input type="checkbox">`. |
| Rules | Label is clickable and paired with `<label for>`. The click target is the whole control plus label. |

#### TextInput, TextArea, SearchInput

| Aspect | Spec |
|---|---|
| Heights | 24 for inline rename, 28 for compact filters, 32 default |
| Look | Fill `--surface-2`, outline `--stroke` in `--border`, `--r-sm`. Focus border `--text` (ST-4). |
| With a visible label | Outline `--border`. |
| Without a visible label | Outline `--border-control` and `aria-label` (COL-5, COL-6). |
| Placeholder | `--text-dim`. A placeholder never replaces a label. |
| Error | 2 px `--err` outline, message in `--err` below, linked with `aria-describedby`. |
| SearchInput | Leading `--icon-14` search icon, trailing `Kbd` shortcut, height 24 in the title bar, 28 in panels. |
| Rules | Commit on blur and Enter, as `fields.Num` does. `font-code` for paths, identifiers and tokens. |

#### Select

Native `<select>` with the TextInput look, height 32, a trailing chevron, minimum width 180. The popup is drawn by the operating system and is not themed.

#### SegmentedControl

| Aspect | Spec |
|---|---|
| Look | Container: pill outline `--stroke-strong` in `--text`. Options: `--ctl-24` minimum, `label` uppercase 600. Selected option inverted. Dividers `--stroke` in `--border`. |
| Semantics | `role="radiogroup"`; each option `<button role="radio">` with `aria-checked`. |
| Keys | Arrow Left / Right, Home, End. Roving tabindex. |
| Rules | Two to five short options. More options use Select. |

#### Tabs

| Aspect | Spec |
|---|---|
| Editor tabs | Strip `--tabs-h` 36. Tab 30 tall, `--r-sm` top corners, `--icon-14` file icon, `body-sm` label, close IconButton `xs` with `aria-label="Close <name>"`. Maximum width `--tabs-max-w`. Active tab: `--surface` fill. Inactive: transparent, `--text-dim`. |
| Panel tabs | Strip `--panel-tabs-h` 32. Tab `--ctl-28`. Active tab is a pill in `--accent` with `--accent-ink` text. |
| Settings tabs | Button `md`, secondary, or Tile (§Tile). |
| Semantics | `role="tablist"`, `role="tab"` with `aria-selected` and `aria-controls`, `role="tabpanel"` with `aria-labelledby`. |
| Keys | Arrow Left / Right, Home, End. Automatic activation. Close with the close button, `Ctrl+W` or middle click. |
| Rules | The strip never wraps. Overflow scrolls with the wheel and lists in an overflow menu. At least one tab stays selected where tabs own content. An unsaved file shows a dot, not only a colour. |

#### Tree

| Aspect | Spec |
|---|---|
| Row | `--ctl-24`, indent 12 px per level, disclosure `--icon-12`, file or folder `--icon-14`, label `body-sm`. |
| States | Hover `--state-hover`. Selected `--surface-2`. Focus ring inset (ST-5). Active file keeps `--text`; others `--text-dim` for decorations only. |
| Semantics | `role="tree"`, `role="treeitem"` with `aria-expanded`, `aria-level`, `aria-selected`. |
| Keys | §8.1. Rename with `F2`, delete with `Delete`. |
| Rules | Git decorations are letters (`M`, `A`, `D`), never colour alone. Inline rename uses TextInput at height 24. |

#### Menu and ContextMenu

| Aspect | Spec |
|---|---|
| Look | `--surface`, `--r-sm`, `--elevation-2`, `--z-dropdown`, minimum width 160, maximum 300, padding-block 4. |
| Item | `--ctl-24` dense or `--ctl-28` default, padding-inline 12, `body-sm`. Hover and keyboard cursor: `--state-hover`. Disabled: opacity 0.45. |
| Shortcut | Right-aligned, `body-sm`, `--text-dim`, in the UI font. The trailing slot is for shortcuts only. |
| Groups | Separated by `--stroke-divider`. Up to three groups. Submenus one level deep. |
| Semantics | `role="menu"`, `role="menuitem"` or `role="menuitemcheckbox"` with `aria-checked`, `aria-haspopup` on items that open a submenu. |
| Keys | §8.1. Focus returns to the invoker. Click outside or Escape closes. |
| Rules | Frequent actions first, destructive actions last and separated. Unavailable items are hidden in context menus and dimmed in dropdown menus. |

#### Dialog

| Aspect | Spec |
|---|---|
| Width | 480 (`sm`), 640 (`md`), 800 (`lg`). Padding 24. `--r-md`, `--surface`, `--elevation-2`, `--z-modal`, `--scrim` behind. |
| Anatomy | Title `title-3`. Body `body`. Footer with buttons right-aligned: the cancelling action, then the primary. |
| Semantics | `<dialog>` or `role="dialog"` with `aria-modal="true"` and `aria-labelledby`. |
| Keys | §8.1. Enter activates the primary unless focus is on another button. |
| Rules | One modal at a time. The primary button names the consequence ("Delete file"), not "OK". A destructive primary uses `danger`. |

#### Toast

| Aspect | Spec |
|---|---|
| Look | `--surface`, `--r-sm`, `--elevation-2`, `--z-toast`, padding 12 × 16, width 320 to 420, bottom-right with 16 px insets. Up to three visible. |
| Content | Message `body-sm`, optional one action (Button `xs`, ghost). |
| Timing | Information dismisses after 5 s or on Escape or click. Errors stay until dismissed. |
| Semantics | `role="status"` for information, `role="alert"` for errors. |
| Rules | Never the only record of an error. Errors are also written to the Problems panel. |

#### CommandPalette (quick open and commands)

| Aspect | Spec |
|---|---|
| Look | 600 wide, at most 90 % of the window, 80 px from the top. Input height `--ctl-40`. Rows `--ctl-28`. `--surface`, `--r-md`, `--elevation-2`, `--z-modal`, `--scrim` behind. |
| Row | Leading `--icon-14`, label `body`, trailing `Kbd` or `body-sm` hint in `--text-dim`. |
| Semantics | `role="dialog"` with `aria-label`. List: `role="listbox"`, rows `role="option"` with `aria-selected`, input holds `aria-activedescendant` and `aria-controls`. |
| Keys | §8.1. |
| Rules | No-results state names what was searched. Matched characters are emphasised with weight, not colour alone. |

#### Badge

| Aspect | Spec |
|---|---|
| Sizes | Height `--ctl-20`, padding-inline 8. Count badges: minimum 16, padding-inline 5, `caption`. |
| Variants | `neutral`: `--surface-2` fill, `--text-dim` text. `outlined`: `--border-strong` outline, `--text`. `ok`, `warn`, `err`: status colour at 14 % over the surface as fill, status colour as text. |
| Type | `label` or `caption`, 600, uppercase, `--tracking-wide`. |
| Rules | A status Badge includes a word or icon (COL-4). Package versions use `font-code` and are not uppercase. |

#### Kbd

| Aspect | Spec |
|---|---|
| Look | `label`, UI font, weight 500, `--surface-2` fill, `--stroke-divider` in `--border`, `--r-xs`, padding 0 × 6, minimum height 18. |
| Rules | Shows one key or chord as written in LY-21. Never styled as code. |

#### Card, Tile, ListRow

| Aspect | Spec |
|---|---|
| Card | `--surface`, `--r-md`, `--elevation-1`, padding `--card-py` × `--card-px`. At most one interactive element. |
| Tile | Card with minimum height 80, padding 12 × 16, label at the bottom. Selected tile inverts. Used on welcome-style surfaces and settings sections only. |
| ListRow | Minimum height `--ctl-32`, padding-block `--list-py`, divider `--border`. Leading icon or avatar, title `body`, secondary line `body-sm` in `--text-dim`, trailing actions (LY-15). |

#### Splitter

See §7.2. Look: 1 px `--border` line; on hover and focus the line becomes `--text-dim`; while dragging, `--text`.

#### Meter (context and progress)

| Aspect | Spec |
|---|---|
| Look | Track 4 px, `--r-full`, fill `--surface-3`. Value bar `--text`. Marker at the compaction trigger: 2 px `--text-dim`. Labels `caption`. |
| Thresholds | Above 85 % the bar is `--warn`. Above 95 % it is `--err`. The percentage is always shown as text. |
| Semantics | `role="progressbar"` with `aria-valuenow`, `aria-valuemin`, `aria-valuemax` and `aria-label`. |

#### EmptyState

| Aspect | Spec |
|---|---|
| Anatomy | Optional line-art illustration. Title `display` in italic serif. One line `body` in `--text-dim` saying what this place is for. Up to two actions: one primary `lg`, one secondary `lg`. Optional shortcut list using `Kbd`. |
| Layout | Centred in the available area. `Circles` may sit behind. |
| Rules | Never in the editor area while a file is open. The illustration never carries information. |

#### Markdown (chat prose)

| Element | Spec |
|---|---|
| Body | `--chat-font-size`, `--lh-prose`, `--text` |
| Headings | TY-9: h1 1.23em / 700, h2 1.08em / 700, h3 and h4 1em / 700. Top margin 12, bottom 6. |
| Inline code | `font-code`, one step below the prose size, `--surface-2`, `--r-xs`, padding 1 × 5 |
| Code block | `--surface-2`, `--r-sm`, padding 10 × 12. Header row with language and a copy IconButton `xs`. |
| Table | LY-16 |
| Link | `--text`, underlined, offset 2 px |
| Blockquote | 3 px `--text` bar at the start, `--text-dim` text |
| Rules | Selectable text (`.selectable`). Copy buttons appear on hover and on keyboard focus. |

#### Agent blocks

| Block | Spec |
|---|---|
| Tool call card | Row `--ctl-28`: chevron, `--icon-14`, name in `font-code` `body-sm`, duration `body-sm` in `--text-dim` at the end. Expanded body `--surface-2`. Toggles with a `<button aria-expanded>`. |
| Thought row | Disclosure `<button>`: "Thought" in `body-sm` `--text-dim`, token count `--text-dim`. |
| Approval card | Card with `--r-md`. Message `body`. Two buttons, `md`: the safe choice is primary and receives focus. |
| Pinned card | Card with `display` title in italic serif and `body-lg` quote. |
| Sub-agent | Indented under its parent step. Streamed text follows MO-3. |
| Compaction notice | Single `body-sm` row in `--text-dim` with a disclosure. |

#### Composer

| Aspect | Spec |
|---|---|
| Look | `--surface`, `--r-lg`, `--stroke` in `--border`, padding 12, minimum height 96. Focus-within: border `--text`. |
| Placeholder | `--text-dim` (COL-2) |
| Send | IconButton `lg`, round, primary. Disabled when empty. |
| Modes | SegmentedControl or Badge chips coloured with `--mode-*`. The mode is written as text (COL-4). |
| Attachments | Chips above the input: `--icon-14`, file name `body-sm`, remove IconButton `xs`. |
| Keys | Enter sends. Shift+Enter inserts a newline. `@` opens the file mention list (listbox). |

---

## 10. Content

### 10.1 Voice

- **CX-1** Sentence case everywhere, including buttons, titles and errors. Uppercase is a CSS style on labels (TY-6).
- **CX-2** Buttons are verbs: "Open folder", "Re-check", "Save". No ending punctuation. "Close" leaves without saving, "Cancel" abandons, "Done" finishes.
- **CX-3** Errors say what happened and what to do next, and name the failing item. No blame, no exclamation marks, no raw stack traces without a "Show details" control.
- **CX-4** Empty states say what the place is for and offer one clear next step.
- **CX-5** Confirm only irreversible actions. The button names the consequence.
- **CX-6** Shortcuts are written `Ctrl+Shift+P` (LY-21).
- **CX-7** Token counts: below 10,000 show the integer (`17863`). From 10,000 abbreviate with a lowercase `k` (`33k`). Never both styles in one view.
- **CX-8** Durations: under a minute as seconds with one decimal (`5.8s`). A minute or more as `m:ss`.
- **CX-9** No humour, no exclamations, no marketing language in the tool.

### 10.2 Terms

Use these words in UI text and do not substitute synonyms.

| Term | Meaning |
|---|---|
| Agent | The AI that plans, writes REPL cells and answers |
| Turn | One request from the user through to the agent's final answer |
| REPL cell, cell | A code block the agent runs in the Python kernel |
| Tool call | A named tool the agent runs, shown as a card |
| Approval | A request for the user to allow an action |
| Thought | A reasoning step shown as a collapsible row |
| Sub-agent | A parallel worker started by the agent |
| Checkpoint | The summary that replaces earlier conversation |
| Context | The model's window, shown by the meter |
| Kernel | The Python process that runs cells |
| Memory | Long-term facts recalled into chats |
| Skill | A reusable instruction set the agent can load |
| MCP server | An external tool server |
| Model, Hub | A configured LLM, and the screen that manages models |

### 10.3 Right-to-left readiness

Persian is a supported reading option through Vazirmatn, and the UI may be translated later.

- **CX-10** Use logical properties: `padding-inline`, `margin-inline`, `inset-inline-start`. In Tailwind: `ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`, `text-start`.
- **CX-11** Never position with `left` or `right` in CSS or `left-` / `right-` utilities.
- **CX-12** Icons that imply direction (chevrons, arrows, reply) must have a mirrored variant or flip with `rtl:` utilities.
- **CX-13** No text baked into SVG.

---

## 11. Theming

The user does not invent a visual value. They choose among options that were designed against this standard and already pass it. `AppearanceSettings` in `packages/contracts/src/settings.ts` stores that choice. It does not accept a value the catalog omits.

### 11.0 Closed catalog

- **CH-1** Settings offers only the options in §11.1. A control for a hex colour, an arbitrary length, an arbitrary font family, or a free layout is a defect.
- **CH-2** An option that fails contrast, the type floor, target size, or shell fit is not offered. The catalog is the set that passes. It is not a wider range that is later clamped or merely warned about.
- **CH-3** There is no user colour override. `appearance.colors` is not applied. A stored value is ignored. A new set of colours is a palette preset (§14.1, CH-5).
- **CH-4** Size and leading are the discrete steps in §11.1. An integer inside a min/max range is not a step unless it is listed.
- **CH-5** Adding an option amends §11.1 and the enum or preset that implements it in the same change. The contrast test (§13.3) must pass for every new palette × scheme pair before the option ships.

### 11.1 Catalog

Axes are independent. `system` resolves to `dark` or `light` before paint, so the colour combinations are the four palette × scheme pairs. Form does not change colour. `sharp` and `soft` are packages: radius, stroke, shadow, motion, control size and layout rhythm change together. The user does not set those parts one by one.

| Axis | Setting | Options | What the option changes |
|---|---|---|---|
| Scheme | `colorScheme` | `dark`, `light`, `system` | Which direction the neutral ladder is read |
| Palette | `palette` | `ink`, `mist` | Layer 1 values and status hues. Both pass §5.1.3 in both schemes |
| Form | `chrome` | `sharp` (default), `soft` | The package in §5.4–§5.8. Not a separate density control |
| UI font | `uiFont` | `inter`, `playfair`, `vazirmatn` | `--font-ui` |
| Code font | `codeFont` | `jetbrains`, `vazirmatn` | `--font-code` |
| Chrome size | `uiFontSize` | `13`, `14`, `16`, `18`, `20`, `24` | `--ui-scale` = value / 13. The floor is 13 so `label` stays at least 11 px (TY-11) and chrome never scales below its base |
| Reading size | `chatFontSize`, `terminalFontSize`, editor `fontSize` | `10`, `12`, `13`, `14`, `16`, `18`, `20`, `24` | That reading surface only. Floor is 10 px (TY-2). These do not scale chrome |
| Leading | `editorLineHeight`, `terminalLineHeight` | `1.4`, `1.6`, `1.8` | Compact, standard, relaxed. One step per surface |
| Layout | `activityBarSide` | `left`, `right` | The only shell arrangement |

Editor minimap, word wrap and diff layout are booleans about the editor. They do not change tokens and they are not theme axes.

Rules:

- **TH-1** Every combination of scheme, palette and form MUST pass the contrast contract. It is tested for all four scheme × palette pairs (§13.3).
- **TH-2** The CSS defaults in `tokens.css` MUST equal the `ink` palette with the `sharp` form and chrome size 13. A test compares the two so the first paint matches the applied theme.
- **TH-3** `appearance.ts` MUST NOT read `appearance.colors`. Settings MUST NOT offer a colour field. CH-3 is the whole rule.
- **TH-4** `--accent-ink` comes from the active palette (COL-7).
- **TH-5** Any catalog change re-derives the Monaco theme and the xterm theme (§11.2, §11.3). A stored colour override does not.
- **TH-6** At chrome size 24, scaled shell regions still contain their text (SZ-3). This is true by construction because those regions use the same `--ui-scale` as the type.

### 11.2 Monaco

Monaco cannot read CSS variables, so the theme is generated from the computed tokens whenever appearance changes and registered under a name that encodes the palette and scheme.

| Monaco colour | Source | ink dark | ink light |
|---|---|---|---|
| `editor.background` | `--editor-bg` | `#0b0b0c` | `#ffffff` |
| `editor.foreground` | `--text` 93 % over `--editor-bg` | `#e4e4e2` | `#222222` |
| `editorLineNumber.foreground` | `--text-faint` | `#6a6a70` | `#85858a` |
| `editorLineNumber.activeForeground` | `--text-dim` | `#9a9a9f` | `#68686d` |
| `editor.lineHighlightBackground` | `--text` 4 % over `--editor-bg` | `#141415` | `#f5f5f5` |
| `editor.selectionBackground` | `--editor-selection` | `#3a3a3a` | `#e0e0e0` |
| `editorCursor.foreground` | `--text` | `#f4f4f2` | `#111111` |
| `editorIndentGuide.background1` | `--border` | `#2a2a2d` | `#d9d9d6` |
| `editorWidget.background`, `.border` | `--surface`, `--border` | | |
| `diffEditor.inserted*`, `removed*` | `--diff-add`, `--diff-del` | | |
| `scrollbarSlider.background` | `--text` 15 % over `--editor-bg` | | |

`--editor-selection` is `--text` at 20 % (dark) or 13 % (light) over `--editor-bg`. The editor selection is a tint, not the inverted selection used for UI text, so code stays readable while selected.

Token colours:

| Token | Dark | Light | Required on `--editor-bg` |
|---|---|---|---|
| comment = `--text-faint`, italic | `#6a6a70` | `#85858a` | ≥ 3.0 |
| keyword = `--text`, bold | `#f4f4f2` | `#111111` | ≥ 4.5 |
| `--syntax-string` | `#b9c7b2` | `#3f6b48` | ≥ 4.5 |
| `--syntax-number` | `#d6c19a` | `#8a6a1f` | ≥ 4.5 |
| `--syntax-type` | `#c9c9cf` | `--text-dim` | ≥ 4.5 |
| delimiter = `--text-dim` | `#9a9a9f` | `#68686d` | ≥ 4.5 |

Today's line numbers are 1.88:1 (dark) and 1.75:1 (light). They rise to the `--text-faint` level.

### 11.3 Terminal

| xterm colour | Source |
|---|---|
| `background`, `cursorAccent` | `--editor-bg` |
| `foreground`, `cursor` | `--text` |
| `selectionBackground` | `--editor-selection` |

The ANSI palette is defined per scheme and shared by both palettes. Contrast is measured on `--bg`.

| Colour | Dark | Ratio | Light | Ratio |
|---|---|---|---|---|
| black | `--surface-3` | | `#a8a8a3` | 2.13 |
| red | `#e57d76` | 7.05 | `#b24f4b` | 4.55 |
| green | `#65aa70` | 7.06 | `#387c45` | 4.53 |
| yellow | `#bd9536` | 7.04 | `#8f6800` | 4.52 |
| blue | `#7c9bd3` | 7.01 | `#516ea3` | 4.56 |
| magenta | `#d282a9` | 7.03 | `#a2567c` | 4.51 |
| cyan | `#56a8a7` | 7.08 | `#227a7a` | 4.53 |
| white | `--text-dim` | | `--text-dim` | |
| brightBlack | `--text-faint` | | `--text-faint` | |
| brightRed | `#ffa79e` | 10.56 | `#90312f` | 7.03 |
| brightGreen | `#88ce92` | 10.58 | `#165e29` | 7.02 |
| brightYellow | `#e2b85d` | 10.54 | `#704a00` | 7.02 |
| brightBlue | `#9fbff9` | 10.58 | `#365184` | 7.02 |
| brightMagenta | `#f8a5cc` | 10.54 | `#81385e` | 7.04 |
| brightCyan | `#79cbca` | 10.50 | `#005b5c` | 7.07 |
| brightWhite | `--text` | | `--text` | |

Normal colours are at least 4.5:1. Bright colours are at least 7:1 in light schemes and, in dark schemes, lighter than their normal pair.

### 11.4 High contrast

Reserved for a later version. When added it is a palette (`high`) whose `--border`, `--border-strong` and `--border-control` are at least 3:1 against every surface, and which also responds to `prefers-contrast: more`.

---

## 12. Code standards

### 12.1 Where things live

| Path | Holds |
|---|---|
| `renderer/src/theme/presets.ts` | Layer 1 values and the form presets. The only file with colour literals besides `monaco.ts` syntax accents |
| `renderer/src/appearance.ts` | Applies the catalog selection (§11.1) to `<html>` |
| `renderer/src/styles/tokens.css` | Layer 2 defaults, the `@theme inline` mapping, base element styles |
| `renderer/src/styles/components.css` | Class-based styles of primitives |
| `renderer/src/ui/` | Primitives, icons, Markdown |
| `renderer/src/components/` | Screens and composites that consume primitives |
| `renderer/src/components/settings/fields.tsx` | Settings-specific composites only (`Section`, `Row`, `Num`, `Bytes`) |
| `apps/desktop/test/design-*.test.ts` | Boundary, contrast and token tests |

### 12.2 CSS and Tailwind

- **CODE-1** Allowed utilities are those backed by tokens: colour (`bg-surface`, `text-dim`, `border-line`), type (`text-body`, `text-title-2`), radius, shadow, ease, font, and spacing from the §5.3 table.
- **CODE-2** Literal arbitrary values are forbidden: `text-[11px]`, `h-[24px]`, `rounded-[10px]`, `w-[380px]`. The CSS-variable form is allowed: `h-(--ctl-28)`, `z-(--z-modal)`, `duration-(--motion-hover)`.
- **CODE-3** `!important` modifiers are forbidden. The close button's `hover:!bg-err hover:!text-white` becomes a `danger-window` variant.
- **CODE-4** `style={{ … }}` is allowed only for runtime values (a menu position, a width from a drag) and for CSS variables not exposed as utilities. No colour or size literals.
- **CODE-5** No CSS-in-JS library. The Content Security Policy allows inline styles, but runtime-injected styles are out of scope for this codebase.
- **CODE-6** Colours appear only in `theme/presets.ts` and, as CSS defaults mirroring it, in `tokens.css`. A hex anywhere else is a defect.
- **CODE-7** Prefer `color-mix()` over new fixed tints so a palette change propagates. The user never supplies the mixed colour (CH-3).

### 12.3 Components

- **CODE-8** Follow §9.2.
- **CODE-9** Styling depends on state through `aria-*` and `data-*` attributes, not on class-name string building in JSX.
- **CODE-10** No reading of layout for styling (no `getBoundingClientRect` to decide a colour).
- **CODE-11** Lists longer than 200 rows are virtualised.
- **CODE-12** Resize and drag handlers are throttled with `requestAnimationFrame`.

### 12.4 Tests

- **CODE-13** Each `ui/` primitive has `apps/desktop/test/ui/<name>.test.tsx` with `// @vitest-environment jsdom` at the top. It covers rendering, each state, each keyboard handler and the ARIA contract.
- **CODE-14** Vitest currently runs in the `node` environment. Add `jsdom` and `@testing-library/react` as dev dependencies in Phase 0.

---

## 13. Enforcement and tooling

Rules that are not checked are suggestions. Each rule family has a gate.

### 13.1 Boundary test

`apps/desktop/test/design-boundaries.test.ts` scans `apps/desktop/src/renderer/**/*.{ts,tsx,css}` and counts violations per pattern. Counts are stored in `apps/desktop/test/design-baseline.json`. The test fails when a count is above its baseline. Lowering a baseline is part of the change that fixes the code.

| Pattern | Counted in | Allowed only in |
|---|---|---|
| Colour literal: `#rgb`, `#rrggbb`, `rgb(`, `rgba(`, `hsl(` | `.ts`, `.tsx`, `.css` | `theme/presets.ts`, `monaco.ts` |
| Pixel font size: `font-size: <n>px`, `text-[<n>px]` | `.tsx`, `.css` | `tokens.css` (token definitions) |
| Literal arbitrary utility: `-[<value>]` not starting with `(--` | `.tsx` | nowhere |
| `!` important modifier inside a class string | `.tsx` | nowhere |
| `title=` on `button`, `a`, `input`, `select`, `textarea` | `.tsx` | nowhere |
| `style={{` containing a colour or pixel literal | `.tsx` | nowhere |
| Legacy token names from Appendix C | `.ts`, `.tsx`, `.css` | `tokens.css` alias block |

### 13.2 Lint

- ESLint with a flat config at the repository root: `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, and `eslint-plugin-jsx-a11y` with the strict config.
- Stylelint on `styles/*.css`: `color-no-hex` (ignored in the token file), no pixel value for `font-size` outside the token file.
- `pnpm lint` must pass. Today the script exists and ESLint is not installed.

### 13.3 Contrast test

`apps/desktop/test/design-contrast.test.ts` imports the presets and asserts §5.1.3 for all four palette × scheme sets, plus the Monaco token colours (§11.2) and the ANSI palette (§11.3). On failure it prints the pair and the measured ratio.

### 13.4 Token tests

- CSS defaults equal the `ink` / `sharp` presets at chrome size 13 (TH-2).
- Every token used in the renderer is defined (`var(--x)` references resolved against the token set).
- Every Layer 3 token is documented in Appendix A.
- The enums and size lists in `AppearanceSettings` are exactly the catalog in §11.1. A value the catalog omits fails the test.

### 13.5 Visual regression

`evals/feature-check.mjs` already captures light and dark screenshots. Extend it to every palette × scheme × form and compare against committed baselines in `docs/screenshots/`. A difference above 0.1 % of pixels fails the check until the baseline is updated on purpose.

### 13.6 Accessibility audit

`evals/a11y-check.mjs` loads `axe-core` through the existing CDP helper (`evals/lib/cdp.mjs`) on each main surface in dark and light. Zero `serious` and zero `critical` violations.

### 13.7 Gates

A change that touches the renderer passes: `pnpm typecheck`, `pnpm test`, `pnpm lint`, the contrast test, and the accessibility audit for the surfaces it changes.

---

## 14. Process and governance

### 14.1 Adding a token

1. Check that no existing token fits (T-3).
2. Name it by the grammar (§4.2).
3. Add the value to `theme/presets.ts` or `tokens.css`, never to a component.
4. If it is a colour, add its pairs to the contrast test.
5. Add it to Appendix A.

### 14.2 Adding or changing a component

1. Check the catalog (§9.1). Extend an existing primitive if it is close.
2. Write or update the specification in §9.3 first: anatomy, sizes, states, semantics, keys.
3. Implement in `ui/` with its test file (CODE-13).
4. Adopt it in the places that need it and lower the boundary baseline.

### 14.3 Breaking a rule

Add a comment at the site naming the rule ID and the reason. If the exception is permanent, add a row to Appendix B. Exceptions are reviewed at each version.

### 14.4 Versioning

This document follows semantic versioning. Adding a token or component is a minor change. Renaming or removing a token, or changing a value that moves pixels, is a major change. Changes are listed in the change log below.

| Version | Date | Change |
|---|---|---|
| 1.0.0-draft | 2026-11-25 | First complete draft. Appearance choice is the closed catalog in §11.1 (P11, CH-1–CH-5). Raw colour overrides are not a setting. |

### 14.5 Definition of done for a UI change

- [ ] No value outside a token (boundary counts did not rise)
- [ ] Type, spacing, radius and sizes come from §5
- [ ] States follow §6 and look right in dark and light
- [ ] Works by keyboard; focus ring visible; focus order sensible
- [ ] Every control has a name; icon-only controls have `aria-label` and a Tooltip
- [ ] Editor, terminal and syntax follow the active theme if affected
- [ ] Light and dark screenshots checked for the palette in use
- [ ] Primitive test added or updated
- [ ] Monospace and Persian font options still render without clipping
- [ ] Any new appearance option is a row in §11.1, and every combination it creates still passes §5 and §13.3

### 14.6 Review checklist

A reviewer rejects a renderer change that introduces a raw colour, a pixel font size, a literal arbitrary utility, a `title=`-only label, a new `z-` literal, a `<div onClick>`, a copy of an existing primitive's styles, or a setting that accepts a visual value outside §11.1.

---

## 15. Migration plan

Phases are ordered so that each one leaves the app working and visibly unchanged, except where noted.

### Phase 0 — Guardrails (no visual change)

- Add ESLint, Stylelint, `jsdom` and `@testing-library/react`.
- Add the boundary test with today's counts as the baseline.
- Add the contrast test against the current presets. It fails for the ten values listed in §5.1.3; record that as the expected result.

*Done when:* `pnpm lint`, `pnpm test` and the baseline check run in one command.

### Phase 1 — Tokens

- Add the type, size, state, layer, icon, motion and mode tokens (Appendix A).
- Rename the spacing tokens per Appendix C in one change.
- Apply the ten colour corrections.
- Add `--border-control`.
- Unify hover on the state-layer mechanism (ST-1, ST-2).
- Stop applying `appearance.colors`. Settings drops the colour fields (CH-3, TH-3). Stored values are ignored.

*Done when:* the contrast test passes for all four palette × scheme sets, and no settings control writes a hex colour. Visible change: light-mode secondary text and status colours are slightly darker; primary buttons no longer dim on hover. A previously saved colour override no longer changes the theme.

### Phase 2 — Typography

- Replace the 23 sizes with the ten roles using the mapping in Appendix C.
- Import Inter 700 and JetBrains Mono 600.
- Introduce `--ui-scale` from the chrome-size steps only (§11.1). Shell regions that contain chrome type scale with it (SZ-3).
- Restrict font size and leading controls to the catalog steps (CH-4).

*Done when:* the boundary test reports zero pixel font sizes. Visible change: half-pixel sizes (11.5, 12.5, 13.5) round to the nearest role.

### Phase 3 — Editor and terminal

- Generate the Monaco theme from tokens (§11.2).
- Define the xterm ANSI palette and derive its theme (§11.3).
- Derive `--accent-ink` from the active palette (COL-7, TH-4).

*Done when:* switching palette changes the editor and terminal in the same frame. A stored colour override does not (TH-5). Visible change: line numbers and light-mode comments become more legible; terminal colours become muted.

### Phase 4 — Primitives

Build in this order, adopting each as it lands: Tooltip, IconButton, Button, Kbd, Badge, TextInput and SearchInput, Tabs, Menu, Dialog, Tree, Splitter, Toast, CommandPalette, Toggle and Checkbox, SegmentedControl, Card, Tile and ListRow, Meter, EmptyState.

*Done when:* every ad hoc implementation listed in §9.1 is replaced and the `title=` count on interactive elements is zero.

### Phase 5 — Accessibility

- Add the semantics and keyboard behaviour in §8 to every composite.
- Add `evals/a11y-check.mjs`.

*Done when:* the audit reports zero serious and zero critical violations on all surfaces, in dark and light.

### Phase 6 — Visual regression

- Extend `evals/feature-check.mjs` to all palette × scheme × form combinations and commit baselines.

*Done when:* an unintended visual change fails the check.

---

## Appendix A. Token reference

Values are for the `sharp` form at base scale. `soft` values are in §5.

```css
:root {
  /* Scale: uiFontSize / 13, set by appearance.ts */
  --ui-scale: 1;

  /* Type: size and line height (§5.2) */
  --fs-display-lg: calc(64px * var(--ui-scale));  --lh-display-lg: calc(72px * var(--ui-scale));
  --fs-display:    calc(44px * var(--ui-scale));  --lh-display:    calc(52px * var(--ui-scale));
  --fs-title-1:    calc(28px * var(--ui-scale));  --lh-title-1:    calc(36px * var(--ui-scale));
  --fs-title-2:    calc(22px * var(--ui-scale));  --lh-title-2:    calc(26px * var(--ui-scale));
  --fs-title-3:    calc(16px * var(--ui-scale));  --lh-title-3:    calc(22px * var(--ui-scale));
  --fs-body-lg:    calc(14px * var(--ui-scale));  --lh-body-lg:    calc(20px * var(--ui-scale));
  --fs-body:       calc(13px * var(--ui-scale));  --lh-body:       calc(18px * var(--ui-scale));
  --fs-body-sm:    calc(12px * var(--ui-scale));  --lh-body-sm:    calc(16px * var(--ui-scale));
  --fs-label:      calc(11px * var(--ui-scale));  --lh-label:      calc(16px * var(--ui-scale));
  --fs-caption:    max(10px, calc(10px * var(--ui-scale)));
  --lh-caption:    calc(14px * var(--ui-scale));
  --tracking-tight: -0.01em;
  --tracking-wide: 0.06em;
  --tracking-wider: 0.12em;
  --lh-prose: 1.6;

  /* Spacing (§5.3) */
  --space-1: 1px;  --space-2: 2px;   --space-4: 4px;   --space-6: 6px;
  --space-8: 8px;  --space-12: 12px; --space-16: 16px; --space-20: 20px;
  --space-24: 24px; --space-32: 32px; --space-40: 40px; --space-48: 48px;
  --space-64: 64px; --space-80: 80px; --space-96: 96px;

  /* Control sizes (§5.4) */
  --ctl-20: calc(20px * var(--ui-scale));
  --ctl-24: calc(24px * var(--ui-scale));
  --ctl-28: calc(28px * var(--ui-scale));
  --ctl-32: calc(32px * var(--ui-scale));
  --ctl-40: calc(40px * var(--ui-scale));
  --ctl-48: calc(48px * var(--ui-scale));

  /* Shape (§5.5) */
  --r-xs: 4px;  --r-sm: 8px;  --r-md: 14px;  --r-lg: 20px;  --r-full: 999px;
  --stroke-divider: 1px;  --stroke: 1.5px;  --stroke-strong: 1.5px;

  /* State (§6) */
  --state-hover: color-mix(in srgb, var(--text) 8%, transparent);
  --state-focus: color-mix(in srgb, var(--text) 10%, transparent);
  --state-press: color-mix(in srgb, var(--text) 12%, transparent);
  --state-drag: color-mix(in srgb, var(--text) 16%, transparent);
  --focus-ring: var(--text);

  /* Motion (§5.8) */
  --motion-fast: 80ms;  --motion-hover: 150ms;  --motion-slow: 200ms;
  --motion-ease-out: cubic-bezier(0.1, 0.9, 0.2, 1);
  --motion-ease-in: cubic-bezier(0.9, 0.1, 1, 0.2);
  --motion-ease-in-out: cubic-bezier(0.8, 0, 0.2, 1);

  /* Layering (§5.6) */
  --z-raised: 10;  --z-dropdown: 100;  --z-tooltip: 200;
  --z-modal: 300;  --z-toast: 400;     --z-drag: 500;

  /* Icons (§5.7) */
  --icon-12: 12px;  --icon-14: 14px;  --icon-16: 16px;  --icon-20: 20px;  --icon-24: 24px;

  /* Shell (§7.1). Text-bearing regions scale with chrome size (SZ-3). Minimums do not. */
  --titlebar-h: calc(38px * var(--ui-scale));
  --statusbar-h: calc(26px * var(--ui-scale));
  --activity-w: calc(52px * var(--ui-scale));
  --tabs-h: calc(36px * var(--ui-scale));
  --panel-tabs-h: calc(32px * var(--ui-scale));
  --panel-min: 160px;  --editor-min: 320px;
  --page-max: 920px;

  /* Derived in appearance.ts (§11.2), never set by hand:
     --editor-selection: color-mix(in srgb, var(--text) 20% (dark) or 13% (light), var(--editor-bg)) */

  /* Component (Layer 3) */
  --tabs-max-w: 220px;
}
```

Colour, elevation and radius values per palette and form stay in `theme/presets.ts` (§5.1, §5.5, §5.6).

| Layer 3 token | Owner | Value |
|---|---|---|
| `--tabs-max-w` | Tabs (editor) | 220 px |
| `--page-max` | Page layout | 920 px |

---

## Appendix B. Provenance and deliberate deviations

### B.1 What each reference contributes

| Reference | Taken | Not taken, and why |
|---|---|---|
| Microsoft Fluent 2 | Token grammar in two layers; the role-based type ramp and its line heights; motion durations 150 and 200 ms and the three easing curves; the rule that control boundaries use a dedicated accessible stroke; menu and tooltip metrics; the "one primary action", "shortcut slot is for shortcuts only", "tabs never wrap" rules | Its blue brand palette and Segoe UI, which cannot be bundled on Linux |
| Material 3 | State-layer opacities (8, 10, 16 %); the three-tier token model; contrast floors | 48 dp targets and opt-in density, which are touch-first; Material Web, which is in maintenance mode |
| Adobe Spectrum | The layout spacing scale; the control-height ladder (20, 24, 32, 40, 48); container padding by density; side-panel keyboard resizing; "tabular, right-aligned numbers" | Its rule against all-caps labels; motion, which it has not published; Adobe Clean, which cannot be bundled |
| Apple HIG | The macOS text styles that match ours (13 pt body, 11 pt subheadline, 22 pt title); contrast floors; sidebar depth of two levels; one modal at a time; menu and context-menu rules; "never repurpose standard shortcuts"; drag-and-drop alternatives | SF fonts and SF Symbols, which are licensed for Apple platforms only; Liquid Glass; global menu bar conventions |
| WCAG 2.2 | The whole accessibility floor: 1.4.3, 1.4.11, 2.4.7, 2.4.11, 2.4.13, 2.5.7, 2.5.8 | — |
| Microsoft, Windows title bar guidance | Window Controls Overlay preference; inactive-window dimming; reserved caption area | 48 px title bar, which costs editor height |

### B.2 Deliberate deviations

| Deviation | From | Reason |
|---|---|---|
| Uppercase, wide-tracked labels on pills, badges and eyebrows | Fluent ("Don't use all caps"); Spectrum ("all-caps not recommended") | Part of the product's identity. Limited to labels of three words or fewer (TY-6) |
| Pill buttons and inverted selection | Fluent 4 px control corners; Material full-round for buttons only | Part of the product's identity. Confined by SH-1 |
| 24 px minimum target | Material 48 dp; Apple 28 × 28 pt default for macOS | Pointer-driven desktop tool. 24 px is the WCAG 2.2 AA floor |
| A 28 px control step | Spectrum 20 / 24 / 32 / 40 / 48 | IDE chrome needs a size between tree rows and standard controls |
| 10 px caption | Windows 12 px minimum | Used only for eyebrows and hints. The floor is never crossed (TY-2) |
| User-facing appearance presets | Apple HIG, which advises against app-specific appearance settings | The closed catalog in §11.1. The user picks an option the standard already contains. They do not supply visual values |
| Mono palette with inverted accent | All three token systems, which use a brand colour | The founding design decision (§10.1 of the master prompt) |

---

## Appendix C. Legacy to canonical mapping

### C.1 Tokens

| Legacy | Canonical | Note |
|---|---|---|
| `--space-1` (4 px) | `--space-4` | The legacy number was an index, not a pixel value |
| `--space-2` (8 px) | `--space-8` | |
| `--space-3` (12 px) | `--space-12` | |
| `--space-4` (16 px) | `--space-16` | |
| `--space-5` (20 px) | `--space-20` | |
| `--space-6` (24 px) | `--space-24` | |
| `--space-7` (32 px) | `--space-32` | |
| `--space-8` (40 px) | `--space-40` | |
| `--control-h` | `--ctl-40` | Keep as an alias until Phase 2 ends |
| `--control-h-sm` | `--ctl-32` | Same |
| `--hover-fill` | `--state-hover` | Same |
| `--shadow` | `--elevation-1` | Same |
| `--shadow-lg` | `--elevation-2` | Same |

The spacing rename MUST be a single change: the legacy and canonical names of `--space-2` to `--space-8` collide with different values, so both cannot be defined at once.

### C.2 Font sizes

| Today | Role |
|---|---|
| 9.5, 10, 10.5 | `caption` |
| 11, 11.5 | `label` |
| 12, 12.5 | `body-sm` |
| 13, 13.5 | `body` |
| 14 | `body-lg` |
| 15, 16, 17, 18 | `title-3` |
| 20, 22 | `title-2` |
| 24, 26 | `title-1` |
| 34, 36, 38, 44 | `display` |
| 64 | `display-lg` |

### C.3 CSS classes

| Legacy class | Component |
|---|---|
| `.btn`, `.btn-primary`, `.btn-sm`, `.btn-ghost`, `.btn-danger` | Button |
| `.iconbtn`, `.round-btn` | IconButton |
| `.settings-tab`, `.tile` | Tabs, Tile |
| `.input` | TextInput, TextArea, Select |
| `.seg`, `.md-seg` | SegmentedControl |
| `.choice` | SegmentedControl (three or more options) or Button `sm` (two) |
| `.smallcaps` | `caption` with `--tracking-wider` |
| `.card` | Card |
| `.list-row` | ListRow |

---

## Appendix D. Glossary

| Term | Meaning in this document |
|---|---|
| Alias | A Layer 2 token that names a meaning (`--text-dim`) |
| Boundary test | The test that counts raw values and fails when the count rises |
| Catalog | The closed list of appearance options in §11.1. The only visual choices offered to the user |
| Chrome, form preset | The `chrome` setting: `sharp` or `soft`, as one package |
| Ladder | The ordered neutral colours of a palette |
| Palette | The `palette` setting: `ink` or `mist` |
| Primitive | In tokens: a Layer 1 value. In components: a shared control in `ui/` |
| Prose container | Chat, Markdown output, any reading surface |
| Role | A named step in the type scale |
| Scheme | The `colorScheme` setting: `dark`, `light` or `system` |
| State layer | A translucent layer of the text colour laid over an element to show a state |

---

## Appendix E. Sources

Consulted on 2026-11-24 and 2026-11-25.

**Apple Human Interface Guidelines**

- https://developer.apple.com/design/human-interface-guidelines/typography
- https://developer.apple.com/design/human-interface-guidelines/accessibility
- https://developer.apple.com/design/human-interface-guidelines/color
- https://developer.apple.com/design/human-interface-guidelines/dark-mode
- https://developer.apple.com/design/human-interface-guidelines/split-views
- https://developer.apple.com/design/human-interface-guidelines/sidebars
- https://developer.apple.com/design/human-interface-guidelines/the-menu-bar
- https://developer.apple.com/design/human-interface-guidelines/context-menus
- https://developer.apple.com/design/human-interface-guidelines/settings
- https://developer.apple.com/design/human-interface-guidelines/drag-and-drop
- https://developer.apple.com/design/human-interface-guidelines/right-to-left
- https://developer.apple.com/design/human-interface-guidelines/design-principles
- Font licence: https://developer.apple.com/fonts/

**Microsoft Fluent 2 and Windows**

- https://fluent2.microsoft.design/design-principles
- https://fluent2.microsoft.design/typography
- https://fluent2.microsoft.design/shapes
- https://fluent2.microsoft.design/layout
- https://fluent2.microsoft.design/color
- https://fluent2.microsoft.design/color-tokens
- https://fluent2.microsoft.design/elevation
- https://fluent2.microsoft.design/design-tokens
- https://fluent2.microsoft.design/accessibility
- Alias tokens: https://github.com/microsoft/fluentui/blob/master/packages/tokens/src/alias/lightColor.ts
- Component usage pages under https://fluent2.microsoft.design/components/web/react/core/
- Icons: https://github.com/microsoft/fluentui-system-icons
- Title bar: https://learn.microsoft.com/en-us/windows/apps/develop/title-bar

**Adobe Spectrum**

- https://spectrum.adobe.com/
- https://spectrum.adobe.com/getting-started/principles
- https://spectrum.adobe.com/foundations/design-data/design-tokens
- https://spectrum.adobe.com/foundations/layout-and-structure/spacing/layout-spacing
- https://spectrum.adobe.com/foundations/layout-and-structure/spacing/component-spacing
- https://spectrum.adobe.com/foundations/typography/typography-system
- https://spectrum.adobe.com/foundations/typography/applying-the-type-system
- https://spectrum.adobe.com/foundations/styles/object-styles/rounding
- https://spectrum.adobe.com/foundations/app-frame/side-navigation-browsing-context

**Material 3**

- https://m3.material.io/foundations/interaction/states/state-layers
- https://m3.material.io/styles/typography/type-scale-tokens
- https://m3.material.io/styles/shape/corner-radius-scale
- https://m3.material.io/styles/motion/easing-and-duration/tokens-specs
- https://m3.material.io/styles/elevation/overview
- https://m3.material.io/foundations/design-tokens/overview
- https://m3.material.io/foundations/layout/grids-spacing/density
- https://m3.material.io/foundations/desktop/overview

**W3C**

- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- Understanding non-text contrast: https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html
- Understanding target size (minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- ARIA Authoring Practices: https://www.w3.org/WAI/ARIA/apg/patterns/
