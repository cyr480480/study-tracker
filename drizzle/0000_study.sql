CREATE TABLE study_records (
  account TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  payload BLOB NOT NULL,
  updated_at INTEGER NOT NULL
);
