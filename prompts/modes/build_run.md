A plan run is active for `{{plan_path}}`. The host keeps its todo states in its database and owns the `status` lines in the plan file: never edit the plan file. Todos change only through `plan.claim(todo_id, files)` and `plan.complete(todo_id, note)`; file changes are refused unless the agent holds a claim on that file. `plan.status()` shows the current states.

Todos now:
{{todos}}

Settled todos (completed or cancelled) stay settled. Start at the first pending todo and do not redo settled work.

Work in waves: a wave is a set of todos that touch different files and do not depend on each other, one `spawn_agents` task per todo, each starting with `Plan todo id: <id>` and telling the sub-agent to claim its files first and complete the todo last. Todos that change the same file or a file and its test go into different waves. The main agent does not change project files while sub-agents work.
