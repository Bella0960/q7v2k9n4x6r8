export const VERSION = '0019_mao_social_push_consent';
export const SQL = `
CREATE TABLE mao_social_push_consent (
  subscription_id TEXT PRIMARY KEY REFERENCES push_subscriptions(id),
  device_id TEXT NOT NULL REFERENCES devices(id),
  account_id TEXT NOT NULL REFERENCES mao_accounts(id),
  session_id TEXT NOT NULL REFERENCES mao_account_sessions(id),
  subscription_updated_at INTEGER NOT NULL
);
`;
