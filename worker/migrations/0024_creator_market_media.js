// Additive versioned migration; preserves published/pending metadata, reports and favorites.
export const VERSION='0024_creator_market_media';
export const SQL=`
ALTER TABLE creator_market_reports RENAME TO creator_market_reports_v1;
ALTER TABLE creator_market_favorites RENAME TO creator_market_favorites_v1;
ALTER TABLE creator_market_items RENAME TO creator_market_items_v1;
CREATE TABLE IF NOT EXISTS creator_market_items (
 id TEXT PRIMARY KEY, author_id TEXT NOT NULL, author_label TEXT NOT NULL,
 category TEXT NOT NULL CHECK(category IN ('theme','bubble','worldbook','persona','sticker')),
 title TEXT NOT NULL, description TEXT NOT NULL, payload TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','published','rejected','withdrawn','removed')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 reviewed_by TEXT, review_reason TEXT, reviewed_at INTEGER,
 license_version TEXT NOT NULL, media_bytes INTEGER NOT NULL DEFAULT 0 CHECK(media_bytes>=0)
);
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

INSERT INTO creator_market_items(id,author_id,author_label,category,title,description,payload,status,created_at,updated_at,reviewed_by,review_reason,reviewed_at,license_version)
 SELECT id,author_id,author_label,category,title,description,payload,status,created_at,updated_at,reviewed_by,review_reason,reviewed_at,license_version FROM creator_market_items_v1;
INSERT INTO creator_market_favorites SELECT * FROM creator_market_favorites_v1;
INSERT INTO creator_market_reports SELECT * FROM creator_market_reports_v1;
DROP TABLE creator_market_reports_v1;
DROP TABLE creator_market_favorites_v1;
DROP TABLE creator_market_items_v1;
CREATE INDEX IF NOT EXISTS idx_creator_market_public ON creator_market_items(status, category, updated_at DESC,id);
CREATE INDEX IF NOT EXISTS idx_creator_market_owner ON creator_market_items(author_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_market_reports ON creator_market_reports(item_id,resolved_at);
`;
