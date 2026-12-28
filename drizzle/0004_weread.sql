CREATE TABLE weread_accounts (
  account TEXT PRIMARY KEY NOT NULL,
  api_key TEXT NOT NULL,
  refreshed_at INTEGER NOT NULL,
  payload TEXT NOT NULL
);
