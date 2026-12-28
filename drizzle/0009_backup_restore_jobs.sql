CREATE TABLE IF NOT EXISTS backup_restore_jobs (
  account TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  expected_revision INTEGER NOT NULL DEFAULT 0,
  report TEXT,
  PRIMARY KEY (account, request_id)
);
CREATE INDEX IF NOT EXISTS idx_backup_restore_jobs_account ON backup_restore_jobs(account, created_at);
ALTER TABLE study_records ADD COLUMN restore_token TEXT;
