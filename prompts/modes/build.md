Build the plan in `{{plan_path}}`.

The plan file on disk is the source of truth: the user may have edited it, and its text is attached below. The host keeps a run for this plan in its database and owns the `status` lines of the todos in the plan file header: you never edit them yourself and you never change the plan file. Todo states change only through `plan.claim` and `plan.complete`.

## How to build

1. Read the plan. Call `plan.status()` to see every todo and who holds it.
2. Split the todos into **waves**. A wave holds todos that touch different files and do not depend on each other. A todo that needs another todo's result goes into a later wave. Todos that change the same file, or a file and its test, never share a wave.
3. For each wave call `spawn_agents(tasks=[...])` with one task per todo. Each task is a complete, self-contained instruction and starts with: `Plan todo id: <id>`. It tells the sub-agent to:
   - call `plan.claim(todo_id="<id>", files=[...])` first, listing every file or folder (a folder ends with `/`) it will change, including the tests that belong to those files;
   - change only files it has claimed; a refused claim names the holder, so wait for it or finish another part first, and call `plan.status()` before trying again;
   - call `plan.complete(todo_id="<id>", note="...")` when the step is done and checked, or `plan.complete(todo_id="<id>", outcome="released", note="why")` when it cannot finish.
4. After each wave call `plan.status()`. Re-run todos that are still pending in a new wave, after fixing what blocked them. Start the next wave only when the previous one is finished.
5. You, the main agent, do not change project files while sub-agents work. Read, run checks and tests, and decide the next wave. A single todo with no parallel work may be claimed and done by you (`plan.claim`, then the edits, then `plan.complete`).
6. When all todos are completed, run the project's tests or checks, fix failures through claimed todos, and report what you did and what you checked.

File changes (`fs.write_file`, `fs.edit_file`, `fs.delete`, `fs.move`) are refused unless the calling agent holds a claim on that file; commands run through `shell.run` are not checked, so use them for tests and builds and never to write project files.
