export const VERSION = '0018_real_community_interactions';
export const SQL = `
CREATE TABLE IF NOT EXISTS community_post_likes (post_id TEXT NOT NULL REFERENCES community_posts(id), account_id TEXT NOT NULL REFERENCES mao_accounts(id), created_at INTEGER NOT NULL, PRIMARY KEY(post_id,account_id));
CREATE TABLE IF NOT EXISTS community_bookmarks (post_id TEXT NOT NULL REFERENCES community_posts(id), account_id TEXT NOT NULL REFERENCES mao_accounts(id), created_at INTEGER NOT NULL, PRIMARY KEY(post_id,account_id));
CREATE TABLE IF NOT EXISTS community_follows (follower_account_id TEXT NOT NULL REFERENCES mao_accounts(id), followed_account_id TEXT NOT NULL REFERENCES mao_accounts(id), created_at INTEGER NOT NULL, PRIMARY KEY(follower_account_id,followed_account_id), CHECK(follower_account_id<>followed_account_id));
CREATE TABLE IF NOT EXISTS community_blocks (blocker_account_id TEXT NOT NULL REFERENCES mao_accounts(id), blocked_account_id TEXT NOT NULL REFERENCES mao_accounts(id), created_at INTEGER NOT NULL, PRIMARY KEY(blocker_account_id,blocked_account_id), CHECK(blocker_account_id<>blocked_account_id));
CREATE TABLE IF NOT EXISTS community_reports (id TEXT PRIMARY KEY, reporter_account_id TEXT NOT NULL REFERENCES mao_accounts(id), target_type TEXT NOT NULL CHECK(target_type IN ('post','comment','member','message')), target_id TEXT NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewing','resolved','rejected')), resolution TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(reporter_account_id,target_type,target_id));
CREATE INDEX IF NOT EXISTS idx_community_reports_status ON community_reports(status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_follows_followed ON community_follows(followed_account_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_blocks_blocked ON community_blocks(blocked_account_id);
`;