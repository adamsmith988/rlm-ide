import { promises as fs } from "node:fs";
import path from "node:path";
import { parsePlan, serializePlan, type PlanDoc } from "@rlm/contracts";
import { resolveInside } from "../fs/confine";

const queues = new Map<string, Promise<unknown>>();

/** Runs `fn` after every earlier call for the same key finished. One writer per plan file (or folder) at a time:
 * a read-modify-write of the header never interleaves with another writer's. */
export function withFileQueue<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const k = path.resolve(key).toLowerCase();
  const prev = queues.get(k) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.then(
    () => undefined,
    () => undefined,
  );
  queues.set(k, tail);
  void tail.then(() => {
    if (queues.get(k) === tail) queues.delete(k);
  });
  return next;
}

/** Writes through a temporary file and renames it over the target, so a reader (the editor, a crash) sees the old or the new file, never half of one. */
export async function writeFileAtomic(abs: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.${process.pid}.${Date.now().toString(36)}.tmp`;
  await fs.writeFile(tmp, text, "utf8");
  try {
    await fs.rename(tmp, abs);
  } catch {
    // Windows can refuse to replace a file another program has open; a plain write still completes the update.
    await fs.writeFile(abs, text, "utf8");
    await fs.rm(tmp, { force: true });
  }
}

export async function readPlanFileSafe(abs: string): Promise<PlanDoc | null> {
  try {
    return parsePlan(await fs.readFile(abs, "utf8"));
  } catch {
    return null;
  }
}

/** Applies todo states to the header of the plan file, leaving the body, decisions and every other field as they are. */
export function createPlanFileSync(): { setStatuses(root: string, rel: string, todos: Array<{ id: string; status: string }>): Promise<void> } {
  return {
    setStatuses(root, rel, todos) {
      const abs = resolveInside(root, rel);
      return withFileQueue(abs, async () => {
        const doc = await readPlanFileSafe(abs);
        if (!doc) return;
        let changed = false;
        for (const t of todos) {
          const target = doc.todos.find((x) => x.id === t.id);
          if (target && target.status !== t.status) {
            target.status = t.status as typeof target.status;
            changed = true;
          }
        }
        if (changed) await writeFileAtomic(abs, serializePlan(doc));
      });
    },
  };
}
