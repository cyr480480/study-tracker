-- V18.2：恢复任务状态机、账号绑定预览、恢复锁与学习记录版本隔离
-- 说明：不修改 0000–0009 已发布迁移；本迁移可重复执行的安全写法由迁移记录机制保证只执行一次。

ALTER TABLE backup_restore_jobs ADD COLUMN modules TEXT;
ALTER TABLE backup_restore_jobs ADD COLUMN mode TEXT;
ALTER TABLE backup_restore_jobs ADD COLUMN body_hash TEXT;
ALTER TABLE backup_restore_jobs ADD COLUMN updated_at INTEGER;
ALTER TABLE backup_restore_jobs ADD COLUMN finished_at INTEGER;

CREATE TABLE IF NOT EXISTS backup_restore_locks (
  account TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_restore_previews (
  preview_id TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  body_hash TEXT NOT NULL,
  current_revision INTEGER NOT NULL,
  modules TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_backup_restore_previews_account ON backup_restore_previews(account, expires_at);
CREATE INDEX IF NOT EXISTS idx_backup_restore_jobs_status ON backup_restore_jobs(account, status);
