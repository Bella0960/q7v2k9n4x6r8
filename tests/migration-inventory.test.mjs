import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { MIGRATIONS, applyMigrations, splitSql, runtimeMigrations } from '../worker/lib/migrations.js';

// B01-04 数据库迁移唯一清单：真实 SQL + 内存 SQLite，全部合成数据。
// 本轮不对真实数据库执行迁移；真实部署库的只读盘点因当前环境无法访问
// preview.mao520.com 记录为 NOT VERIFIED，由后续窗口补齐。

const migrationsSource = readFileSync(new URL('../worker/lib/migrations.js', import.meta.url), 'utf8');

/** 真实 node:sqlite 适配器，与 Durable Object SQLite 的 exec(sql, ...params) 语义一致。 */
function createExec(db) {
  return (sql, ...params) => {
    const statement = db.prepare(sql);
    if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) return statement.all(...params).map(row => ({ ...row }));
    statement.run(...params);
    return [];
  };
}

function appliedVersions(exec) {
  return exec('SELECT version FROM schema_migrations ORDER BY rowid').map(row => row.version);
}

function userTables(exec) {
  return exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .map(row => row.name);
}

test('迁移清单是唯一、有序、未重编号的单一事实来源', () => {
  // 唯一清单快照：任何重命名、重编号、重复或删除都会让此测试失败，
  // 新迁移只能追加在末尾。
  assert.deepEqual(MIGRATIONS.map(m => m.version), [
    '0001_init',
    '0002_autonomy_metadata',
    '0003_device_pairing',
    '0004_character_context_version',
    '0005_push_delivery_retries',
    '0006_outbound_inbox_index',
    '0007_activity_dedupe',
    '0008_context_source_device',
    '0009_activity_result_staging',
    '0010_outbound_lifecycle_receipts',
    '0011_outbound_device_receipts',
    '0012_mao_accounts',
    '0013_mao_account_restore_state',
    '0014_mao_admin_directory_indexes',
    '0015_mao_account_audit_cursor',
    '0016_mao_global_audit_cursor',
    '0017_mao_email_verification',
    '0018_mao_social_encrypted',
    '0019_mao_social_push_consent',
    '0020_cloud_role_context', '0021_cloud_role_daily_policy', '0022_foreign_voice_license', '0023_creator_market','0024_creator_market_media', '0025_role_social', '0026_account_session_hardening', '0027_account_grant'
  ]);
  const versions = new Set(MIGRATIONS.map(m => m.version));
  assert.equal(versions.size, MIGRATIONS.length, 'migration versions must be unique');
  for (const migration of MIGRATIONS) {
    assert.match(migration.version, /^\d{4}_[a-z0-9_]+$/, 'semantic version format: ' + migration.version);
    assert.equal(typeof migration.sql, 'string');
    assert.ok(migration.sql.trim().length > 0, 'migration SQL must not be empty: ' + migration.version);
  }
  // migrations.js 逐条导入真实迁移文件；导入文件集合必须与 MIGRATIONS 一一对应
  // （导入语句顺序与数组顺序允许不同，以数组顺序为唯一执行顺序）。
  const imports = [...migrationsSource.matchAll(/from '\.\.\/migrations\/(\d{4}_[a-z0-9_]+)\.js'/g)].map(m => m[1]);
  assert.equal(imports.length, MIGRATIONS.length, 'every migration file is imported exactly once');
  assert.equal(new Set(imports).size, imports.length, 'no migration file is imported twice');
  assert.deepEqual([...imports].sort(), [...MIGRATIONS.map(m => m.version)].sort(),
    'imported migration files match the unique inventory');
});

test('运行时迁移门禁按环境正确裁剪，不猜归属', () => {
  const localSocial = runtimeMigrations({ MAO_IDENTITY_MODE: 'local', MAO_SOCIAL_ENABLED: 'true' });
  assert.equal(localSocial.length, MIGRATIONS.length-2, 'local social runtime keeps the full chain');
  const delegated = runtimeMigrations({ MAO_IDENTITY_MODE: 'delegated_preview', MAO_SOCIAL_ENABLED: 'true' });
  assert.deepEqual(delegated.map(m => m.version),
    MIGRATIONS.filter(m => !/^(0018_mao_social|0019_mao_social_push_consent|0023_creator_market|0024_creator_market_media)/.test(m.version)).map(m => m.version),
    'delegated preview never initializes the social schema');
  assert.deepEqual(runtimeMigrations({ MAO_IDENTITY_MODE: 'local', MAO_SOCIAL_ENABLED: 'false' }).map(m => m.version),
    delegated.map(m => m.version), 'social disabled behaves like delegated for the social block');
});

test('空库一次性迁移到最新版本，版本账本与清单完全一致', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    assert.deepEqual(applyMigrations(exec, 1), MIGRATIONS.map(m => m.version));
    assert.deepEqual(appliedVersions(exec), MIGRATIONS.map(m => m.version),
      'the recovery ledger must match the inventory exactly');
    assert.equal(exec('PRAGMA integrity_check')[0].integrity_check, 'ok');
    assert.deepEqual(exec('PRAGMA foreign_key_check'), []);
    // 重复执行无破坏：不新增行、不新增表、不改账本。
    const beforeTables = userTables(exec);
    const beforeLedger = appliedVersions(exec);
    assert.deepEqual(applyMigrations(exec, 2), []);
    assert.deepEqual(userTables(exec), beforeTables);
    assert.deepEqual(appliedVersions(exec), beforeLedger);
    assert.equal(exec('PRAGMA integrity_check')[0].integrity_check, 'ok');
  } finally {
    db.close();
  }
});

test('仅含上下文时代的旧库（0001-0004）升级不重复执行、不重建既有表', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    const contextEra = MIGRATIONS.slice(0, 4);
    applyMigrations(exec, 1, null, contextEra);
    const ledgerBefore = appliedVersions(exec);
    const tablesBefore = userTables(exec);
    assert.deepEqual(applyMigrations(exec, 2), MIGRATIONS.slice(4).map(m => m.version),
      'an old context-era database only receives the later additions');
    assert.deepEqual(appliedVersions(exec).slice(0, ledgerBefore.length), ledgerBefore,
      'already applied versions keep their original ledger rows');
    for (const table of tablesBefore) {
      assert.ok(userTables(exec).includes(table), 'existing table preserved: ' + table);
    }
    assert.deepEqual(appliedVersions(exec), MIGRATIONS.map(m => m.version));
  } finally {
    db.close();
  }
});

test('0016 旧库只补 0017-0021 迁移，保持与既有实现相同的升级路径', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    applyMigrations(exec, 1, null, MIGRATIONS.slice(0, 16));
    const ledgerBefore = appliedVersions(exec);
    assert.deepEqual(applyMigrations(exec, 2),
      ['0017_mao_email_verification', '0018_mao_social_encrypted', '0019_mao_social_push_consent', '0020_cloud_role_context', '0021_cloud_role_daily_policy', '0022_foreign_voice_license', '0023_creator_market', '0024_creator_market_media', '0025_role_social', '0026_account_session_hardening', '0027_account_grant']);
    assert.deepEqual(appliedVersions(exec).slice(0, ledgerBefore.length), ledgerBefore);
    assert.deepEqual(appliedVersions(exec), MIGRATIONS.map(m => m.version));
    assert.equal(exec("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='mao_social_messages'")[0].n, 1);
  } finally {
    db.close();
  }
});

test('非社交迁移中途失败时整体回滚，恢复点账本不出现半迁移版本', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    // 先迁移到 0012 之前，再注入 0012 内部的 DDL 失败。
    applyMigrations(exec, 1, null, MIGRATIONS.slice(0, 11));
    const ledgerBefore = appliedVersions(exec);
    const tablesBefore = userTables(exec);
    let injected = 0;
    const failingExec = (sql, ...params) => {
      const normalized = String(sql).replace(/\s+/g, ' ');
      if (/CREATE TABLE( IF NOT EXISTS)? mao_accounts\b/i.test(normalized) && injected === 0) {
        injected += 1;
        throw new Error('synthetic 0012 interruption');
      }
      return exec(sql, ...params);
    };
    assert.throws(() => applyMigrations(failingExec, 2), /synthetic 0012 interruption/);
    assert.equal(injected, 1, 'the failing statement runs exactly once');
    assert.deepEqual(appliedVersions(failingExec), ledgerBefore,
      'a failed migration leaves no ledger row behind');
    assert.deepEqual(userTables(failingExec), tablesBefore,
      'a failed migration leaves no partial tables');
    assert.ok(!userTables(failingExec).includes('mao_accounts'), 'mao_accounts must not exist yet');
    // 修复后重放：同一份清单从恢复点继续，成功且账本完整。
    assert.deepEqual(applyMigrations(exec, 3), MIGRATIONS.slice(11).map(m => m.version));
    assert.deepEqual(appliedVersions(exec), MIGRATIONS.map(m => m.version));
    assert.equal(exec('PRAGMA integrity_check')[0].integrity_check, 'ok');
  } finally {
    db.close();
  }
});

test('部分失败的社交组保持二连迁移的整体回滚语义', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    // 先应用到 0017 (email_verification, non-social)，让它在 ledger 里。
    applyMigrations(exec, 1, null, MIGRATIONS.slice(0, 17));
    const ledgerBefore = appliedVersions(exec);
    let injected = 0;
    const failingExec = (sql, ...params) => {
      const normalized = String(sql).replace(/\s+/g, ' ');
      // 0018_mao_social_encrypted includes mao_social_e2ee_keys/media tables.
      if (/CREATE TABLE( IF NOT EXISTS)? mao_social_e2ee_/i.test(normalized) && injected === 0) {
        injected += 1;
        throw new Error('synthetic social interruption');
      }
      return exec(sql, ...params);
    };
    assert.throws(() => applyMigrations(failingExec, 2), /synthetic social interruption/);
    // 0017 was applied above; only 0018/0019 (social group) must roll back.
    assert.deepEqual(appliedVersions(failingExec), ledgerBefore,
      'a failed social group leaves none of 0018/0019 applied');
    assert.ok(!userTables(failingExec).includes('mao_social_messages'),
      '0018 tables must roll back with the failed group');
    // 恢复后重放：social 二连 + 0020_cloud_role_context。
    assert.deepEqual(applyMigrations(exec, 3),
      ['0018_mao_social_encrypted', '0019_mao_social_push_consent', '0020_cloud_role_context', '0021_cloud_role_daily_policy', '0022_foreign_voice_license', '0023_creator_market', '0024_creator_market_media', '0025_role_social', '0026_account_session_hardening', '0027_account_grant']);
    assert.deepEqual(appliedVersions(exec), MIGRATIONS.map(m => m.version));
  } finally {
    db.close();
  }
});

test('恢复点校验：账本行数、版本与实际 schema 一致，无幽灵版本', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    applyMigrations(exec, 1, null, MIGRATIONS.slice(0, 12));
    // 模拟一个幽灵版本（手工插入账本但没有对应 schema），恢复点校验必须能发现。
    exec("INSERT INTO schema_migrations (version, applied_at) VALUES ('9999_ghost', 1)");
    const ledger = appliedVersions(exec);
    assert.ok(ledger.includes('9999_ghost'), 'fixture ghost row exists');
    const known = new Set(MIGRATIONS.map(m => m.version));
    const ghosts = ledger.filter(version => !known.has(version));
    assert.deepEqual(ghosts, ['9999_ghost'],
      'the recovery-point check identifies ledger rows outside the unique inventory');
    // 每个已登记版本对应的代表性表必须真实存在。
    const requiredTables = {
      '0001_init': 'devices',
      '0012_mao_accounts': 'mao_accounts',
      '0013_mao_account_restore_state': 'mao_account_restore_state'
    };
    const tables = userTables(exec);
    for (const [version, table] of Object.entries(requiredTables)) {
      if (ledger.includes(version)) {
        assert.ok(tables.includes(table), version + ' ledger row requires table ' + table);
      }
    }
    assert.ok(!tables.includes('mao_social_messages'),
      'a pre-social database must not contain social tables');
    // 清除幽灵行后重新应用剩余迁移，账本恢复与清单一致。
    exec("DELETE FROM schema_migrations WHERE version = '9999_ghost'");
    assert.deepEqual(applyMigrations(exec, 2), MIGRATIONS.slice(12).map(m => m.version));
    assert.deepEqual(appliedVersions(exec), MIGRATIONS.map(m => m.version));
  } finally {
    db.close();
  }
});

/* ---- R50 A3 补充差分：旧库业务数据保留、社交组尾部失败、门禁裁剪路径真实执行 ---- */

test('上下文旧库（0001-0004）带业务数据行升级：既有行逐字段保留、账本原序追加', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    applyMigrations(exec, 1, null, MIGRATIONS.slice(0, 4));
    // 合成上下文时代业务数据（不含任何真实用户数据）。
    exec("INSERT INTO devices (id, secret_hash, label, platform, user_agent, ip_hash, created_at, last_seen_at) VALUES ('dev-synth-1', 'hash-synth-1', '合成设备A', 'android', 'ua-synth', 'ip-synth', 1000, 1100)");
    exec("INSERT INTO devices (id, secret_hash, label, platform, user_agent, ip_hash, created_at, last_seen_at, revoked_at) VALUES ('dev-synth-2', 'hash-synth-2', '已撤销设备', 'ios', 'ua-synth-2', 'ip-synth-2', 1200, 1300, 1400)");
    exec("INSERT INTO character_context_versions (user_id, character_id, version, updated_at) VALUES ('MAO-SYNTHUSER01', 'char-synth-a', 7, 1500)");
    const deviceCols = 'id, secret_hash, label, platform, user_agent, ip_hash, created_at, last_seen_at, revoked_at, user_id';
    const devicesBefore = exec(`SELECT ${deviceCols} FROM devices ORDER BY id`);
    const versionsBefore = exec('SELECT user_id, character_id, version, updated_at FROM character_context_versions ORDER BY user_id, character_id');
    assert.equal(devicesBefore.length, 2);
    assert.equal(versionsBefore.length, 1);
    // 升级到 0019：后续迁移不得改写既有行，也不得重建既有表。
    assert.deepEqual(applyMigrations(exec, 2), MIGRATIONS.slice(4).map(m => m.version));
    assert.deepEqual(exec(`SELECT ${deviceCols} FROM devices ORDER BY id`), devicesBefore,
      'device rows must survive the 0005-0019 upgrade with identical original fields');
    assert.deepEqual(exec('SELECT user_id, character_id, version, updated_at FROM character_context_versions ORDER BY user_id, character_id'), versionsBefore,
      'context version rows must survive the 0005-0019 upgrade with identical original fields');
    // 新增列必须是可空加列：旧行的新列取 null，不得有默认值回填或改写。
    assert.equal(exec("SELECT updated_by_device_id FROM character_context_versions WHERE user_id = 'MAO-SYNTHUSER01' AND character_id = 'char-synth-a'")[0].updated_by_device_id, null,
      'added columns stay NULL for pre-existing rows (additive schema change only)');
    assert.deepEqual(appliedVersions(exec), MIGRATIONS.map(m => m.version));
    assert.equal(exec('PRAGMA integrity_check')[0].integrity_check, 'ok');
    assert.deepEqual(exec('PRAGMA foreign_key_check'), []);
  } finally {
    db.close();
  }
});

test('社交二连最后一个成员失败时整组回滚：0018 不得残留', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    // 0017_mao_email_verification is non-social; apply it separately first.
    applyMigrations(exec, 1, null, MIGRATIONS.slice(0, 17));
    const ledgerBefore = appliedVersions(exec);
    let injected = 0;
    const failingExec = (sql, ...params) => {
      const normalized = String(sql).replace(/\s+/g, ' ');
      if (/CREATE TABLE( IF NOT EXISTS)? mao_social_push_consent\b/i.test(normalized) && injected === 0) {
        injected += 1;
        throw new Error('synthetic 0019 tail interruption');
      }
      return exec(sql, ...params);
    };
    assert.throws(() => applyMigrations(failingExec, 2), /synthetic 0019 tail interruption/);
    assert.equal(injected, 1, 'the failing statement runs exactly once');
    // 0017 (email_verification) was already applied above; only the social group
    // 0018/0019 should be absent from the ledger.
    assert.deepEqual(appliedVersions(failingExec), ledgerBefore,
      'a failed 0019 leaves none of 0018/0019 in the ledger');
    assert.ok(!userTables(failingExec).includes('mao_social_messages'),
      '0018 tables must roll back when the group tail fails');
    assert.ok(!userTables(failingExec).includes('mao_social_push_consent'),
      'the failed 0019 table must not exist');
    // 恢复后重放：social 二组一次性补齐。email_verification 已在 ledger。
    assert.deepEqual(applyMigrations(exec, 3),
      ['0018_mao_social_encrypted', '0019_mao_social_push_consent', '0020_cloud_role_context', '0021_cloud_role_daily_policy', '0022_foreign_voice_license', '0023_creator_market', '0024_creator_market_media', '0025_role_social', '0026_account_session_hardening', '0027_account_grant']);
    assert.deepEqual(appliedVersions(exec), MIGRATIONS.map(m => m.version));
    assert.equal(exec('PRAGMA integrity_check')[0].integrity_check, 'ok');
  } finally {
    db.close();
  }
});

test('delegated 门禁裁剪集在空库真实执行：与生产委托路径一致且幂等', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    const trimmed = runtimeMigrations({ MAO_IDENTITY_MODE: 'delegated_preview', MAO_SOCIAL_ENABLED: 'true' });
    // #624: 0018_mao_social_encrypted + 0019_mao_social_push_consent are filtered.
    // 0017_mao_email_verification and 0020_cloud_role_context stay non-social.
    assert.equal(trimmed.length, 23, 'delegated runtime keeps exactly the non-social chain');
    assert.deepEqual(applyMigrations(exec, 1, null, trimmed), trimmed.map(m => m.version));
    assert.deepEqual(appliedVersions(exec), trimmed.map(m => m.version),
      'the delegated ledger must match the trimmed inventory exactly');
    assert.ok(!userTables(exec).includes('mao_social_messages'),
      'trimmed runtime must not create social tables');
    assert.ok(userTables(exec).includes('cloud_role_daily_policy'),'daily consent metadata is part of non-social runtime');assert.ok(userTables(exec).includes('foreign_voice_license'),'foreign model consent is non-social and account-scoped');
    assert.ok(userTables(exec).includes('mao_accounts'),
      'delegated runtime still provisions the account tables');
    assert.equal(exec('PRAGMA integrity_check')[0].integrity_check, 'ok');
    assert.deepEqual(exec('PRAGMA foreign_key_check'), []);
    assert.deepEqual(applyMigrations(exec, 2, null, trimmed), [], 're-run is a no-op');
    assert.deepEqual(appliedVersions(exec), trimmed.map(m => m.version));
  } finally {
    db.close();
  }
});

test('0020 existing role consent survives upgrade; daily scheduling remains opt-in and empty',()=>{
  const db=new DatabaseSync(':memory:');try{
    const exec=createExec(db);applyMigrations(exec,1,null,MIGRATIONS.slice(0,20));
    exec("INSERT INTO cloud_role_context VALUES('MAO-ABCDEFGHIJKL','role',3,5,'device','session','Existing fictional role')");
    const existing=exec('SELECT * FROM cloud_role_context');
    assert.deepEqual(applyMigrations(exec,2),['0021_cloud_role_daily_policy', '0022_foreign_voice_license', '0023_creator_market', '0024_creator_market_media', '0025_role_social', '0026_account_session_hardening', '0027_account_grant']);
    assert.deepEqual(exec('SELECT * FROM cloud_role_context'),existing);
    assert.equal(exec('SELECT count(*) n FROM cloud_role_daily_policy')[0].n,0);assert.equal(exec('SELECT count(*) n FROM foreign_voice_license')[0].n,0);
    assert.deepEqual(applyMigrations(exec,3),[]);
  }finally{db.close();}
});

test('0025 adds empty per-role social consent without changing the 0024 ledger or existing role policy', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const exec = createExec(db);
    const previous = MIGRATIONS.slice(0, 24);
    applyMigrations(exec, 100, null, previous);
    exec("INSERT INTO cloud_role_context VALUES('MAO-ABCDEFGHIJKL','role',3,5,'device','session','Existing fictional role')");
    exec("INSERT INTO cloud_role_daily_policy VALUES ('MAO-ABCDEFGHIJKL','role',3,800,NULL)");
    const ledger = appliedVersions(exec);
    const context = exec('SELECT * FROM cloud_role_context');
    const policy = exec('SELECT * FROM cloud_role_daily_policy');
    assert.deepEqual(applyMigrations(exec, 200), ['0025_role_social', '0026_account_session_hardening', '0027_account_grant']);
    assert.deepEqual(appliedVersions(exec), [...ledger, '0025_role_social', '0026_account_session_hardening', '0027_account_grant']);
    assert.deepEqual(exec('SELECT * FROM cloud_role_context'), context);
    assert.deepEqual(exec('SELECT * FROM cloud_role_daily_policy'), policy);
    assert.deepEqual(exec('SELECT * FROM role_social_consent'), []);
    exec("INSERT INTO role_social_consent(account_id,character_id,revision,posts,comments) VALUES ('MAO-ABCDEFGHIJKL','role',3,1,0)");
    exec("INSERT INTO role_social_consent(account_id,character_id,revision,posts,comments) VALUES ('MAO-123456789ABC','role',3,0,1)");
    assert.equal(exec("SELECT posts FROM role_social_consent WHERE account_id='MAO-ABCDEFGHIJKL' AND character_id='role'")[0].posts, 1);
    assert.equal(exec("SELECT posts FROM role_social_consent WHERE account_id='MAO-123456789ABC' AND character_id='role'")[0].posts, 0);
    assert.deepEqual(applyMigrations(exec, 300), []);
    assert.equal(exec('PRAGMA integrity_check')[0].integrity_check, 'ok');
    assert.deepEqual(exec('PRAGMA foreign_key_check'), []);
  } finally { db.close(); }
});
