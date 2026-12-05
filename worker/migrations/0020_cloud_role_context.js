export const VERSION = '0020_cloud_role_context';
export const SQL = `
CREATE TABLE IF NOT EXISTS cloud_role_context (
  account_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  context_version INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  role_description TEXT NOT NULL,
  PRIMARY KEY (account_id, character_id)
);
`;
