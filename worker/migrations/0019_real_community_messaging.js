export const VERSION = '0019_real_community_messaging';
export const SQL = `
CREATE TABLE IF NOT EXISTS community_conversations (id TEXT PRIMARY KEY, pair_key TEXT NOT NULL UNIQUE, participant_a TEXT NOT NULL REFERENCES mao_accounts(id), participant_b TEXT NOT NULL REFERENCES mao_accounts(id), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked','closed')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_message_at INTEGER);
CREATE TABLE IF NOT EXISTS community_messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES community_conversations(id), sender_account_id TEXT NOT NULL REFERENCES mao_accounts(id), body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','deleted')), created_at INTEGER NOT NULL, edited_at INTEGER, deleted_at INTEGER);
CREATE TABLE IF NOT EXISTS community_conversation_reads (conversation_id TEXT NOT NULL REFERENCES community_conversations(id), account_id TEXT NOT NULL REFERENCES mao_accounts(id), last_read_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(conversation_id,account_id));
CREATE TABLE IF NOT EXISTS community_message_rate_limits (account_id TEXT PRIMARY KEY REFERENCES mao_accounts(id), window_started_at INTEGER NOT NULL, message_count INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_community_conversations_a ON community_conversations(participant_a,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_conversations_b ON community_conversations(participant_b,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_messages_feed ON community_messages(conversation_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_community_messages_sender ON community_messages(sender_account_id,created_at DESC);
`;