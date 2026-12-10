/** 0021_account_session_device_binding — bind login sessions to verified MAO devices. */
export const VERSION = '0021_account_session_device_binding';

export const SQL = \`
ALTER TABLE mao_account_sessions
  ADD COLUMN device_id TEXT REFERENCES devices(id);

CREATE INDEX IF NOT EXISTS idx_mao_sessions_device_active
  ON mao_account_sessions(device_id, revoked_at, expires_at);
\`;
