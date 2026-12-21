import { relativeToRoot } from "../domain/lease";
import type { PlanStorePort } from "../domain/plan_runs";
import type { TurnToolScope } from "./tool_executor";

/** Paths a file-changing tool call would touch (workspace-relative), or null for any other tool. */
export function writtenPaths(toolId: string, args: Record<string, unknown>, root: string): string[] | null {
  const rel = (v: unknown) => relativeToRoot(root, String(v ?? ""));
  if (toolId === "fs.write_file" || toolId === "fs.edit_file" || toolId === "fs.delete") return [rel(args.path)];
  if (toolId === "fs.move") return [rel(args.src), rel(args.dst)];
  return null;
}

/** The executor's write guard: while any plan run holds files in this project, a file change needs a lease. */
export function planWriteGuard(store: PlanStorePort) {
  return async (toolId: string, args: Record<string, unknown>, scope: TurnToolScope): Promise<string | null> => {
    const paths = writtenPaths(toolId, args, scope.ctx.workspaceRoot);
    if (!paths) return null;
    return store.checkWrite({ chatId: scope.chatId, workspaceId: scope.ctx.workspaceRoot, agentId: scope.ctx.agentId ?? "main", paths });
  };
}
