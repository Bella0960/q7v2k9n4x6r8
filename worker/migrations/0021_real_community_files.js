export const VERSION = '0021_real_community_files';
export const SQL = `
CREATE TABLE IF NOT EXISTS community_files (
 id TEXT PRIMARY KEY,
 owner_account_id TEXT NOT NULL REFERENCES mao_accounts(id),
 object_key TEXT NOT NULL UNIQUE,
 file_name TEXT NOT NULL,
 content_type TEXT NOT NULL,
 byte_size INTEGER NOT NULL CHECK(byte_size>0 AND byte_size<=10485760),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deleted')),
 created_at INTEGER NOT NULL,
 deleted_at INTEGER
);
CREATE TABLE IF NOT EXISTS community_post_files (
 post_id TEXT NOT NULL REFERENCES community_posts(id),
 file_id TEXT NOT NULL REFERENCES community_files(id),
 position INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(post_id,file_id),
 UNIQUE(post_id,position)
);
CREATE INDEX IF NOT EXISTS idx_community_files_owner ON community_files(owner_account_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_post_files_file ON community_post_files(file_id);
`;