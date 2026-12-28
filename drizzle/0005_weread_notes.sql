CREATE TABLE weread_notes (
  account TEXT NOT NULL,
  book_id TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (account, book_id)
);
