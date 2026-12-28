CREATE TABLE IF NOT EXISTS study_attachments (
  account TEXT NOT NULL,
  id TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account, id)
);
CREATE UNIQUE INDEX idx_attachment_digest ON study_attachments(account,sha256);
CREATE INDEX IF NOT EXISTS idx_study_attachments_account ON study_attachments(account, created_at);
