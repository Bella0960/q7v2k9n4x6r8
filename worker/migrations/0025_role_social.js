export const VERSION='0025_role_social';
export const SQL=`
CREATE TABLE IF NOT EXISTS role_social_consent(
  account_id TEXT NOT NULL, character_id TEXT NOT NULL, revision INTEGER NOT NULL,
  posts INTEGER NOT NULL, comments INTEGER NOT NULL,
  target TEXT, excerpt TEXT, expires INTEGER, consumed TEXT,
  PRIMARY KEY(account_id, character_id)
);`;
