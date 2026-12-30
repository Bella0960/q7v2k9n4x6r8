export const VERSION = '0026_account_session_hardening';

// Additive only: previous-token grace for session rotation and the exact
// enrolling session for each account device (push revocation cascade).
// Existing rows keep NULLs; a NULL device session keeps its subscription
// row but push delivery stays paused until that exact device re-enrolls
// under its current session and binds session_id. No other session of
// the account can resume it.
export const SQL = `
ALTER TABLE mao_account_sessions ADD COLUMN prev_token_hash TEXT;
ALTER TABLE mao_account_sessions ADD COLUMN prev_expires_at INTEGER;
ALTER TABLE mao_account_sessions ADD COLUMN rotated_at INTEGER;
ALTER TABLE devices ADD COLUMN session_id TEXT;
CREATE INDEX IF NOT EXISTS idx_mao_sessions_prev_token
  ON mao_account_sessions(prev_token_hash);
CREATE INDEX IF NOT EXISTS idx_devices_account_session
  ON devices(user_id, session_id, revoked_at)
`;
