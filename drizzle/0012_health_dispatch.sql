CREATE TABLE health_dispatch (
  account TEXT PRIMARY KEY,
  sealed TEXT NOT NULL DEFAULT '',
  started INTEGER NOT NULL DEFAULT 0,
  run_id TEXT NOT NULL DEFAULT ''
);
