export const VERSION = '0020_real_community_media';
export const SQL = `
CREATE TABLE IF NOT EXISTS community_media (id TEXT PRIMARY KEY, owner_account_id TEXT NOT NULL REFERENCES mao_accounts(id), object_key TEXT NOT NULL UNIQUE, content_type TEXT NOT NULL, byte_size INTEGER NOT NULL CHECK(byte_size>0 AND byte_size<=5242880), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deleted')), created_at INTEGER NOT NULL, deleted_at INTEGER);
CREATE TABLE IF NOT EXISTS community_post_media (post_id TEXT NOT NULL REFERENCES community_posts(id), media_id TEXT NOT NULL REFERENCES community_media(id), position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(post_id,media_id), UNIQUE(post_id,position));
CREATE INDEX IF NOT EXISTS idx_community_media_owner ON community_media(owner_account_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_post_media_media ON community_post_media(media_id);
`;