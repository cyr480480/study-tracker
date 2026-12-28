CREATE TABLE IF NOT EXISTS study_archives (
     account TEXT NOT NULL,
     year TEXT NOT NULL,
     payload BLOB NOT NULL,
     summary TEXT NOT NULL,
     updated_at INTEGER NOT NULL,
     PRIMARY KEY (account, year)
   );
