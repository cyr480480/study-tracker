-- V12 整改：同一微信读书连接内的请求先后顺序，按账号 / 连接版本 / 数据类别 / 书籍隔离
CREATE TABLE weread_request_versions (
  account TEXT NOT NULL,
  conn_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  book_id TEXT NOT NULL DEFAULT '',
  seq INTEGER NOT NULL,
  PRIMARY KEY (account, conn_id, kind, book_id)
);
