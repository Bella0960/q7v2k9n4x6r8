// Muse Round 3 P1 channel lifecycle, exercised against the existing gated executor.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { dispatchPendingOutboundPushes } from '../worker/lib/app.js';
import { applyMigrations } from '../worker/lib/migrations.js';
import { createStore } from '../worker/lib/store.js';
const HOUR = 60 * 60 * 1000;
/* ---------- channel lifecycle ---------- */

async function vapidEnv() {
  const signer = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const receiver = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const b64 = data => Buffer.from(data).toString('base64url');
  return {
    env: {
      VAPID_PUBLIC_KEY: b64(await crypto.subtle.exportKey('raw', signer.publicKey)),
      VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', signer.privateKey)).d,
      VAPID_SUBJECT: 'mailto:qa@example.invalid'
    },
    p256dh: b64(await crypto.subtle.exportKey('raw', receiver.publicKey)),
    auth: b64(new Uint8Array(16).fill(7))
  };
}

function channelHarness(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const exec = (sql, ...args) => db.prepare(sql).all(...args);
  const now = Date.UTC(2026, 11, 28, 12);
  applyMigrations(exec, now);
  const mkAccountDevice = (account, device) => {
    exec(`INSERT INTO mao_accounts (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
      VALUES(?,?,?,'salt','hash','user','active',?,?,?)`,
    account, device, device, now, now, now);
    exec('INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)',
      device + '-session', account, (device + '-token-').repeat(8).slice(0, 64), now, now + HOUR, now);
    exec('INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at,session_id) VALUES(?,?,?,?,?,?)',
      device, 'hash', account, now, now, device + '-session');
  };
  return { exec, now, mkAccountDevice, store: createStore(exec) };
}

test('R3-C1 expired subscription is neither candidate nor active', async t => {
  const { exec, now, mkAccountDevice, store } = channelHarness(t);
  const { env, p256dh, auth } = await vapidEnv();
  mkAccountDevice('MAO-R3CHAN0000001', 'dev-a');
  exec(`INSERT INTO push_subscriptions (id,device_id,endpoint,p256dh,auth_key,expiration_time,created_at,updated_at)
    VALUES('sub-expired','dev-a','https://fcm.googleapis.com/fcm/send/expired',?,?,?, ?,?)`,
  p256dh, auth, now - 1000, now, now);
  exec(`INSERT INTO outbound_messages (id,device_id,character_id,payload_json,server_message_id,dedupe_key,created_at,delivery_status)
    VALUES('out1','dev-a','role','{"type":"text","text":"hi","characterName":"小满"}','autonomy_msg_r3c10001','autonomy:r3c1',?,'pending')`, now);
  assert.equal(store.isActivePushSubscription('sub-expired', 'dev-a', now), false);
  assert.equal(store.listOutboundPushCandidates({ now }).length, 0);
  let fetches = 0;
  const summary = await dispatchPendingOutboundPushes({
    store, env, now, fetchImpl: async () => { fetches++; return { status: 201, headers: new Headers() }; }
  });
  assert.equal(summary.attempted, 0);
  assert.equal(fetches, 0, 'expired endpoint is never contacted');
});

test('R3-C2 stale outbox row is not pushed; fresh row dedupes across dispatches', async t => {
  const { exec, now, mkAccountDevice, store } = channelHarness(t);
  const { env, p256dh, auth } = await vapidEnv();
  mkAccountDevice('MAO-R3CHAN0000002', 'dev-b');
  exec(`INSERT INTO push_subscriptions (id,device_id,endpoint,p256dh,auth_key,expiration_time,created_at,updated_at)
    VALUES('sub-b','dev-b','https://fcm.googleapis.com/fcm/send/b',?,?,NULL,?,?)`, p256dh, auth, now, now);
  const insertOutbound = (id, msgId, createdAt) => exec(
    `INSERT INTO outbound_messages (id,device_id,character_id,payload_json,server_message_id,dedupe_key,created_at,delivery_status)
     VALUES(?,'dev-b','role','{"type":"text","text":"hi","characterName":"小满"}',?,?,?,'pending')`,
    id, msgId, 'autonomy:' + id, createdAt);
  insertOutbound('out-stale', 'autonomy_msg_r3c2stale', now - 73 * HOUR);
  assert.equal(store.listOutboundPushCandidates({ now }).length, 0,
    'message older than 72h stays in inbox, not pushed');
  insertOutbound('out-fresh', 'autonomy_msg_r3c2fresh', now - HOUR);
  let fetches = 0;
  const fetchImpl = async () => { fetches++; return { status: 201, headers: new Headers() }; };
  const first = await dispatchPendingOutboundPushes({ store, env, now, fetchImpl });
  assert.equal(first.sent, 1);
  const second = await dispatchPendingOutboundPushes({ store, env, now: now + 1000, fetchImpl });
  assert.equal(second.attempted, 0, 'delivery dedupe: no duplicate push');
  assert.equal(fetches, 1);
});

test('R3-C3 repeated non-gone failures disable subscription at threshold', async t => {
  const { exec, now, mkAccountDevice, store } = channelHarness(t);
  const { env, p256dh, auth } = await vapidEnv();
  mkAccountDevice('MAO-R3CHAN0000003', 'dev-c');
  exec(`INSERT INTO push_subscriptions (id,device_id,endpoint,p256dh,auth_key,expiration_time,created_at,updated_at,failure_count)
    VALUES('sub-c','dev-c','https://fcm.googleapis.com/fcm/send/c',?,?,NULL,?,?,9)`, p256dh, auth, now, now);
  exec(`INSERT INTO outbound_messages (id,device_id,character_id,payload_json,server_message_id,dedupe_key,created_at,delivery_status)
    VALUES('out-c','dev-c','role','{"type":"text","text":"hi","characterName":"小满"}','autonomy_msg_r3c30001','autonomy:r3c3',?,'pending')`, now);
  const summary = await dispatchPendingOutboundPushes({
    store, env, now,
    fetchImpl: async () => ({ status: 500, headers: new Headers() })
  });
  assert.equal(summary.failed, 1);
  const row = exec("SELECT disabled_at, disabled_reason, failure_count FROM push_subscriptions WHERE id='sub-c'")[0];
  assert.equal(row.failure_count, 10);
  assert.equal(row.disabled_reason, 'failure_threshold');
  assert.ok(row.disabled_at != null);
});

test('R3-C4 cross-account subscription never receives another account message', async t => {
  const { exec, now, mkAccountDevice, store } = channelHarness(t);
  const { p256dh, auth } = await vapidEnv();
  mkAccountDevice('MAO-R3CHAN0000004', 'dev-owner');
  mkAccountDevice('MAO-R3CHAN0000005', 'dev-other');
  exec(`INSERT INTO push_subscriptions (id,device_id,endpoint,p256dh,auth_key,expiration_time,created_at,updated_at)
    VALUES('sub-other','dev-other','https://fcm.googleapis.com/fcm/send/other',?,?,NULL,?,?)`,
  p256dh, auth, now, now);
  exec(`INSERT INTO outbound_messages (id,device_id,character_id,payload_json,server_message_id,dedupe_key,created_at,delivery_status)
    VALUES('out-x','dev-owner','role','{"type":"text","text":"secret","characterName":"小满"}','autonomy_msg_r3c40001','autonomy:r3c4',?,'pending')`, now);
  assert.equal(store.listOutboundPushCandidates({ now }).length, 0,
    'no candidate pairing across accounts (anti-串号)');
});

test('revoked cloud messages cannot fill the push limit ahead of authorized messages', t => {
  const { exec, now, mkAccountDevice, store } = channelHarness(t);
  mkAccountDevice('acct','dev-a');
  exec(`INSERT INTO push_subscriptions(id,device_id,endpoint,p256dh,auth_key,created_at,updated_at)
        VALUES('sub','dev-a','https://example.invalid/push','test','test',?,?)`,now,now);
  store.setUserAutonomy('acct',true,now,'dev-a');
  for (const role of ['old','live']) {
    store.setCharacterAutonomy('acct',role,role==='live',now,'dev-a');
    exec(`INSERT INTO cloud_role_context VALUES('acct',?,2,2,'dev-a','dev-a-session','role')`,role);
  }
  function add(id,role,revision,age) {
    exec(`INSERT INTO outbound_messages(id,device_id,character_id,payload_json,server_message_id,dedupe_key,created_at,delivery_status)
      VALUES(?,'dev-a',?,?,?,?,?,'pending')`,id,role,JSON.stringify({cloudContextRevision:revision}),id,id,now-age);
  }
  add('disabled','old',2,300);
  add('obsolete','live',1,200);
  add('current','live',2,100);
  add('ordinary','live',undefined,0);
  const first=()=>store.listOutboundPushCandidates({now,limit:1})[0]?.server_message_id;
  assert.equal(first(),'current');
  exec("UPDATE mao_account_sessions SET revoked_at=? WHERE id='dev-a-session'",now);
  assert.equal(first(),'ordinary');
  assert.equal(exec('SELECT COUNT(*) AS n FROM outbound_messages')[0].n,4);
});
