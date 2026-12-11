/**
 * 0017_mao_email_verification — short-lived, single-use QQ mailbox challenges.
 *
 * Store only peppered hashes of the mailbox and code. Existing accounts and
 * founder identity rows are not rewritten by this additive migration.
 */
export const VERSION = '0017_mao_email_verification';

export const SQL = `
CREATE TABLE IF NOT EXISTS mao_email_verification_challenges (
  id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 5),
  consumed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_mao_email_verification_email_created
  ON mao_email_verification_challenges(email_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mao_email_verification_expiry
  ON mao_email_verification_challenges(expires_at, consumed_at);
`;
