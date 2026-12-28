CREATE TABLE IF NOT EXISTS baidu_accounts (
  account TEXT PRIMARY KEY NOT NULL,
  conn_id TEXT NOT NULL,
  uk TEXT NOT NULL DEFAULT '',
  netdisk_name TEXT NOT NULL DEFAULT '',
  app_root TEXT NOT NULL DEFAULT '/apps/学习打卡',
  scope_mode TEXT NOT NULL DEFAULT 'sandbox', -- 'sandbox' | 'full'
  sealed_tokens TEXT NOT NULL,                -- AES-GCM+AAD(account) 加密 JSON: {accessToken, refreshToken, expiresAt}
  sealed_client TEXT NOT NULL DEFAULT '',     -- 可选：单人自建模式加密保存 {clientId, clientSecret}
  refresh_lock_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS baidu_oauth_states (
  state TEXT PRIMARY KEY NOT NULL,
  account TEXT NOT NULL,
  code_verifier TEXT NOT NULL DEFAULT '',
  app_root TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_baidu_oauth_expires ON baidu_oauth_states(expires_at);
