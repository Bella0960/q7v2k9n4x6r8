/**
 * Local Workerd SQLite DO acceptance. Install Miniflare into an isolated prefix:
 * npm install --prefix /your/temp/prefix --no-save --no-package-lock miniflare@5.20261119.0-beta
 * MIGRATION_WORKERD_DEPS=/your/temp/prefix node --test tests/migration-inventory-workerd.runtime.mjs
 */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { MIGRATIONS } from '../worker/lib/migrations.js';

const prefix = process.env.MIGRATION_WORKERD_DEPS;
assert.ok(prefix, 'Set MIGRATION_WORKERD_DEPS to the isolated Miniflare installation prefix');
const require = createRequire(resolve(prefix, 'package.json'));
const { Miniflare } = require('miniflare');
const versions = MIGRATIONS.filter(({version})=>!['0023_creator_market','0024_creator_market_media'].includes(version)).map(({ version }) => version);
assert.equal(versions.length, 25); // 001-0027 excluding creator-market 0023/0024

const bundle = await build({
  bundle: true, write: false, format: 'esm', external: ['cloudflare:workers'],
  stdin: {
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    contents: `
      import { DurableObject } from 'cloudflare:workers';
      import { applyMigrations, runtimeMigrations, splitSql } from './worker/lib/migrations.js';
      export class MigrationFixture extends DurableObject {
        async fetch(request) {
          const { limit, mode, enabled, failAt, seed } = await request.json();
          const storage = this.ctx.storage;
          const sql = storage.sql;
          const rows = (statement, ...params) => {
            try { return sql.exec(statement, ...params).toArray(); }
            catch (error) { throw new Error(statement.slice(0, 160) + ': ' + error.message); }
          };
          const migrations = runtimeMigrations({
            MAO_IDENTITY_MODE: mode, MAO_SOCIAL_ENABLED: enabled
          }).slice(0, limit);
          const snapshot = () => ({
            ledger: rows('SELECT version, applied_at FROM schema_migrations ORDER BY version'),
            schema: rows("SELECT type, name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name"),
            devices: rows('SELECT id, label FROM devices ORDER BY id')
          });
          const faultStatement = splitSql(migrations.find(entry => entry.version === failAt)?.sql)[1];
          let injected = false;
          const exec = (statement, ...params) => {
            if (statement === faultStatement) {
              injected = true;
              rows('INSERT INTO isolated_fixture_missing_table VALUES (1)');
            }
            return rows(statement, ...params);
          };
          let applied;
          try {
            applied = applyMigrations(exec, seed ? 100 : 200,
              callback => storage.transactionSync(callback), migrations);
          } catch (error) {
            if (!injected || !String(error.message).includes('isolated_fixture_missing_table')) throw error;
            return Response.json({ failed: true, ...snapshot() });
          }
          if (seed) {
            rows('INSERT INTO devices (id, secret_hash, label, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)',
              'synthetic-device', 'fixture-only', 'keep', 100, 100);
          }
          return Response.json({ applied, ...snapshot() });
        }
      }
      export default {
        fetch(request, env) {
          return env.DB.getByName(new URL(request.url).pathname).fetch(request);
        }
      };
    `
  }
});

function verify(result, expected) {
  assert.deepEqual(result.ledger.map(row => row.version), expected);
}

test('production migration SQL in isolated Workerd SQLite Durable Objects', async t => {
  const state = await mkdtemp(join(tmpdir(), 'maomao-workerd-migrations-'));
  const workerName = 'migration-fixture';
  const start = () => new Miniflare({
    host: '127.0.0.1',
    enableDevRegistry: false,
    resourcePersistencePath: state,
    workers: [{
      config: {
        name: workerName,
        compatibilityDate: '2026-10-27',
        manifest: {
          mainModule: 'fixture.mjs',
          modules: { 'fixture.mjs': { type: 'esm', contents: bundle.outputFiles[0].text } }
        },
        env: { DB: { type: 'durable-object', worker: workerName, exportName: 'MigrationFixture' } },
        exports: { MigrationFixture: { type: 'durable-object', storage: 'sqlite' } }
      }
    }]
  });
  let runtime = start();
  t.after(async () => {
    await runtime?.dispose();
    await rm(state, { recursive: true, force: true });
  });
  async function run(id, options = {}) {
    const response = await runtime.dispatchFetch('http://migration.test/' + id, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: versions.length, enabled: 'true', ...options })
    });
    assert.equal(response.status, 200, response.ok ? undefined : await response.text());
    return response.json();
  }

  await t.test('empty database, repeated invocation and persisted runtime restart', async () => {
    const first = await run('fresh', { seed: true });
    assert.deepEqual(first.applied, versions);
    verify(first, versions);
    for (const restart of [false, true]) {
      if (restart) {
        await runtime?.dispose();
        runtime = start();
      }
      const again = await run('fresh');
      assert.deepEqual(again.applied, []);
      assert.deepEqual(again.ledger, first.ledger);
      assert.deepEqual(again.schema, first.schema);
      assert.deepEqual(again.devices, first.devices);
      verify(again, versions);
    }
  });

  for (const limit of [4, 16, 20]) {
    await t.test('historical database at ' + limit + ' appends only pending versions', async () => {
      const old = await run('historical-' + limit, { limit, seed: true });
      verify(old, versions.slice(0, limit));
      const upgraded = await run('historical-' + limit);
      assert.deepEqual(upgraded.applied, versions.slice(limit));
      assert.deepEqual(upgraded.ledger.slice(0, limit), old.ledger);
      assert.deepEqual(upgraded.devices, old.devices);
      verify(upgraded, versions);
    });
  }

  for (const [id, options] of [
    ['delegated', { mode: 'delegated_preview' }],
    ['disabled', { enabled: 'false' }]
  ]) {
    await t.test(id + ' never creates social schema', async () => {
      const result = await run(id, options);
      // Delegated/disabled filter removes only the 0018/0019 social block
      // (19 out of 21 versions remain — 0017 email-verification and 0020/0021
      // cloud-role consent metadata are non-social so they still land).
      const expected = versions.filter(v => !/^(0018_mao_social|0019_mao_social_push_consent)/.test(v));
      assert.deepEqual(result.applied, expected);
      assert.ok(result.schema.every(row => !row.name.includes('mao_social')));
      verify(result, expected);
    });
  }

  for (const [id, limit, failAt] of [
    ['account', 11, versions[11]],
    ['social', 17, versions[17]]
  ]) {
    await t.test(id + ' transaction rolls back and replays from the original checkpoint', async () => {
      const old = await run(id, { limit, seed: true });
      const failed = await run(id, { failAt });
      assert.equal(failed.failed, true);
      assert.deepEqual(failed.ledger, old.ledger);
      assert.deepEqual(failed.schema, old.schema);
      assert.deepEqual(failed.devices, old.devices);
      const replay = await run(id);
      assert.deepEqual(replay.applied, versions.slice(limit));
      assert.deepEqual(replay.ledger.slice(0, limit), old.ledger);
      assert.deepEqual(replay.devices, old.devices);
      verify(replay, versions);
    });
  }
  await t.test('read-only integrity and foreign key checks on Workerd database files', async () => {
    await runtime.dispose();
    runtime = null;
    // The Workerd SQL interface rejects PRAGMA integrity_check. Inspect only
    // these local Workerd-created SQLite files after the runtime releases them.
    const files = (await readdir(state, { recursive: true }))
      .filter(file => file.endsWith('.sqlite'));
    let checked = 0;
    for (const file of files) {
      const db = new DatabaseSync(join(state, file), { readOnly: true });
      try {
        if (!db.prepare("SELECT name FROM sqlite_schema WHERE name = 'schema_migrations'").get()) continue;
        assert.deepEqual(db.prepare('PRAGMA integrity_check').all().map(Object.values).flat(), ['ok']);
        assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
        checked++;
      } finally {
        db.close();
      }
    }
    assert.equal(checked, 8, 'all eight migrated DO databases must be checked');
  });
});
