import type { AppearanceSettings } from "@rlm/contracts";

export type ChromeId = AppearanceSettings["chrome"];
export type PaletteId = AppearanceSettings["palette"];
export type ThemeMode = "dark" | "light";

/** CSS custom properties for form language (radius, stroke, shadow, hover, selection). */
export type ChromeVars = Record<string, string>;

/** CSS custom properties for a resolved dark/light palette. */
export type PaletteVars = Record<string, string>;

/**
 * Registry of chrome presets. Add a new look by appending an entry — components only read CSS vars.
 * Shadows are theme-aware so dark soft can use blur without changing sharp's ring outline.
 */
/**
 * Shared spacing scale — controls, rows, sections, and page chrome.
 * Soft is intentionally roomier (taller hit targets, more vertical rhythm).
 */
function spaceScale(kind: "sharp" | "soft"): ChromeVars {
  if (kind === "soft") {
    return {
      "--space-1": "4px",
      "--space-2": "8px",
      "--space-3": "12px",
      "--space-4": "16px",
      "--space-5": "20px",
      "--space-6": "24px",
      "--space-7": "32px",
      "--space-8": "40px",
      "--control-h": "44px",
      "--control-h-sm": "34px",
      "--control-px": "20px",
      "--control-px-sm": "16px",
      "--control-gap": "12px",
      "--ctl-20": "22px",
      "--ctl-24": "26px",
      "--ctl-28": "30px",
      "--ctl-32": "34px",
      "--ctl-40": "44px",
      "--row-py": "20px",
      "--row-gap": "10px",
      "--list-py": "12px",
      "--section-gap": "48px",
      "--section-body-gap": "24px",
      "--hint-gap": "8px",
      "--nav-gap": "12px",
      "--page-px": "48px",
      "--page-py": "36px",
      "--card-px": "20px",
      "--card-py": "16px",
      "--body-line": "1.7",
      "--label-line": "1.6",
      "--gap-row": "8px",
    };
  }
  return {
    "--space-1": "4px",
    "--space-2": "8px",
    "--space-3": "12px",
    "--space-4": "16px",
    "--space-5": "20px",
    "--space-6": "24px",
    "--space-7": "32px",
    "--space-8": "40px",
    "--control-h": "40px",
    "--control-h-sm": "32px",
    "--control-px": "18px",
    "--control-px-sm": "14px",
    "--control-gap": "10px",
    "--ctl-20": "20px",
    "--ctl-24": "24px",
    "--ctl-28": "28px",
    "--ctl-32": "32px",
    "--ctl-40": "40px",
    "--row-py": "18px",
    "--row-gap": "8px",
    "--list-py": "10px",
    "--section-gap": "44px",
    "--section-body-gap": "20px",
    "--hint-gap": "6px",
    "--nav-gap": "10px",
    "--page-px": "40px",
    "--page-py": "32px",
    "--card-px": "16px",
    "--card-py": "14px",
    "--body-line": "1.65",
    "--label-line": "1.55",
    "--gap-row": "6px",
  };
}

export const CHROME_PRESETS: Record<ChromeId, (theme: ThemeMode) => ChromeVars> = {
  sharp: (theme) => ({
    ...spaceScale("sharp"),
    "--r-sm": "8px",
    "--r-md": "14px",
    "--r-lg": "20px",
    "--stroke": "1.5px",
    "--stroke-strong": "1.5px",
    "--hover-fill": "var(--surface-2)",
    "--selection-bg": "var(--text)",
    "--selection-fg": "var(--bg)",
    "--motion-fast": "0.08s",
    "--motion-hover": "0.15s",
    "--shadow": theme === "dark" ? "0 0 0 1px var(--border)" : "0 1px 2px rgba(0, 0, 0, 0.04), 0 8px 24px rgba(0, 0, 0, 0.06)",
    "--shadow-lg":
      theme === "dark"
        ? "0 0 0 1px var(--border-strong), 0 24px 60px rgba(0, 0, 0, 0.55)"
        : "0 2px 6px rgba(0, 0, 0, 0.06), 0 30px 70px rgba(0, 0, 0, 0.14)",
  }),
  soft: (theme) => ({
    ...spaceScale("soft"),
    "--r-sm": "12px",
    "--r-md": "18px",
    "--r-lg": "24px",
    "--stroke": "1px",
    "--stroke-strong": "1px",
    "--hover-fill": "color-mix(in srgb, var(--text) 7%, transparent)",
    "--selection-bg": "color-mix(in srgb, var(--accent) 22%, var(--surface-3))",
    "--selection-fg": "var(--text)",
    "--motion-fast": "0.12s",
    "--motion-hover": "0.22s",
    "--shadow":
      theme === "dark"
        ? "0 1px 2px rgba(0, 0, 0, 0.35), 0 8px 28px rgba(0, 0, 0, 0.28)"
        : "0 1px 3px rgba(0, 0, 0, 0.05), 0 10px 32px rgba(0, 0, 0, 0.08)",
    "--shadow-lg":
      theme === "dark"
        ? "0 4px 12px rgba(0, 0, 0, 0.4), 0 28px 64px rgba(0, 0, 0, 0.45)"
        : "0 4px 14px rgba(0, 0, 0, 0.06), 0 28px 64px rgba(0, 0, 0, 0.12)",
  }),
};

/** Registry of color-depth presets × theme. Add a palette here; UI lists keys automatically. */
export const PALETTE_PRESETS: Record<PaletteId, Record<ThemeMode, PaletteVars>> = {
  ink: {
    dark: {
      "--bg": "#0b0b0c",
      "--surface": "#141415",
      "--surface-2": "#1c1c1e",
      "--surface-3": "#252528",
      "--border": "#2a2a2d",
      "--border-strong": "#3a3a3e",
      "--text": "#f4f4f2",
      "--text-dim": "#9a9a9f",
      "--text-faint": "#6a6a70",
      "--accent": "#ffffff",
      "--accent-ink": "#0b0b0c",
      "--ok": "#7fb48a",
      "--warn": "#d0b06a",
      "--err": "#d98080",
      "--diff-add": "rgba(110, 180, 120, 0.18)",
      "--diff-del": "rgba(220, 110, 110, 0.18)",
      "--circle": "rgba(255, 255, 255, 0.07)",
    },
    light: {
      "--bg": "#f2f2f0",
      "--surface": "#ffffff",
      "--surface-2": "#e9e9e7",
      "--surface-3": "#deded9",
      "--border": "#d9d9d6",
      "--border-strong": "#bdbdb8",
      "--text": "#111111",
      "--text-dim": "#6b6b70",
      "--text-faint": "#96969b",
      "--accent": "#111111",
      "--accent-ink": "#ffffff",
      "--ok": "#3f7d4c",
      "--warn": "#8a6a1f",
      "--err": "#a83a3a",
      "--diff-add": "rgba(60, 140, 80, 0.14)",
      "--diff-del": "rgba(180, 60, 60, 0.12)",
      "--circle": "rgba(0, 0, 0, 0.08)",
    },
  },
  mist: {
    dark: {
      "--bg": "#16161a",
      "--surface": "#1e1e24",
      "--surface-2": "#28282f",
      "--surface-3": "#32323b",
      "--border": "#3a3a44",
      "--border-strong": "#4a4a56",
      "--text": "#ececf0",
      "--text-dim": "#a4a4ae",
      "--text-faint": "#787884",
      "--accent": "#f0f0f4",
      "--accent-ink": "#16161a",
      "--ok": "#8abf94",
      "--warn": "#d4b87a",
      "--err": "#de9090",
      "--diff-add": "rgba(110, 180, 120, 0.16)",
      "--diff-del": "rgba(220, 110, 110, 0.16)",
      "--circle": "rgba(255, 255, 255, 0.06)",
    },
    light: {
      "--bg": "#f4f3ef",
      "--surface": "#fffcf7",
      "--surface-2": "#ebe8e1",
      "--surface-3": "#e0dbd2",
      "--border": "#d4cfc5",
      "--border-strong": "#b8b2a6",
      "--text": "#1a1916",
      "--text-dim": "#6e6a62",
      "--text-faint": "#9a958c",
      "--accent": "#1a1916",
      "--accent-ink": "#fffcf7",
      "--ok": "#4a8558",
      "--warn": "#927428",
      "--err": "#b04545",
      "--diff-add": "rgba(60, 140, 80, 0.12)",
      "--diff-del": "rgba(180, 60, 60, 0.1)",
      "--circle": "rgba(0, 0, 0, 0.06)",
    },
  },
};

export function resolveChrome(id: ChromeId, theme: ThemeMode): ChromeVars {
  return (CHROME_PRESETS[id] ?? CHROME_PRESETS.sharp)(theme);
}

export function resolvePalette(id: PaletteId, theme: ThemeMode): PaletteVars {
  const pack = PALETTE_PRESETS[id] ?? PALETTE_PRESETS.ink;
  return pack[theme];
}
