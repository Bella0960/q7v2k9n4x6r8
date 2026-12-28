import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { executeCloudTick } from '../worker/lib/cloud-role-executor.js';
import { applyMigrations } from '../worker/lib/migrations.js';
import { createStore } from '../worker/lib/store.js';

test('server claims a consented role task once and refuses generation after session revocation', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const exec = (sql, ...args) => db.prepare(sql).all(...args);
  const timestamp = Date.now();
  applyMigrations(exec, timestamp);
  const account = 'MAO-CLOUDROLE0001';
  exec(`INSERT INTO mao_accounts
    (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
    VALUES(?,'cloud-user','cloud-user','salt','hash','user','active',?,?,?)`, account, timestamp, timestamp, timestamp);
  exec(`INSERT INTO mao_account_sessions (id,account_id,token_hash,created_at,expires_at,last_used_at)
    VALUES('session',?,'token',?,?,?)`, account, timestamp, timestamp + 300000, timestamp);
  exec("INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at) VALUES('device','hash',?,?,?)",
    account, timestamp, timestamp);
  exec("INSERT INTO cloud_role_context VALUES (?,'role',1,2,'device','session','Fictional guide')", account);
  const enqueue = id => exec(`INSERT INTO activity_queue
    (id,device_id,character_id,scheduled_at,payload_json,created_at,updated_at)
    VALUES(?,'device','role',?,'{"contextVersion":2}',?,?)`, id, timestamp, timestamp, timestamp);

  let calls = 0;
  let time = timestamp;
  const dispatch = () => executeCloudTick({
    store: createStore(exec), now: () => time,
    config: { leaseMs: 60000, tickLimit: 4, retryBackoffMs: [1000] },
    policy: () => ({ autonomyAllowed: true, characterState: 'active' }),
    env: {
      // Relax round3 frequency defaults so this test isolates session
      // revocation, not the 24h cooldown / daily cap.
      MAO_CLOUD_GLOBAL_COOLDOWN_MS: '900000',
      MAO_CLOUD_ROLE_COOLDOWN_MS: '900000',
      MAO_CLOUD_DAILY_PER_ACCOUNT: '24',
      MAO_CLOUD_ROLE_EXECUTOR: 'true', MAO_CLOUD_ROLE_MODEL: '@cf/test-model',
      AI: { async run(_model, payload) {
        calls++;
        // Round3: description is assembled into a delimited context
        // block (prompt-injection guard), no longer sent bare.
        assert.match(payload.messages[1].content, /【角色简介】\nFictional guide/);
        assert.match(payload.messages[0].content, /send":false/);
        return { response: 'Good morning!' };
      } }
    }
  });
  enqueue('first');
  await Promise.all([dispatch(), dispatch()]);
  assert.equal(calls, 1);
  assert.equal(exec('SELECT count(*) AS n FROM outbound_messages')[0].n, 1);
  await dispatch();
  assert.equal(calls, 1);
  time += 16 * 60_000;
  exec("UPDATE mao_account_sessions SET expires_at=?,revoked_at=? WHERE id='session'", time + 1000, time);
  enqueue('second');
  await dispatch();
  assert.equal(calls, 1);
});
