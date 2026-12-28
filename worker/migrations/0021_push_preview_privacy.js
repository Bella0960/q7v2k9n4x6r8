export const VERSION = '0021_push_preview_privacy';
export const SQL = `
-- Batch 5: lock-screen preview privacy + notification display name.
-- Additive only: no existing table is altered, so older Workers keep working
-- and rollback is "ignore these two tables".
CREATE TABLE IF NOT EXISTS push_notification_preferences (
  account_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  preview_mode TEXT NOT NULL DEFAULT 'full'
    CHECK (preview_mode IN ('full', 'name_only', 'generic')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, device_id)
);

-- Display name the user explicitly consented to upload for notification
-- titles, kept apart from cloud_role_context so disabling cloud generation
-- can delete it without touching the context row shape.
CREATE TABLE IF NOT EXISTS cloud_role_notification_names (
  account_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  character_name TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, character_id)
);
`;
