// QA-only opt-in catalog; does not share the account/session tables or existing private storage.
export const VERSION = '0023_creator_market';
export const SQL = `
CREATE TABLE IF NOT EXISTS creator_market_members (
 account_id TEXT PRIMARY KEY, granted_by TEXT NOT NULL, granted_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS creator_market_items (
 id TEXT PRIMARY KEY, author_id TEXT NOT NULL, author_label TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('theme','bubble','worldbook','persona')),
 title TEXT NOT NULL, description TEXT NOT NULL, payload TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','published','rejected','withdrawn','removed')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 reviewed_by TEXT, review_reason TEXT, reviewed_at INTEGER,
 license_version TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_creator_market_public ON creator_market_items(status, category, updated_at DESC,id);
CREATE INDEX IF NOT EXISTS idx_creator_market_owner ON creator_market_items(author_id,created_at DESC);
CREATE TABLE IF NOT EXISTS creator_market_favorites (
 account_id TEXT NOT NULL, item_id TEXT NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(account_id,item_id),
 FOREIGN KEY(item_id) REFERENCES creator_market_items(id)
);
CREATE TABLE IF NOT EXISTS creator_market_reports (
 account_id TEXT NOT NULL, item_id TEXT NOT NULL, reason TEXT NOT NULL,
 created_at INTEGER NOT NULL, resolved_at INTEGER,
 PRIMARY KEY(account_id,item_id),
 FOREIGN KEY(item_id) REFERENCES creator_market_items(id)
);
CREATE INDEX IF NOT EXISTS idx_creator_market_reports ON creator_market_reports(item_id,resolved_at);
`;
