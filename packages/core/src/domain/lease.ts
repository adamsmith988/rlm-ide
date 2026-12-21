/** File leases for parallel plan runs: which paths two writers may not touch at the same time.
 * Pure functions; the store applies them inside one database transaction. */

/** Workspace-relative path with forward slashes and no leading `./` or trailing `/`, lower-cased for comparison
 * (Windows and macOS file systems ignore case; treating them as equal is the safe side). */
export function normalizeLeasePath(p: string): string {
  let s = String(p ?? "").trim().replace(/\\/g, "/");
  s = s.replace(/\/{2,}/g, "/");
  while (s.startsWith("./")) s = s.slice(2);
  s = s.replace(/\/+$/, "");
  const parts: string[] = [];
  for (const seg of s.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/").toLowerCase();
}

/** Turns an absolute path inside `root` into a workspace-relative one; other paths are returned unchanged. */
export function relativeToRoot(root: string, p: string): string {
  const r = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const q = String(p ?? "").replace(/\\/g, "/");
  if (r && q.toLowerCase().startsWith(`${r.toLowerCase()}/`)) return q.slice(r.length + 1);
  if (r && q.toLowerCase() === r.toLowerCase()) return "";
  return q;
}

const JS_EXT = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts"]);

/** Files that belong together (a source file, its tests, its stories, its declaration file) share one key. */
export function relatedKey(normalized: string): string | null {
  const slash = normalized.lastIndexOf("/");
  const dir = slash >= 0 ? normalized.slice(0, slash) : "";
  const name = slash >= 0 ? normalized.slice(slash + 1) : normalized;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  let base = name.slice(0, dot);
  const ext = name.slice(dot + 1);
  const family = JS_EXT.has(ext) ? "js" : ext;
  base = base.replace(/\.(test|spec|stories|story|e2e|d)$/, "");
  if (family === "py") base = base.replace(/^test_/, "").replace(/_test$/, "");
  if (family === "go" || family === "rs") base = base.replace(/_test$/, "");
  const cleanDir = dir.replace(/(^|\/)(__tests__|tests?|spec)$/, "");
  return `${cleanDir}/${base}|${family}`;
}

/** Two lease entries overlap when they are the same path, one is a folder holding the other, or they are paired files. */
export function leasesOverlap(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b || b.startsWith(`${a}/`) || a.startsWith(`${b}/`)) return true;
  const ka = relatedKey(a);
  return ka !== null && ka === relatedKey(b);
}

/** True when `path` falls under one of the `entries` (the entry itself, inside an entry folder, or paired with an entry file). */
export function leaseCovers(entries: readonly string[], path: string): boolean {
  const n = normalizeLeasePath(path);
  if (!n) return false;
  const kn = relatedKey(n);
  return entries.some((raw) => {
    const e = normalizeLeasePath(raw);
    return !!e && (n === e || n.startsWith(`${e}/`) || (kn !== null && kn === relatedKey(e)));
  });
}

export interface HeldLease {
  /** Who holds it, for the message: `todo 'api' of another chat`. */
  label: string;
  /** `chatId/agentId`; entries of the same owner never conflict with each other. */
  owner: string;
  files: readonly string[];
}

export interface LeaseConflict {
  requested: string;
  held: string;
  label: string;
}

export function findLeaseConflict(requested: readonly string[], held: readonly HeldLease[], self: string): LeaseConflict | null {
  for (const r of requested) {
    const nr = normalizeLeasePath(r);
    for (const h of held) {
      if (h.owner === self) continue;
      for (const f of h.files) {
        if (leasesOverlap(nr, normalizeLeasePath(f))) return { requested: r, held: f, label: h.label };
      }
    }
  }
  return null;
}
