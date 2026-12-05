/** Additive, isolated schema for invitation-only human community. */
export const VERSION = '0017_real_community';
export const SQL = `
CREATE TABLE IF NOT EXISTS community_members (
 account_id TEXT PRIMARY KEY REFERENCES mao_accounts(id),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','removed')),
 joined_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS community_invites (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE,
 created_by_account_id TEXT NOT NULL REFERENCES mao_accounts(id),
 max_uses INTEGER NOT NULL DEFAULT 1 CHECK(max_uses BETWEEN 1 AND 20),
 used_count INTEGER NOT NULL DEFAULT 0 CHECK(used_count>=0),
 expires_at INTEGER NOT NULL, revoked_at INTEGER, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS community_invite_attempts (
 account_id TEXT PRIMARY KEY REFERENCES mao_accounts(id),
 window_started_at INTEGER NOT NULL, attempt_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS community_posts (
 id TEXT PRIMARY KEY, author_account_id TEXT NOT NULL REFERENCES mao_accounts(id),
 title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL,
 topic TEXT NOT NULL DEFAULT '日常',
 status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','hidden','deleted')),
 pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
 featured INTEGER NOT NULL DEFAULT 0 CHECK(featured IN (0,1)),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_community_posts_feed ON community_posts(status,pinned DESC,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_community_posts_author ON community_posts(author_account_id,created_at DESC);
CREATE TABLE IF NOT EXISTS community_comments (
 id TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES community_posts(id),
 author_account_id TEXT NOT NULL REFERENCES mao_accounts(id), body TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','hidden','deleted')),
 created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_community_comments_post ON community_comments(post_id,status,created_at,id);
CREATE TABLE IF NOT EXISTS community_audit (
 id TEXT PRIMARY KEY, actor_account_id TEXT NOT NULL REFERENCES mao_accounts(id),
 action TEXT NOT NULL, target_id TEXT NOT NULL, created_at INTEGER NOT NULL
);
`;