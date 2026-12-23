// Optional, bounded server-side contacts. No chat content or credentials.
export const VERSION = '0021_cloud_role_daily_policy';
export const SQL = `
CREATE TABLE IF NOT EXISTS cloud_role_daily_policy (
  account_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  consent_revision INTEGER NOT NULL CHECK(consent_revision>0),
  next_due_at INTEGER NOT NULL,
  last_attempt_at INTEGER,
  PRIMARY KEY(account_id,character_id)
);
CREATE INDEX IF NOT EXISTS idx_cloud_role_daily_due ON cloud_role_daily_policy(next_due_at);
`;
