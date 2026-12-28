CREATE TABLE study_history (
  account TEXT NOT NULL,
  revision INTEGER NOT NULL,
  payload BLOB NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(account, revision)
);
