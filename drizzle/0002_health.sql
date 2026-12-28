CREATE TABLE health_days (
  account TEXT NOT NULL,
  day TEXT NOT NULL,
  collected INTEGER NOT NULL,
  metrics TEXT NOT NULL,
  PRIMARY KEY(account, day)
);
