import { promises as fs } from "node:fs";
import type { ChatPlanRef } from "@rlm/core";
import type { SqlitePlanStore } from "../db/plan_store";

/** One-time move of the old `chat-plans.json` mapping into the database. The file is renamed afterwards so it is never read twice.
 * Returns how many chats were imported (chats that no longer exist are skipped). */
export async function importLegacyChatPlans(file: string, store: SqlitePlanStore): Promise<number> {
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch {
    return 0;
  }
  let map: Record<string, ChatPlanRef> = {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object") map = parsed as Record<string, ChatPlanRef>;
  } catch {
    // an unreadable file holds nothing to move
  }
  const n = store.importLegacy(map);
  await fs.rename(file, `${file}.migrated`).catch(() => undefined);
  return n;
}
