import {VERSION as ROLE_SOCIAL, SQL as ROLE_SOCIAL_SQL} from '../migrations/0025_role_social.js';
import { VERSION as GRANT_VERSION, SQL as GRANT_SQL } from '../migrations/0027_account_grant.js';
import { VERSION as ACCOUNT_SESSION_HARDENING_VERSION, SQL as ACCOUNT_SESSION_HARDENING_SQL } from '../migrations/0026_account_session_hardening.js';
import { VERSION as CREATOR_MARKET_MEDIA_VERSION, SQL as CREATOR_MARKET_MEDIA_SQL } from '../migrations/0024_creator_market_media.js';
import { VERSION as CREATOR_MARKET_VERSION, SQL as CREATOR_MARKET_SQL } from '../migrations/0023_creator_market.js';
import { VERSION as FOREIGN_VOICE_LICENSE_VERSION, SQL as FOREIGN_VOICE_LICENSE_SQL } from '../migrations/0022_foreign_voice_license.js';
import { VERSION as DAILY_POLICY_VERSION, SQL as DAILY_POLICY_SQL } from '../migrations/0021_cloud_role_daily_policy.js';
import { VERSION as CLOUD_VERSION, SQL as CLOUD_SQL } from '../migrations/0020_cloud_role_context.js';
import { VERSION as SOCIAL_PUSH_VERSION, SQL as SOCIAL_PUSH_SQL } from '../migrations/0019_mao_social_push_consent.js';
import { VERSION as SOCIAL_VERSION, SQL as SOCIAL_SQL } from '../migrations/0018_mao_social_encrypted.js';
import { SQL as INIT_SQL, VERSION as INIT_VERSION } from '../migrations/0001_init.js';
import { SQL as AUTONOMY_SQL, VERSION as AUTONOMY_VERSION } from '../migrations/0002_autonomy_metadata.js';
import { SQL as DEVICE_PAIRING_SQL, VERSION as DEVICE_PAIRING_VERSION } from '../migrations/0003_device_pairing.js';
import { SQL as CONTEXT_VERSION_SQL, VERSION as CONTEXT_VERSION_VERSION } from '../migrations/0004_character_context_version.js';
import { SQL as PUSH_DELIVERY_RETRIES_SQL, VERSION as PUSH_DELIVERY_RETRIES_VERSION } from '../migrations/0005_push_delivery_retries.js';
import { SQL as ACTIVITY_DEDUPE_SQL, VERSION as ACTIVITY_DEDUPE_VERSION } from '../migrations/0007_activity_dedupe.js';
import { SQL as CONTEXT_SOURCE_DEVICE_SQL, VERSION as CONTEXT_SOURCE_DEVICE_VERSION } from '../migrations/0008_context_source_device.js';
import { SQL as ACTIVITY_RESULT_STAGING_SQL, VERSION as ACTIVITY_RESULT_STAGING_VERSION } from '../migrations/0009_activity_result_staging.js';
import { SQL as OUTBOUND_LIFECYCLE_SQL, VERSION as OUTBOUND_LIFECYCLE_VERSION } from '../migrations/0010_outbound_lifecycle_receipts.js';
import { SQL as OUTBOUND_DEVICE_RECEIPTS_SQL, VERSION as OUTBOUND_DEVICE_RECEIPTS_VERSION } from '../migrations/0011_outbound_device_receipts.js';
import { SQL as MAO_ACCOUNTS_SQL, VERSION as MAO_ACCOUNTS_VERSION } from '../migrations/0012_mao_accounts.js';
import { SQL as MAO_ACCOUNT_RESTORE_STATE_SQL, VERSION as MAO_ACCOUNT_RESTORE_STATE_VERSION } from '../migrations/0013_mao_account_restore_state.js';
import { SQL as MAO_ADMIN_DIRECTORY_INDEXES_SQL, VERSION as MAO_ADMIN_DIRECTORY_INDEXES_VERSION } from '../migrations/0014_mao_admin_directory_indexes.js';
import { SQL as MAO_ACCOUNT_AUDIT_CURSOR_SQL, VERSION as MAO_ACCOUNT_AUDIT_CURSOR_VERSION } from '../migrations/0015_mao_account_audit_cursor.js';
import { SQL as MAO_GLOBAL_AUDIT_CURSOR_SQL, VERSION as MAO_GLOBAL_AUDIT_CURSOR_VERSION } from '../migrations/0016_mao_global_audit_cursor.js';
import { SQL as MAO_EMAIL_VERIFICATION_SQL, VERSION as MAO_EMAIL_VERIFICATION_VERSION } from '../migrations/0017_mao_email_verification.js';
import { SQL as OUTBOUND_INBOX_SQL, VERSION as OUTBOUND_INBOX_VERSION } from '../migrations/0006_outbound_inbox_index.js';

/**
 * 版本化迁移。exec(sql, ...params) 与存储层（Durable Object SQLite）保持同一签名，
 * 测试里注入 node:sqlite 适配器即可跑真实 SQL。
 */
export const MIGRATIONS = [
  { version: INIT_VERSION, sql: INIT_SQL },
  { version: AUTONOMY_VERSION, sql: AUTONOMY_SQL },
  { version: DEVICE_PAIRING_VERSION, sql: DEVICE_PAIRING_SQL },
  { version: CONTEXT_VERSION_VERSION, sql: CONTEXT_VERSION_SQL },
  { version: PUSH_DELIVERY_RETRIES_VERSION, sql: PUSH_DELIVERY_RETRIES_SQL },
  { version: OUTBOUND_INBOX_VERSION, sql: OUTBOUND_INBOX_SQL },
  { version: ACTIVITY_DEDUPE_VERSION, sql: ACTIVITY_DEDUPE_SQL },
  { version: CONTEXT_SOURCE_DEVICE_VERSION, sql: CONTEXT_SOURCE_DEVICE_SQL },
  { version: ACTIVITY_RESULT_STAGING_VERSION, sql: ACTIVITY_RESULT_STAGING_SQL },
  { version: OUTBOUND_LIFECYCLE_VERSION, sql: OUTBOUND_LIFECYCLE_SQL },
  { version: OUTBOUND_DEVICE_RECEIPTS_VERSION, sql: OUTBOUND_DEVICE_RECEIPTS_SQL },
  { version: MAO_ACCOUNTS_VERSION, sql: MAO_ACCOUNTS_SQL },
  { version: MAO_ACCOUNT_RESTORE_STATE_VERSION, sql: MAO_ACCOUNT_RESTORE_STATE_SQL },
  { version: MAO_ADMIN_DIRECTORY_INDEXES_VERSION, sql: MAO_ADMIN_DIRECTORY_INDEXES_SQL },
  { version: MAO_ACCOUNT_AUDIT_CURSOR_VERSION, sql: MAO_ACCOUNT_AUDIT_CURSOR_SQL },
  { version: MAO_GLOBAL_AUDIT_CURSOR_VERSION, sql: MAO_GLOBAL_AUDIT_CURSOR_SQL },
  { version: MAO_EMAIL_VERIFICATION_VERSION, sql: MAO_EMAIL_VERIFICATION_SQL },
  { version: SOCIAL_VERSION, sql: SOCIAL_SQL },
  { version: SOCIAL_PUSH_VERSION, sql: SOCIAL_PUSH_SQL },
  { version: CLOUD_VERSION, sql: CLOUD_SQL },
  { version: DAILY_POLICY_VERSION, sql: DAILY_POLICY_SQL },
  { version: FOREIGN_VOICE_LICENSE_VERSION, sql: FOREIGN_VOICE_LICENSE_SQL },
  { version: CREATOR_MARKET_VERSION, sql: CREATOR_MARKET_SQL },
  { version: CREATOR_MARKET_MEDIA_VERSION, sql: CREATOR_MARKET_MEDIA_SQL },
  { version: ROLE_SOCIAL, sql: ROLE_SOCIAL_SQL },
  { version: ACCOUNT_SESSION_HARDENING_VERSION, sql: ACCOUNT_SESSION_HARDENING_SQL },
  { version: GRANT_VERSION, sql: GRANT_SQL }
];

/** 以单引号感知的方式拆分多条语句，避免把字符串里的分号切坏。 */
export function splitSql(sql) {
  const statements = [];
  let buffer = '';
  let inString = false;
  for (const char of String(sql || '')) {
    if (char === "'") inString = !inString;
    if (char === ';' && !inString) {
      const statement = buffer.trim();
      if (statement) statements.push(statement);
      buffer = '';
      continue;
    }
    buffer += char;
  }
  const tail = buffer.trim();
  if (tail) statements.push(tail);
  return statements;
}

// Gateway and non-opt-in runtime must never initialize the social schema.
// #624 social migrations share 0018/0019 version namespace with pr-621; the
// 0017 slot was repurposed for email verification (not social).
export function runtimeMigrations(env = {}) {
  const social = env.MAO_IDENTITY_MODE !== 'delegated_preview' && env.MAO_SOCIAL_ENABLED === 'true';
  // 0018_mao_social_encrypted, 0019_mao_social_push_consent form the social block.
  // 0017_mao_email_verification and 0020_cloud_role_context are always included.
  const socialVersions = /^(0018_mao_social|0019_mao_social_push_consent)/;
  const market = env.MAO_IDENTITY_MODE === 'delegated_preview' && env.MAO_QA_CREATOR_MARKET_ENABLED === 'true' && env.MAO_IDENTITY_AUTHORITY_MODE === 'existing_worker' && env.MAO_QA_AUTHORITY_WORKER === 'maomao-identity-core' && /^MAO-[A-Z0-9]{12,24}$/.test(String(env.MAO_EXPECTED_FOUNDER_ID || ''));
  return MIGRATIONS.filter(m => (social || !socialVersions.test(m.version)) && (market || ![CREATOR_MARKET_VERSION,CREATOR_MARKET_MEDIA_VERSION].includes(m.version)));
}

export function applyMigrations(exec, now = Date.now(), transaction = null, migrations = MIGRATIONS) {
  exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const rows = exec('SELECT version FROM schema_migrations');
  const applied = new Set(rows.map(row => String(row.version)));
  const results = [];
  const runTransaction = typeof transaction === 'function'
    ? transaction
    : callback => {
        exec('BEGIN IMMEDIATE');
        try {
          const result = callback();
          exec('COMMIT');
          return result;
        } catch (error) {
          try { exec('ROLLBACK'); } catch (rollbackError) {}
          throw error;
        }
      };

  // Social migrations 0018/0019 are an atomic release unit; do not leave a
  // partially enabled schema if a later DDL or version write fails.
  const pending = migrations.filter(migration => !applied.has(migration.version));
  const isSocial = migration => /^(0018_mao_social|0019_mao_social_push_consent)/.test(migration.version);
  for (let index = 0; index < pending.length;) {
    const group = [pending[index++]];
    if (isSocial(group[0])) {
      while (index < pending.length && isSocial(pending[index])) group.push(pending[index++]);
    }
    runTransaction(() => {
      for (const migration of group) {
        for (const statement of splitSql(migration.sql)) exec(statement);
        exec('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', migration.version, now);
      }
    });
    results.push(...group.map(migration => migration.version));
  }
  return results;
}
