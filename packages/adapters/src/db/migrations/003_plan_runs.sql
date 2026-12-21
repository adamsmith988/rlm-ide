-- Plans per chat, plan runs (Build) with their todos, and answers waiting for the plan file.

-- Which plan file each chat works on.
CREATE TABLE IF NOT EXISTS chat_plans (
  chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  workspace_id TEXT,
  path TEXT NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- One run per Build; at most one running run per chat.
CREATE TABLE IF NOT EXISTS plan_runs (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  workspace_id TEXT,
  path TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_plan_runs_chat ON plan_runs(chat_id, started_at);
CREATE INDEX IF NOT EXISTS idx_plan_runs_status ON plan_runs(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_runs_one_running ON plan_runs(chat_id) WHERE status = 'running';

-- Todo state of a run. While `in_progress`, `files` are the leased paths of the holder `agent_id`.
CREATE TABLE IF NOT EXISTS plan_run_todos (
  run_id TEXT NOT NULL REFERENCES plan_runs(id) ON DELETE CASCADE,
  todo_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL,
  agent_id TEXT,
  files TEXT NOT NULL DEFAULT '[]',
  allowed TEXT NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (run_id, todo_id)
);
CREATE INDEX IF NOT EXISTS idx_plan_run_todos_status ON plan_run_todos(status);

-- Answers to Plan-mode questions asked before the plan file exists.
CREATE TABLE IF NOT EXISTS plan_decisions_pending (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_decisions_chat ON plan_decisions_pending(chat_id, id);
