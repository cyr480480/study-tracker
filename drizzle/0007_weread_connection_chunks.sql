-- V12 整改：连接版本隔离 + 笔记按 UTF-8 字节分块缓存（避免超过 D1 单行 2,000,000 字节上限）
ALTER TABLE weread_accounts ADD COLUMN conn_id TEXT NOT NULL DEFAULT '';
ALTER TABLE weread_notes ADD COLUMN conn_id TEXT NOT NULL DEFAULT '';
ALTER TABLE weread_progress ADD COLUMN conn_id TEXT NOT NULL DEFAULT '';

CREATE TABLE weread_note_chunks (
  account TEXT NOT NULL,
  book_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  chunk_no INTEGER NOT NULL,
  auth TEXT NOT NULL,
  conn_id TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (account, book_id, kind, chunk_no)
);

CREATE INDEX idx_weread_note_chunks_conn ON weread_note_chunks (account, book_id, conn_id, kind, chunk_no);
