# Database catalog — QC 2026-11-28

Read-only map of what RLM IDE persists. Use it to retest after mutations. Schema source of truth:

- App DB: `packages/adapters/src/db/sqlite.ts`, `migrations/001_init.sql`, `migrations/002_chat_workspace.sql`, `repos.ts`
- Team hub DB: `packages/team/src/adapters/sqlite_store.ts`, opened by `packages/team/src/hub.ts`
- Profile files: `apps/desktop/src/main/index.ts`, `paths.ts`, `settings_store.ts`, `local_history.ts`, `team_manager.ts`, `instance.ts`

Engine is `node:sqlite` `DatabaseSync`. There is no ORM.

## QC paths

| Env | QC value |
| --- | --- |
| `RLM_USER_DATA` | `d:\RLM\rlm-ide-src\.qc-tmp\user-data` |
| `RLM_DB_PATH` | `d:\RLM\rlm-ide-src\.qc-tmp\user-data\rlm-ide.db` |
| `RLM_OPEN_WORKSPACE` | `d:\RLM\rlm-ide-src\.qc-tmp\fixture-workspace` |

`RLM_USER_DATA` is applied with `app.setPath("userData", path.resolve(...))` before any store opens. `RLM_DB_PATH` overrides the default `userData/rlm-ide.db` (`paths.db`). QC sets both, so the app database and its WAL sidecars live inside the isolated profile.

`RLM_OPEN_WORKSPACE` is consumed once (`app:takeAutoOpen` → `workspace:open`). That open writes `settings.json` (`recentWorkspaces`) and `locks/<hash>.json`, and sets every new chat’s `workspace_id` to the canonical folder.

Canonical folder (`canonicalFolder`): `realpath`, Windows drive letter uppercased. Stored `workspace_id` and memory `workspace_id` use that string. Compare against the value in `chats.workspace_id`, which may differ in drive-letter case from the env string.

`RLM_SETTINGS_JSON`, when set, is merged into the in-memory settings on load. The next `settings:update` writes that merged object to `settings.json`. QC locks do not set this variable.

`RLM_API_KEY` + `RLM_API_PROVIDER` are injected only into the in-memory key map passed to the orchestrator. They are not written to `secrets.json`.

## Two databases

| Database | File | Who opens it |
| --- | --- | --- |
| App | `RLM_DB_PATH` → `userData\rlm-ide.db` | Orchestrator `openDb` at process start |
| Team hub | `userData\team\hub\hub.db` | `startHub` when this machine is hosting |

The Models Hub directory `userData\hub\` is a different tree (downloads, deployments, `state.json`). It is not `hub.db`.

Both SQLite connections execute, in one statement:

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
```

`PRAGMA user_version` is unused. The app schema generation is `MAX(schema_version.version)`.

### WAL

WAL mode creates sidecars beside the database file:

- `rlm-ide.db-wal`, `rlm-ide.db-shm`
- `team\hub\hub.db-wal`, `team\hub\hub.db-shm`

They appear while a connection is open. After a clean quit, SQLite may checkpoint them; an empty or leftover sidecar is normal. A copy of the `.db` taken while the process is running omits commits that still sit in the `-wal` file. Open the `.db` with SQLite (it reads the sidecar) or quit the app first.

`busy_timeout = 5000` is 5 seconds. A second connection waits on a write lock, then fails with `SQLITE_BUSY`. Migrations take the write lock with `BEGIN IMMEDIATE`, re-read `schema_version`, and skip a version another process already committed.

### Foreign keys

`foreign_keys` is off unless the connection sets it. The app and the team store set it on every open. `ON DELETE CASCADE` runs only on a connection that has the pragma on. `PRAGMA foreign_key_check` reports violations either way. QC scripts that delete rows must run `PRAGMA foreign_keys = ON` first if they expect cascades.

## App database `rlm-ide.db`

`openDb` creates the parent directory, opens the file with `allowExtension: true`, applies the three pragmas, optionally loads `sqlite-vec` (`paths.vecExtension()`), then migrates.

`sqlite-vec` load failure is swallowed. `vecLoaded` stays false and search uses JavaScript cosine on the same float32 blobs. The flag is not stored. Vector tables are ordinary tables, not `vec0` virtual tables.

### Migrations

`schema_version` is created by `openDb`, not by a migration file:

```sql
CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);
```

No primary key. Current version is `MAX(version)`. Each applied migration inserts one row inside `BEGIN IMMEDIATE` … `COMMIT`. A failure `ROLLBACK`s and the next start retries that version.

| version | file | effect |
| --- | --- | --- |
| 1 | `001_init.sql` | `chats`, `turns`, `pinned_facts`, `memory`, `edits`, and the indexes below |
| 2 | `002_chat_workspace.sql` | `ALTER TABLE chats ADD COLUMN workspace_id TEXT`; backfill; index |

Backfill for v2, per chat: the newest `memory` row with `session_id = chats.id` and `workspace_id IS NOT NULL` (`ORDER BY created_at DESC LIMIT 1`). Chats with no such row stay `NULL`.

A fresh QC profile opened by the app has rows `(1)` and `(2)`, so `MAX(version) = 2`, and `chats.workspace_id` exists. v2 is not idempotent (`ALTER TABLE`); the version gate is what prevents a second `ADD COLUMN`.

### Tables

#### `schema_version`

| column | type | notes |
| --- | --- | --- |
| version | INTEGER NOT NULL | 1 then 2 |

#### `chats`

| column | type | notes |
| --- | --- | --- |
| id | TEXT PK | `chat_<base36 time><counter><rand>` |
| title | TEXT NOT NULL | UI default `"New chat"`; first send replaces it |
| created_at | INTEGER NOT NULL | epoch ms |
| updated_at | INTEGER NOT NULL | bumped on create and on every `appendTurn` |
| workspace_id | TEXT | added in v2; canonical project folder, or NULL |

Index: `idx_chats_workspace (workspace_id, updated_at)`.

`listChats` in the IDE is always the open folder (`workspace.root()`), including SQL `workspace_id IS NULL` when no folder is open.

#### `turns`

| column | type | notes |
| --- | --- | --- |
| id | TEXT PK | `turn_…` |
| chat_id | TEXT NOT NULL | `REFERENCES chats(id) ON DELETE CASCADE` |
| idx | INTEGER NOT NULL | `COALESCE(MAX(idx), -1) + 1` per chat; first turn is 0 |
| user_text | TEXT NOT NULL | composer text after mention expansion |
| assistant_text | TEXT NOT NULL DEFAULT `''` | partial text on cancel/error; final text on done |
| status | TEXT NOT NULL | `running` \| `done` \| `error` \| `cancelled` |
| created_at | INTEGER NOT NULL | epoch ms |
| meta | TEXT NOT NULL DEFAULT `'{}'` | JSON `TurnMeta` |
| events | TEXT NOT NULL DEFAULT `'[]'` | JSON array, see truncation |

`UNIQUE (chat_id, idx)`. Index: `turns_chat (chat_id, idx)`.

`appendTurn` does not write `events`; the default `'[]'` stands until the turn finishes.

`meta` JSON fields actually written:

| field | when |
| --- | --- |
| `origin` | `"wakeup"` on scheduled wake-up turns |
| `model` | agent model id, set during the turn |
| `selfCompact` | `{ summary, compactedBy: "session", throughIdx }` when session compaction runs |
| `workLog` | compact cell/tool log, set when the turn reaches `done` |
| `feedback` | `"up"` \| `"down"` \| `null` from `chat:feedback` |

`selfCompact.throughIdx` means every turn with `idx <= throughIdx` is folded into `summary`. The folded turn rows stay in `turns`. `chat:checkpoint` only reads the latest `meta.selfCompact`. It writes nothing.

#### `pinned_facts`

| column | type | notes |
| --- | --- | --- |
| id | TEXT PK | `pin_…` |
| chat_id | TEXT NOT NULL | `REFERENCES chats(id) ON DELETE CASCADE` |
| kind | TEXT NOT NULL | `goal` \| `constraint` \| `decision` |
| text | TEXT NOT NULL | |
| created_at | INTEGER NOT NULL | epoch ms; not updated on conflict |

Index: `pinned_chat (chat_id)`.

Upsert is `ON CONFLICT(id) DO UPDATE SET kind, text`. The first turn of a chat with no goal inserts `kind = 'goal'` and `text` clipped to 400 characters of the raw composer text.

#### `memory`

| column | type | notes |
| --- | --- | --- |
| id | TEXT PK | `mem_…` short-term chunks; `fact_…` long-term facts |
| user_id | TEXT NOT NULL | `settings.userId`, default `"local-user"` |
| session_id | TEXT | chat id for short-term; NULL for long-term facts |
| memory_type | TEXT NOT NULL | `short_term` \| `long_term` |
| kind | TEXT NOT NULL | `chunk` \| `fact` |
| category | TEXT NOT NULL | `"turn"` for chunks; UI/category string for facts |
| workspace_id | TEXT | canonical folder, or NULL for user-global facts |
| text | TEXT NOT NULL | |
| created_at | INTEGER NOT NULL | epoch ms |
| updated_at | INTEGER NOT NULL | epoch ms |
| history | TEXT NOT NULL DEFAULT `'[]'` | JSON string array, newest previous text first |

Indexes: `memory_user`, `memory_session`, `memory_type`, `memory_kind`, `memory_category`, `memory_workspace` (each on that single column).

No foreign key to `chats`. Deleting a chat does not cascade memory. The orchestrator deletes that chat’s short-term rows itself before the chat delete.

Upsert conflict updates `text`, `category`, `updated_at`, `history` only. `user_id`, `session_id`, `memory_type`, `kind`, and `workspace_id` stay as first inserted. The whole batch is one deferred `BEGIN`/`COMMIT`.

`history` on edit is `[previous text, …existing].slice(0, settings.memory.historyKeep)` (default 5).

Scope rules used by the memory screen (`factScope` = long-term filter):

- User fact: `memory_type = 'long_term'`, `workspace_id IS NULL`, `session_id IS NULL`. Visible in every project.
- Project fact: `memory_type = 'long_term'`, `workspace_id` = open canonical folder.
- Short-term chunk: `memory_type = 'short_term'`, `session_id` = chat id, `workspace_id` = folder that was open when the turn was saved. Recalled only inside that chat.

#### `orchestrator_memory__<sanitized modelKey>` (dynamic)

Created on first embed, not by migrations:

```sql
CREATE TABLE IF NOT EXISTS "<name>" (
  id TEXT PRIMARY KEY REFERENCES memory(id) ON DELETE CASCADE,
  embedding BLOB NOT NULL
);
```

Prefix constant: `orchestrator_memory`. `modelKey` is `<model>__<dim>` with every character outside `[A-Za-z0-9_]` replaced by `_`.

| embedder | `modelKey` | table name |
| --- | --- | --- |
| Built-in BGE-M3 | `bge-m3__1024` (`BUILTIN.embedDim` is 1024) | `orchestrator_memory__bge_m3__1024` |
| OpenAI-compatible embeddings | `<provider model>__<dim>` | `orchestrator_memory__` + sanitized key |

Blob layout: little-endian `Float32Array`, byte length `dim * 4`. A point with a null vector, or an empty `modelKey`, writes the `memory` row and skips the side table. `memory:list` still returns that row. Semantic search joins the side table, so a fact with no blob is absent from recall.

Deleting a `memory` row cascades its embedding rows when `foreign_keys = ON`.

#### `edits`

| column | type | notes |
| --- | --- | --- |
| edit_id | TEXT PK | `edit_…` |
| turn_id | TEXT NOT NULL | no foreign key |
| path | TEXT NOT NULL | project-relative, forward-slash style from the tool |
| before_text | TEXT NOT NULL | full previous content; `''` for a new file |
| after_text | TEXT NOT NULL | full new content |
| created_at | INTEGER NOT NULL | epoch ms |
| state | TEXT NOT NULL | `applied` or `reverted` |

`record()` always inserts `state = 'applied'`. There is no pending state in the database. `edits:list` returns `state = 'applied'` only, joined through `turns` → `chats` for the open `workspace_id`, `ORDER BY created_at DESC LIMIT 200`.

Because `turn_id` has no foreign key, deleting a chat leaves the `edits` rows in place. The list hides them (the join fails). `PRAGMA foreign_key_check` does not flag them.

The full file bodies live here. The copy inside `turns.events` is truncated (see below).

## Team hub database `userData\team\hub\hub.db`

Created by `SqliteTeamStore` on host start. Schema is one `CREATE TABLE IF NOT EXISTS` script, re-run every open. There is no `schema_version`. Same three pragmas. `sqlite-vec` is not loaded. `groups_` is the table name (trailing underscore).

Raw tokens are never stored. `users.token_hash` is the hash. The bearer token is returned once to the client and, on this IDE, stored encrypted in `secrets.json`.

| table | primary key | foreign keys | uniqueness / indexes |
| --- | --- | --- | --- |
| `meta` | `key` | — | values: `hubId` (stable), `hubName` (rewritten every start), `ownerId` |
| `users` | `id` | — | `email` UNIQUE (lowercased); index `users_token (token_hash)` |
| `ssh_keys` | `id` | `user_id → users(id) ON DELETE CASCADE` | `fingerprint` UNIQUE |
| `groups_` | `id` | — | `slug` UNIQUE |
| `members` | `(group_id, user_id)` | both → `groups_`, `users` ON DELETE CASCADE | role text; `joined_at` kept on role change (`ON CONFLICT` updates `role` only) |
| `invites` | `code` | `group_id → groups_ ON DELETE CASCADE` | `uses_left` decremented by join; `created_by` has no FK |
| `projects` | `id` | `group_id → groups_ ON DELETE CASCADE` | `UNIQUE (group_id, slug)`; `next_number` starts at 1 |
| `issues` | `id` | `project_id → projects ON DELETE CASCADE` | `UNIQUE (project_id, number)`; `labels` is a JSON string array |
| `pulls` | `id` | `project_id → projects ON DELETE CASCADE` | `UNIQUE (project_id, number)` |
| `comments` | `id` | none | index `comments_target (target_kind, target_id)`; `target_kind` is `issue` or `pull`; `review` nullable |
| `pushes` | `id` | `project_id → projects ON DELETE CASCADE` | `commits` is a JSON string array; `transport` text |
| `push_commits` | none (composite rows) | `push_id → pushes ON DELETE CASCADE` | index `push_commits_sha (project_id, sha)` |
| `notifications` | `id` | none | index `notifications_user (user_id, created_at)`; `read` is 0/1 |
| `activity` | `id` | none | index `activity_group (group_id, created_at)`; `project_id` nullable |

`projects.next_number` is one counter shared by issues, bugs (`issues.kind = 'bug'`), and pull requests. `UPDATE … RETURNING next_number - 1` allocates the number. A number is unique inside `issues` and unique inside `pulls`, separately.

Hosting also creates, beside the database:

| path | contents |
| --- | --- |
| `userData\team\hub\repos\<group>\<project>.git` | bare repo; `hooks\pre-receive` refuses the protected default branch |
| `userData\team\hub\ssh_host_ed25519` | hub SSH host key (default port 7422) |

Those appear when a project is created or SSH starts, not at the moment `hub.db` is created.

## On-disk profile (`RLM_USER_DATA`)

The primary process keeps Chromium’s session directory on `userData` itself (`Cache`, `GPUCache`, `Local Storage`, `Session Storage`, `Network`, `Code Cache`, and similar). Those files are the Electron profile. A second IDE window on the same profile sets `sessionData` to `userData\instances\<pid>\` and does not take the single-instance lock.

App-owned paths:

| path | writer | format |
| --- | --- | --- |
| `settings.json` | `SettingsStore.update` | pretty JSON, 2-space. Atomic via `settings.json.<pid>.tmp` then rename (up to 40 retries on Windows `EPERM`/`EBUSY`/`EACCES`) |
| `secrets.json` | `SecretStore.set` | one JSON object, name → base64 ciphertext. Mode `0o600`. Same atomic rename. Empty value deletes the key |
| `rlm-ide.db` (+ `-wal`, `-shm`) | orchestrator | app SQLite |
| `rlm_snapshots\<chatId>.json` | `FileSnapshotStore` | RLM transcript. Atomic `*.json.tmp` (no pid in the temp name) |
| `task-boards\<chatId>.json` | `FileTaskBoardStore` | task board. Atomic `*.json.<pid>.tmp` |
| `local-history\<wsHash>\<rel path>\<stamp>.json` | `LocalHistory` | `{ ts, content }` |
| `locks\<folderHash>.json` | `FolderLocks` | `{ pid, root }` |
| `attachments\<uuid>.png` | `PreviewService.saveImage` | browser/MCP screenshots |
| `team\state.json` | `TeamManager.save` | `{ profile, host, connections }`. Atomic `state.json.tmp` |
| `team\id_ed25519`, `team\id_ed25519.pub` | first `identity()` call | IDE SSH key. Private key mode `0o600` |
| `team\known_hosts` | git-over-hub | OpenSSH known hosts |
| `team\hub\` | team host | `hub.db`, `repos\`, `ssh_host_ed25519` |
| `hub\` | Models Hub | `state.json`, `models\`, `deployments\`, `tools\`, `llama.cpp`, venvs. Not the team database |
| `omniroute\` | OmniRoute | `state.json`, `data\`, `runtime\`, `browsers\`, `omniroute.log` |
| `models\` | model download/import | inference weights (`config.json` per model dir) |
| `plugins\mcp\` | MCP plugin install | npm tree |
| `plugins\mcp-data\` | MCP plugin | plugin data dir |
| `instances\<pid>\` | secondary windows | Chromium session for every process that lost the single-instance lock |

`settings.json` holds `hasKey` booleans. Ciphertext and API keys stay in `secrets.json`. Workspace `fixture-workspace\.rlm\settings.json`, when present, is a read overlay (`mergeWorkspaceSettings`) returned to the renderer. `settings:update` writes the user file only, then re-applies the overlay to the return value.

Secret names this IDE writes:

| key | when |
| --- | --- |
| `provider:<providerId>` | Settings → API key; also OmniRoute (`provider:omniroute`) and hub deployments (`provider:hub-<id>`) |
| `hf:token` | Models Hub Hugging Face token |
| `omniroute:dashboard` | OmniRoute dashboard password |
| `team:local` | owner token of the hub this machine hosts; replaced on every host start |
| `team:<connectionId>` | joined hub bearer token |
| `teamjump:<connectionId>` | jump-host password, only when a jump join supplied one |

`SecretStore.pruneProviders` deletes `provider:*` keys whose id is no longer in `settings.providers`. It runs on every settings change. `team:*` keys are left alone.

File-name sanitizer for snapshots and task boards: every character outside `[A-Za-z0-9_-]` becomes `_`. `newId` chat ids already match that set, so the file name is `<chatId>.json`.

### Local history

Root: `userData\local-history\<sha1>\…`

- Workspace hash: SHA-1 of `path.resolve(workspaceRoot)`, hex, first 20 characters. The root passed in is the canonical folder. This hash is case-sensitive. It is a different hash from the lock file.
- Lock hash: SHA-1 of the canonical path lowercased (Windows and macOS), hex, first 20 characters. File is `locks\<hash>.json`.
- Relative path segments are appended under the hash. `.` and `..` segments are dropped.
- Stamp file name: `new Date(ts).toISOString()` with `:` replaced by `-`, plus `.json`. Body `{ ts, content }`.
- Content larger than 256 KiB (`256 * 1024` bytes) is not written (`snapshot` returns null).
- After each write, entries beyond the newest 50 are unlinked.

Two producers store different generations:

- Editor Save (`history:snapshot` after `fs:writeFile`) stores the new content.
- Agent `fs.write_file` / `fs.edit_file` call `beforeFileWrite` with the previous content, then overwrite the workspace file. A brand-new agent file has no prior content, so no history entry is created for that first write.

### RLM transcript snapshot

`userData\rlm_snapshots\<chatId>.json`:

```json
{ "chatId": "", "throughTurnIdx": 0, "entries": [], "savedAt": 0 }
```

`entries[].kind` is `checkpoint` | `user` | `assistant` | `repl` | `note`.

Written in `RlmEngine.runTurn`’s `finally`, including cancel and error paths that entered the engine. `throughTurnIdx` is `session.lastTurnIdx`. On success and on user-stop it equals the turn’s `idx`. On an engine error it can still be the previous turn’s idx while `entries` already contain the new user line. The next turn then reseeds from `turns` because `throughTurnIdx` does not match the last stored idx.

Deleted when the chat is deleted (`engine.dropChat`).

### Task board

`userData\task-boards\<chatId>.json` matches `TaskBoard`: `chatId`, `goal`, `request` (clipped to 6000 chars), `steps[]` (`todo|doing|done|blocked|skipped`), `log[]` (last 40, each text clipped to 600), `loggedTotal`, `wakeup` (`at`, `reason`, `workspace`, `scheduledAt`) or null, `autoWakeups`, `updatedAt`.

A normal send does not create this file. It appears when a task tool mutates the board, or when a turn hits the step limit and schedules a wake-up. `noteUserTurn` rewrites the file only when `autoWakeups` was non-zero (resets it to 0).

## UI action → writes

Workspace files land in `d:\RLM\rlm-ide-src\.qc-tmp\fixture-workspace`. Profile files land under `d:\RLM\rlm-ide-src\.qc-tmp\user-data`.

### Chat: New

IPC `chat:create` with title `"New chat"`.

| target | change |
| --- | --- |
| `chats` | one INSERT. `workspace_id` = canonical open folder (NULL if no folder). `created_at = updated_at = now` |

No turn, pin, snapshot, task board, or memory row.

### Chat: Send

IPC `chat:send`. Refuses when a turn is already active in that chat, or when `chats.workspace_id` is set and differs from the open folder.

Order:

1. If `workspace_id` is NULL and a folder is open: `UPDATE chats SET workspace_id`.
2. `INSERT turns` with `status = 'running'`, `assistant_text = ''`, `events` default `'[]'`, `meta` `{}` or `{ origin: "wakeup" }`. `UPDATE chats.updated_at`.
3. First turn of the chat (zero prior rows): `UPDATE chats.title` to the first line, clipped to 60 characters.
4. First turn with no goal pin: `INSERT pinned_facts` kind `goal`, text clipped to 400 characters.
5. Session compaction, when it runs: `UPDATE turns.meta` with `selfCompact` on this new turn. Older `turns` rows stay.
6. Agent `fs.write_file` / `fs.edit_file`, after the tool succeeds and the preview before/after differ: workspace file overwritten; `local-history` gets the previous content when the file already existed; `INSERT edits` with `state = 'applied'` (full texts).
7. Task tools or a step-limit wake-up: `task-boards\<chatId>.json`.
8. Engine `finally`: `rlm_snapshots\<chatId>.json`. A failure before `engine.runTurn` (no folder open, unknown context length) still finishes the turn as `error` and leaves no snapshot file.
9. `UPDATE turns` with `assistant_text`, `status` (`done`, `cancelled`, or `error`), `meta` (model, optional `workLog` / `selfCompact`), and `events` (truncation rules below).
10. After `done` only, async: short-term `memory` chunks for this chat, then (user-origin turns only) long-term fact add/update/delete. A wake-up turn saves short-term chunks and skips fact distillation. If the embedder is down, these writes are skipped and the turn still stays `done`.

`chat:stop` aborts the signal. The same final `UPDATE` stores `status = 'cancelled'` and the partial `assistant_text`. That is a completed write. Crash recovery (next section) only flips the status.

`chat:feedback` updates `turns.meta.feedback` only.

Opening the folder also writes `settings.json` (`recentWorkspaces`, max 10, current folder first) and `locks\<hash>.json`. That happens before the first chat action on a QC launch.

### Chat: Delete

IPC `chat:delete`. The chat must belong to the open folder when `workspace_id` is set.

| target | change |
| --- | --- |
| `task-boards\<chatId>.json` | deleted |
| `rlm_snapshots\<chatId>.json` | deleted |
| `memory` | `DELETE` short-term rows for this `user_id` + `session_id = chatId`. Embedding rows cascade |
| `chats` | `DELETE`. `turns` and `pinned_facts` cascade |
| `edits` | rows remain |
| long-term `memory` | rows remain |
| `local-history` | remains (it is per workspace file, not per chat) |

### Memory: Add

IPC `memory:add`. Screen label “Saved”.

| target | change |
| --- | --- |
| `memory` | INSERT long-term fact. `about: "project"` with a folder open → `workspace_id` = canonical root, category default `"project"`. Otherwise user-global, `workspace_id` NULL, category default `"preference"` |
| `orchestrator_memory__…` | INSERT blob when the embedder returns a vector |

`session_id` is NULL. `kind = 'fact'`. `history = '[]'`.

### Memory: Edit

IPC `memory:update`.

| target | change |
| --- | --- |
| `memory` | same id: `text`, `updated_at`, `history` (old text pushed, capped by `historyKeep`). Filter is the long-term scope, so another project’s fact is not updated |
| `orchestrator_memory__…` | embedding replaced when a vector is produced; otherwise the previous blob is kept if one was loaded |

### Memory: Forget one

IPC `memory:delete` (row trash button).

`DELETE FROM memory WHERE id = ?` plus the long-term filter (`user_id`, `memory_type = 'long_term'`, and workspace-or-global when scope is `workspace`). Embedding rows cascade. Short-term chunks are outside this filter.

### Memory: Forget project

IPC `memory:forgetAll`. Confirm copy: “Clear this project's facts and chat memory? Facts about you stay. Other projects are not touched.”

When a folder is open, two deletes:

- long-term rows with `workspace_id` = this canonical root
- short-term rows with `workspace_id` = this canonical root

User-global facts (`workspace_id IS NULL`) stay. Other projects stay. With no folder open the call returns false and writes nothing.

`memory:import` is a series of adds. `memory:export` is a read.

### Edits: apply, keep, revert

Agent apply (during Send) is the insert described above. The workspace file is already the `after_text` by the time the row exists.

Diff tab:

| button | IPC | database | workspace file |
| --- | --- | --- | --- |
| Keep | `edits:resolve` `{ accept: true }` | `UPDATE edits SET state = 'applied'` | unchanged (already written) |
| Revert | `edits:resolve` `{ accept: false }` | `UPDATE` `state = 'reverted'` after the file write succeeds | file must still equal `after_text`, else the call throws and the row stays `applied`. `before_text = ''` and a non-empty file → file deleted. Otherwise the file is rewritten to `before_text` |

`edits:list` then omits `reverted` rows.

### Settings: Save

IPC `settings:update`.

| target | change |
| --- | --- |
| `settings.json` | full settings object, pretty-printed, atomic replace |
| `secrets.json` | only when the patch flow is `secrets:setKey`, or `pruneProviders` drops a dead `provider:*` key. `secrets:setKey` also writes `hasKey` back into `settings.json` |
| `rlm-ide.db` | unchanged |

`settings:update` deep-merges the patch onto the in-memory value, validates with `Settings`, repairs roles, then writes. Another process’s newer file is re-read first (`reloadIfChanged`). The orchestrator watches the file (1s poll) and reloads.

### Team: Host

IPC `team:host`. Default host config starts disabled (`enabled: false`, HTTP 7420, SSH 7422). Enabling hosting:

| target | change |
| --- | --- |
| `team\state.json` | `host` saved; connection id `"local"` (“This machine”) upserted after the hub binds |
| `team\id_ed25519` (+ `.pub`) | created the first time identity is needed |
| `team\hub\hub.db` | opened; pragmas; schema applied |
| `meta` | `hubId` inserted once; `hubName` updated every start; `ownerId` inserted on first bootstrap |
| `users` | owner row inserted once (`email` lowercased). Every later start `UPDATE`s `token_hash` to a new token |
| `ssh_keys` | owner public key inserted if the fingerprint is new (`POST /api/me/keys`) |
| `secrets.json` | `team:local` replaced with the new owner token (encrypted) |
| `team\hub\ssh_host_ed25519` | host key when SSH listens |
| `team\hub\repos\` | directory created with the git host; bare repos appear when a project is created |

First bootstrap does not insert a group, project, or invite. Those appear when the host later creates them from the team UI (`team:call` → hub API): `groups_`, `members` (creator role `owner`), `activity`, then `invites` / `projects` / `issues` / `pulls` / `pushes` as those actions run.

A second IDE window on this profile does not bind the ports. It sets an in-memory host error and leaves `hub.db` to the first process. `recoverTurns` is the same gate: only the single-instance-lock holder passes `recoverTurns: true`.

### Team: Join

IPC `team:connect`. Profile name and email must already be set (`team:profile` → `team\state.json`).

This machine (the client):

| target | change |
| --- | --- |
| `team\state.json` | connection appended, or replaced when `hubId` matches an existing row. Id is a UUID, or `"local"` when re-joining this machine’s own hub |
| `secrets.json` | `team:<connId>` = bearer token. `teamjump:<connId>` when a jump password was entered |
| `team\id_ed25519` | created if missing; public key posted to `/api/me/keys` |
| `rlm-ide.db` | unchanged |
| `team\hub\hub.db` | unchanged on a pure client. Joining the hub this same process hosts writes the host database below |

A token sign-in with no invite code updates `state.json`, `secrets.json`, and posts the SSH key. It does not insert a user or decrement `invites.uses_left`.

The hub process, for an invite-code join (this profile’s `hub.db` when hosting, otherwise the remote machine):

| target | change |
| --- | --- |
| `users` | INSERT when the email is new. Existing email without a token returns 409 and writes nothing |
| `users.token_hash` | set to the hash of the new bearer token |
| `ssh_keys` | INSERT of the IDE public key when the fingerprint is new |
| `members` | INSERT or role upgrade to the invite role |
| `invites` | `uses_left` decremented by 1 |
| `activity` | one `joined` row |

`team:disconnect` of a non-local connection removes it from `state.json` and deletes `team:<id>` and `teamjump:<id>` from `secrets.json`. The hub’s `members` row is left in place.

### Snapshots (three stores)

| UI / trigger | store | write |
| --- | --- | --- |
| End of every turn that entered the RLM engine (done, error, or stop) | `rlm_snapshots\<chatId>.json` | full transcript snapshot |
| Session compaction during Send | `turns.meta.selfCompact` | checkpoint summary; `chat:checkpoint` is the read |
| In-turn RLM compaction | snapshot `entries` of kind `checkpoint` | same snapshot file at end of turn; `turns.meta.selfCompact` stays the session compactor’s record (`compactedBy` is only `"session"`) |
| Editor Save | `local-history\…` | new file content, after the workspace write |
| Agent file write | `local-history\…` | previous file content, before the workspace write |
| Chat delete | snapshot file | removed |

## Turn events: truncation

`updateTurn` persists `events` as follows (`repos.ts`):

1. `slimEvents` copies each event and caps fields: `before`/`after` 400 chars, `result` 800, `text` 2000 (except `text_delta` and `thinking_delta`, which stay intact), `code` 1500, `preview` 600. A capped string is `slice(0, n) + "\n…"`.
2. If more than 200 events remain, only the last 200 are kept.
3. `JSON.stringify`. If that string’s length is greater than `200_000`, the stored value is the two characters `[]`.

So a long successful turn can have `assistant_text` filled, `edits` holding the real diffs, and `turns.events = '[]'`. That is the cap working. The answer text is the `assistant_text` column.

`getTurnEvents` has a second ceiling: a stored string longer than `120_000` characters is returned as `[]` even when it is valid JSON. The live chat path does not use this for finished turns. `messages()` returns `events: []` for every status other than `running`. A `running` turn replays the in-memory buffer (last 200), not the database column. After the turn is saved, reopening the chat shows text only.

## Interrupted turns: `running` → `cancelled`

`SqliteConversationRepo.recoverInterrupted`:

```sql
UPDATE turns SET status = 'cancelled' WHERE status = 'running';
```

Called from orchestrator init when `recoverTurns !== false`. The desktop host passes `recoverTurns: primary`, and `primary` is `app.requestSingleInstanceLock()`. The first process on the profile runs it. Later windows pass `false` so they do not cancel a turn that is actually running in the first process.

The update changes `status` only. `assistant_text`, `meta`, and `events` stay as they were (often `''`, `'{}'`, `'[]'` if the process died before the final `updateTurn`).

The renderer, when it opens a chat that has no active turn, also paints any in-memory `running` message as `cancelled`. That paint does not write the database. After a primary restart the SQL status is already `cancelled` before the chat is opened.

A user Stop is a different write: status `cancelled` plus the partial assistant text and the slimmed events.

## Invariants for a QC retest

Open the database with SQLite so WAL is included. Run `PRAGMA foreign_keys = ON` on any connection that deletes. Expect `PRAGMA journal_mode` = `wal`, `foreign_keys` = `1`, `busy_timeout` = `5000`. Expect `MAX(schema_version.version) = 2` and a `chats.workspace_id` column. Ignore `PRAGMA user_version`.

After the QC app has started and opened the fixture once:

1. `settings.json` parses, contains `recentWorkspaces` starting with the canonical fixture path, and contains no API key material.
2. `locks\<sha1-20 of lowercased canonical path>.json` is `{ pid, root }` for the live process. A lock whose pid is dead is removed on the next start (`sweepDead`).
3. `rlm-ide.db` exists beside optional `-wal` / `-shm`. `hub.db` exists only after team hosting has been turned on.

Chat:

4. Every `turns.chat_id` and `pinned_facts.chat_id` exists in `chats` (`PRAGMA foreign_key_check` is empty for those tables).
5. `idx` for a chat is unique and is `0 .. n-1` with no gaps after normal appends.
6. `chats.workspace_id` for chats created while the fixture is open equals the canonical fixture path. `chat:list` returns only that set.
7. New chat: one `chats` row, zero `turns`, no snapshot file, no task-board file.
8. After the first successful send: title is the first line clipped to 60; one `pinned_facts` goal clipped to 400; the turn’s `status` is `done`; `updated_at >= created_at`; `rlm_snapshots\<id>.json` exists and, on success, `throughTurnIdx` equals that turn’s `idx`.
9. `turns.events` is either `[]` or a JSON array of at most 200 objects whose text length is `<= 200000`. Field caps inside a non-empty array match the slim limits. `assistant_text` still holds the reply when events were replaced with `[]`.
10. Delete chat: zero `turns`, zero `pinned_facts`, zero short-term `memory` with that `session_id`, snapshot file gone, task-board file gone. Long-term facts still present. `edits` rows for that `turn_id` may remain and must not appear in `edits:list`.
11. After a primary process restart, `SELECT COUNT(*) FROM turns WHERE status = 'running'` is 0. Rows that were `running` are `cancelled` with their previous `assistant_text` / `events` / `meta` untouched. A second window must not be required for this, and a second window must not flip a turn the first window is still running.

Memory:

12. `memory.user_id` is `settings.json` `userId` (default `local-user`).
13. Long-term facts have `session_id IS NULL` and `kind = 'fact'`. User facts have `workspace_id IS NULL`. Project facts have `workspace_id` equal to the canonical folder they were saved in.
14. Add: one new `fact_` row. Edit: same id, `updated_at` increased, `history[0]` equal to the previous `text`, `history` length `<= historyKeep` (default 5). Forget one: that id gone from `memory` and from every `orchestrator_memory__*` table.
15. Forget-all with the fixture open: no long-term or short-term row remains with `workspace_id` = that folder. Rows with `workspace_id IS NULL` remain. Rows for any other folder remain.
16. Every embedding `id` exists in `memory`. Blob byte length is divisible by 4. For BGE-M3 the table name is `orchestrator_memory__bge_m3__1024` and the blob is 4096 bytes (1024 floats). A fact saved with no embedder has a `memory` row and no side-table row.
17. Short-term rows created by a finished send have `session_id` = that chat id, `memory_type = 'short_term'`, `kind = 'chunk'`, `category = 'turn'`.

Edits and history:

18. Each agent edit that changed bytes has one `edits` row, `state = 'applied'`, `before_text` / `after_text` equal to the pre-image and the workspace file at apply time. Keep leaves `state = 'applied'` and the file. Revert sets `state = 'reverted'` and restores `before_text` (or deletes the file when `before_text` is empty). A revert against a file that no longer matches `after_text` leaves `state = 'applied'`.
19. `edits:list` returns at most 200 rows, all `state = 'applied'`, all belonging to chats of the open folder.
20. Local-history files are `<= 50` per file directory, each content `<= 256 KiB`. Agent history content is the previous file bytes. Editor-save history content is the saved bytes. No history file for an agent create of a brand-new path.

Settings and secrets:

21. After Save, `settings.json` round-trips through the settings schema and matches the patch. `secrets.json` values are base64 ciphertext. Provider keys use the `provider:` prefix. A removed provider loses its `provider:<id>` entry on the following settings change.
22. Successful writes leave no `settings.json.<pid>.tmp` or `secrets.json.<pid>.tmp`. A leftover `*.tmp` is crash debris; the live file is the one without the suffix.

Team:

23. Before host is enabled, `team\hub\hub.db` is absent (unless an earlier host on this profile created it).
24. After host starts: `meta.hubId` and `meta.ownerId` are non-empty; exactly one owner user; `users.email` is lowercase; `token_hash` is not the bearer string; `secrets.json` decrypts `team:local` to that bearer. A second start keeps `hubId` and `ownerId` and changes `token_hash` and `team:local`.
25. `PRAGMA foreign_key_check` on `hub.db` is empty. `users.email`, `ssh_keys.fingerprint`, `groups_.slug`, `(group_id, slug)` on projects, and `(project_id, number)` on issues and on pulls are unique.
26. Invite join of a new email: one new `users` row, one `ssh_keys` row for the IDE key, one `members` row, `invites.uses_left` decreased by 1, one `activity` row with verb `joined`. The client `state.json` contains that `hubId`. `team:<connId>` is present in `secrets.json`. `rlm-ide.db` row counts are unchanged. Token sign-in without a code leaves `users`, `members`, and `invites` unchanged aside from an SSH key insert when that fingerprint is new.
27. Disconnect removes the connection from `state.json` and removes `team:<id>` / `teamjump:<id>`. The hub `members` row remains.

Snapshots and boards:

28. After chat delete, both `rlm_snapshots\<id>.json` and `task-boards\<id>.json` are gone.
29. A task-board file’s `chatId` matches the file name. `log.length <= 40`. `wakeup.workspace`, when set, is the canonical folder.
30. Compaction does not delete `turns`. The newest `meta.selfCompact.throughIdx` is `<` the compacting turn’s `idx`, and `chat:checkpoint` returns that summary.

Counts that must stay stable across a chat/memory/settings pass (no team, no model download): `team\hub\hub.db` absent or unchanged, `omniroute\` unchanged, `hub\` (Models Hub) unchanged, `models\` unchanged.
