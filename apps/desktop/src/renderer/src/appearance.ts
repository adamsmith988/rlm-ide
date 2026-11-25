import { isCssColor, resolvedTheme, type AppearanceSettings, type Settings } from "@rlm/contracts";
import { resolveChrome, resolvePalette } from "./theme/presets";

const UI_FONTS: Record<AppearanceSettings["uiFont"], string> = {
  inter: '"Inter", system-ui, sans-serif',
  playfair: '"Playfair Display", "Instrument Serif", Georgia, serif',
  vazirmatn: '"Vazirmatn", "Inter", system-ui, sans-serif',
};

const CODE_FONTS: Record<AppearanceSettings["codeFont"], string> = {
  jetbrains: '"JetBrains Mono", ui-monospace, monospace',
  vazirmatn: '"Vazirmatn", "JetBrains Mono", ui-monospace, monospace',
};

const COLOR_KEYS = ["bg", "surface", "text", "accent", "diffAdd", "diffDel"] as const;
const CSS_FOR: Record<(typeof COLOR_KEYS)[number], string> = {
  bg: "--bg",
  surface: "--surface",
  text: "--text",
  accent: "--accent",
  diffAdd: "--diff-add",
  diffDel: "--diff-del",
};

export function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

function setVars(root: HTMLElement, vars: Record<string, string>) {
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}

/** Pushes font, chrome, palette and color overrides onto <html>. */
export function applyAppearance(s: Settings, systemDark = systemPrefersDark()): "dark" | "light" {
  const a = s.appearance;
  const theme = resolvedTheme(s, systemDark);
  const root = document.documentElement;
  const ui = UI_FONTS[a.uiFont];
  root.dataset.theme = theme;
  root.dataset.uiFont = a.uiFont;
  root.dataset.chrome = a.chrome;
  root.dataset.palette = a.palette;

  // Palette first, then chrome (may reference palette vars), then user color overrides.
  setVars(root, resolvePalette(a.palette, theme));
  setVars(root, resolveChrome(a.chrome, theme));

  root.style.setProperty("--font-ui", ui);
  root.style.setProperty("--font-head", ui);
  root.style.setProperty("--font-code", CODE_FONTS[a.codeFont]);
  root.style.setProperty("--ui-font-size", `${a.uiFontSize}px`);
  root.style.setProperty("--chat-font-size", `${a.chatFontSize}px`);
  root.style.setProperty("--terminal-font-size", `${a.terminalFontSize}px`);
  root.style.setProperty("--editor-line-height", String(a.editorLineHeight));
  root.style.setProperty("--terminal-line-height", String(a.terminalLineHeight));

  for (const key of COLOR_KEYS) {
    const v = a.colors[key];
    if (v && isCssColor(v)) root.style.setProperty(CSS_FOR[key], v);
  }
  if (a.colors.accent && isCssColor(a.colors.accent)) {
    root.style.setProperty("--accent-ink", theme === "dark" ? "#0b0b0c" : "#ffffff");
  }
  return theme;
}

export function uiFontCss(a: AppearanceSettings): string {
  return UI_FONTS[a.uiFont];
}

export function codeFontCss(a: AppearanceSettings): string {
  return CODE_FONTS[a.codeFont];
}

/** Listen for OS theme changes when appearance.colorScheme is "system". Returns an unsubscribe. */
export function watchSystemTheme(onChange: () => void): () => void {
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (!mq) return () => undefined;
  const handler = () => onChange();
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener("change", handler);
}
