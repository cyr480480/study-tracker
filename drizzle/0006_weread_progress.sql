CREATE TABLE weread_progress (
  account TEXT NOT NULL,
  book_id TEXT NOT NULL,
  auth TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (account, book_id)
);
ALTER TABLE weread_notes ADD COLUMN auth TEXT NOT NULL DEFAULT '';
