-- 只允许守卫成功时不写入任何行，失败触发 CHECK 中止整个批次
CREATE TABLE restore_assertion (ok INTEGER NOT NULL CHECK(ok=1));
CREATE TABLE restore_parts (
 account TEXT NOT NULL, digest TEXT NOT NULL, part INTEGER NOT NULL,
 data BLOB NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(account,digest,part)
);
CREATE INDEX restore_expiry ON restore_parts(expires);
