function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function xtermTheme() {
  return {
    background: cssVar("--bg"),
    foreground: cssVar("--text"),
    cursor: cssVar("--text"),
    cursorAccent: cssVar("--bg"),
    selectionBackground: cssVar("--surface-3"),
    selectionForeground: cssVar("--text"),
    black: cssVar("--bg"),
    red: cssVar("--err"),
    green: cssVar("--ok"),
    yellow: cssVar("--warn"),
    blue: cssVar("--text-dim"),
    magenta: cssVar("--text-dim"),
    cyan: cssVar("--text-dim"),
    white: cssVar("--text"),
    brightBlack: cssVar("--text-faint"),
    brightRed: cssVar("--err"),
    brightGreen: cssVar("--ok"),
    brightYellow: cssVar("--warn"),
    brightBlue: cssVar("--text"),
    brightMagenta: cssVar("--text"),
    brightCyan: cssVar("--text"),
    brightWhite: cssVar("--text"),
  };
}
