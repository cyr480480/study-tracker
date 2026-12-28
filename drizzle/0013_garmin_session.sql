CREATE TABLE garmin_session (
  account TEXT PRIMARY KEY,
  sealed TEXT NOT NULL DEFAULT '',
  failure INTEGER NOT NULL DEFAULT 0
);
