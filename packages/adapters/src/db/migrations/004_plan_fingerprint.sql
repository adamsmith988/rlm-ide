-- The plan text a run started from, ignoring todo status, so a later edit can be told apart from a resume.
ALTER TABLE plan_runs ADD COLUMN fingerprint TEXT NOT NULL DEFAULT '';
