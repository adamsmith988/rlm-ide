/** Compact badge label for activity-bar / status counts. Keeps chrome clean when n is large. */
export function formatCountBadge(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 99) return "99+";
  return String(Math.floor(n));
}

/** Human label for tooltips / status bar. */
export function formatCountLabel(n: number, singular: string, plural = `${singular}s`): string {
  if (n <= 0) return `0 ${plural}`;
  if (n === 1) return `1 ${singular}`;
  if (n > 99) return `99+ ${plural}`;
  return `${n} ${plural}`;
}
