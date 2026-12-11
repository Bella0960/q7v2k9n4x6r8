export const VERSION = '0018_mao_social_encrypted';
export const SQL = `
CREATE TABLE IF NOT EXISTS mao_social_codes (
  code_hash TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES mao_accounts(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  revoked_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mao_social_one_live_code
  ON mao_social_codes(owner_id) WHERE used_at IS NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mao_social_code_expiry ON mao_social_codes(expires_at);

CREATE TABLE IF NOT EXISTS mao_social_requests (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES mao_accounts(id),
  recipient_id TEXT NOT NULL REFERENCES mao_accounts(id),
  pair_low TEXT NOT NULL,
  pair_high TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN
    ('pending_peer','pending_admin','approved','declined','cancelled','rejected')),
  note TEXT NOT NULL DEFAULT '',
  submitted_code_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  responded_at INTEGER,
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES mao_accounts(id),
  CHECK (requester_id <> recipient_id),
  CHECK (pair_low < pair_high)
);
CREATE INDEX IF NOT EXISTS idx_mao_social_request_inbox
  ON mao_social_requests(recipient_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mao_social_request_outbox
  ON mao_social_requests(requester_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mao_social_admin_queue
  ON mao_social_requests(status, responded_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mao_social_pending_pair
  ON mao_social_requests(pair_low, pair_high)
  WHERE status IN ('pending_peer','pending_admin');

CREATE TABLE IF NOT EXISTS mao_social_friends (
  pair_low TEXT NOT NULL REFERENCES mao_accounts(id),
  pair_high TEXT NOT NULL REFERENCES mao_accounts(id),
  source_request_id TEXT NOT NULL REFERENCES mao_social_requests(id),
  status TEXT NOT NULL CHECK (status IN ('accepted','removed')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (pair_low, pair_high),
  CHECK (pair_low < pair_high)
);
CREATE TABLE IF NOT EXISTS mao_social_blocks (
  blocker_id TEXT NOT NULL REFERENCES mao_accounts(id),
  blocked_id TEXT NOT NULL REFERENCES mao_accounts(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE TABLE IF NOT EXISTS mao_social_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  pair_low TEXT NOT NULL,
  pair_high TEXT NOT NULL,
  source_request_id TEXT NOT NULL REFERENCES mao_social_requests(id),
  sender_id TEXT NOT NULL REFERENCES mao_accounts(id),
  recipient_id TEXT NOT NULL REFERENCES mao_accounts(id),
  client_message_id TEXT NOT NULL,
  body TEXT NOT NULL CHECK (length(body) > 0 AND length(body) <= 2000),
  created_at INTEGER NOT NULL,
  UNIQUE (sender_id, client_message_id),
  CHECK (sender_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS idx_mao_social_messages_pair
  ON mao_social_messages(pair_low, pair_high, source_request_id, seq);

CREATE TABLE IF NOT EXISTS mao_social_e2ee_keys (
  account_id TEXT PRIMARY KEY REFERENCES mao_accounts(id),
  public_key TEXT NOT NULL UNIQUE,
  key_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mao_social_e2ee_key_id
  ON mao_social_e2ee_keys(key_id);

CREATE TABLE IF NOT EXISTS mao_social_e2ee_media (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL UNIQUE REFERENCES mao_social_messages(id),
  pair_low TEXT NOT NULL,
  pair_high TEXT NOT NULL,
  source_request_id TEXT NOT NULL REFERENCES mao_social_requests(id),
  sender_id TEXT NOT NULL REFERENCES mao_accounts(id),
  recipient_id TEXT NOT NULL REFERENCES mao_accounts(id),
  client_message_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('image','voice')),
  mime TEXT NOT NULL,
  iv TEXT NOT NULL,
  ciphertext TEXT NOT NULL CHECK(length(ciphertext) BETWEEN 22 AND 560000),
  sender_key_id TEXT NOT NULL,
  recipient_key_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  CHECK(sender_id <> recipient_id),
  CHECK(pair_low < pair_high),
  UNIQUE(sender_id,client_message_id)
);
CREATE INDEX IF NOT EXISTS idx_mao_social_e2ee_media_scope
ON mao_social_e2ee_media(pair_low,pair_high,source_request_id,created_at);
CREATE INDEX IF NOT EXISTS idx_mao_social_e2ee_media_rate
ON mao_social_e2ee_media(sender_id,created_at);

CREATE INDEX IF NOT EXISTS idx_mao_social_messages_sender_time
  ON mao_social_messages(sender_id, created_at);

CREATE TABLE IF NOT EXISTS mao_social_reports (
  reporter_id TEXT NOT NULL REFERENCES mao_accounts(id),
  reported_id TEXT NOT NULL REFERENCES mao_accounts(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (reporter_id, reported_id)
);

CREATE TABLE IF NOT EXISTS mao_social_receipts (
  message_id TEXT PRIMARY KEY REFERENCES mao_social_messages(id),
  delivered_at INTEGER NOT NULL,
  read_at INTEGER
);

CREATE TABLE IF NOT EXISTS mao_social_push_events (
  message_id TEXT PRIMARY KEY REFERENCES mao_social_messages(id),
  next_attempt_at INTEGER NOT NULL,
  lease TEXT,
  lease_expires_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER,
  exhausted INTEGER NOT NULL DEFAULT 0 CHECK (exhausted IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_mao_social_push_due
  ON mao_social_push_events(next_attempt_at) WHERE completed_at IS NULL;

CREATE TABLE IF NOT EXISTS mao_social_push_deliveries (
  message_id TEXT NOT NULL REFERENCES mao_social_push_events(message_id),
  device_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, device_id)
);
`;
