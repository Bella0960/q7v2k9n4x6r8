export const VERSION='0022_foreign_voice_license';
export const SQL=`
CREATE TABLE IF NOT EXISTS foreign_voice_license (
 account_id TEXT PRIMARY KEY,
 license_version TEXT NOT NULL,
 accepted_at INTEGER NOT NULL
)
`;
