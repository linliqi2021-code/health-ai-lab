CREATE TABLE oauth_flows (
  state_hash TEXT PRIMARY KEY,
  browser_hash TEXT NOT NULL,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  email TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE admin_audit (
  audit_id TEXT PRIMARY KEY,
  operation TEXT NOT NULL,
  actor TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('pilot','main')),
  version_filter TEXT,
  row_count INTEGER,
  occurred_at TEXT NOT NULL
) STRICT;
