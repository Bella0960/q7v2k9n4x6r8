import assert from 'node:assert/strict';
import test from 'node:test';
import { createHarness, fullEnv } from './fixtures/admin-cloud-harness.mjs';

// 合成数据回归：readiness 只认真实记录，无记录一律 false、不硬写 true；
// 调度/生成按账号隔离，推送接受按当前设备隔离。
const providerEnv = () => fullEnv({
  MAO_CLOUD_ROLE_EXECUTOR: 'true',
  MAO_CLOUD_ROLE_MODEL: '@cf/ibm-granite/granite-4.0-h-micro',
  MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED: 'true',
  AI: { async run() { return { response: 'synthetic' }; } }
});

async function fixture(t) {
  const h = createHarness({ env: providerEnv() });
  t.after(() => h.db.close());
  const user = await h.createActiveUser('readiness_user');
  const id = 'device_abcdefghijkl';
  const secret = 's'.repeat(40);
  const call = (path, method = 'GET', body) =>
    h.call(path, { ...user, headers: { 'x-device-auth': id + '.' + secret }, method, body });
  const enrollment = await call('/api/devices/register', 'POST', { deviceId: id, secret });
  assert.ok([200, 201].includes(enrollment.status), enrollment.text);
  await call('/api/autonomy/global', 'PUT', { enabled: true });
  await call('/api/autonomy/characters/role', 'PUT', { enabled: true });
  await call('/api/characters/role/context-version', 'POST', { eventId: 'event_abcdefghijklmnop' });
  return { h, user, id, call, now: h.clock.t };
}

function insertTick(h, deviceId, at, status = 'success') {
  h.exec(`INSERT INTO execution_log(id,device_id,kind,status,reason_code,created_at)
    VALUES(?,?, 'autonomy_tick',?,'ok',?)`, 'tick-' + deviceId + '-' + at, deviceId, status, at);
}
function insertOutbound(h, { deviceId, at, suffix, qaPilot = false }) {
  const serverId = 'srv-' + suffix;
  h.exec(`INSERT INTO outbound_messages(id,device_id,character_id,payload_json,server_message_id,created_at)
    VALUES(?,?,'role','{}',?,?)`, 'out-' + suffix, deviceId, serverId, at);
  h.exec(`INSERT INTO activity_queue(id,device_id,character_id,status,scheduled_at,payload_json,created_at,updated_at,result_server_message_id)
    VALUES(?,?,'role','completed',?,?,?,?,?)`,
    'act-' + suffix, deviceId, at,
    JSON.stringify({ cloudContextRevision: 1, ...(qaPilot ? { qaPilot: true } : {}) }),
    at, at, serverId);
}
function insertSubscription(h, deviceId, at) {
  const subId = 'sub-' + deviceId;
  h.exec(`INSERT INTO push_subscriptions(id,device_id,endpoint,p256dh,auth_key,created_at,updated_at)
    VALUES(?,?,?,'p','a',?,?)`, subId, deviceId, 'https://push.example.test/' + deviceId, at, at);
  return subId;
}
function insertDelivery(h, { subId, at, httpStatus = 201, suffix }) {
  h.exec(`INSERT INTO push_deliveries(id,dedupe_key,subscription_id,status,http_status,created_at,updated_at)
    VALUES(?,?,?,'sent',?,?,?)`, 'del-' + suffix, 'dk-' + suffix, subId, httpStatus, at, at);
}

test('no records: every evidence field false and blockers complete', async t => {
  const { call } = await fixture(t);
  const r = (await call('/api/autonomy/readiness')).json;
  assert.equal(r.cloudRoleGenerationConfigured, true);
  assert.equal(r.contextSharingEnabled, false);
  assert.equal(r.cloudSchedulerRuntimeVerified, false);
  assert.equal(r.cloudSchedulerLastRunAt, null);
  assert.equal(r.cloudModelGenerationVerified, false);
  assert.equal(r.cloudModelLastGeneratedAt, null);
  assert.equal(r.cloudPushAcceptanceVerified, false);
  assert.equal(r.cloudPushLastAcceptedAt, null);
  assert.deepEqual(r.recentPushReasons, []);
  assert.equal(r.autonomousMessageGenerationReady, false);
  assert.equal(r.pushDeliveryReady, false);
  assert.equal(r.autonomousContactAndPushReady, false);
  assert.ok(r.autonomyExecutionBlockers.includes('cloud_model_scheduler_runtime_not_verified'));
  assert.ok(r.autonomyExecutionBlockers.includes('cloud_model_generation_not_verified'));
  assert.ok(!r.autonomyExecutionBlockers.includes('global_autonomy_not_enabled'));
  assert.ok(!r.autonomyExecutionBlockers.includes('context_sharing_not_enabled'));
  assert.ok(r.pushDeliveryBlockers.includes('current_device_push_subscription_missing'));
  assert.ok(r.pushDeliveryBlockers.includes('cloud_push_provider_acceptance_not_verified'));
});

test('own tick + cloud outbound + current-device sent receipt flip readiness true', async t => {
  const { h, id, call, now } = await fixture(t);
  insertTick(h, id, now - 60000);
  insertOutbound(h, { deviceId: id, at: now - 3600000, suffix: 'own' });
  const subId = insertSubscription(h, id, now - 7200000);
  insertDelivery(h, { subId, at: now - 1800000, suffix: 'own' });
  h.exec(`INSERT INTO execution_log(id,device_id,kind,status,reason_code,created_at)
    VALUES('push-err',?,'outbound_push','failed','push_delivery_failed',?)`, id, now - 60000);
  const r = (await call('/api/autonomy/readiness')).json;
  assert.equal(r.cloudSchedulerRuntimeVerified, true);
  assert.equal(r.cloudSchedulerLastRunAt, now - 60000);
  assert.equal(r.cloudSchedulerLastRunStatus, 'success');
  assert.equal(r.cloudModelGenerationVerified, true);
  assert.equal(r.cloudModelLastGeneratedAt, now - 3600000);
  assert.equal(r.cloudPushAcceptanceVerified, true);
  assert.equal(r.cloudPushLastAcceptedAt, now - 1800000);
  assert.deepEqual(r.recentPushReasons, [{ reasonCode: 'push_delivery_failed', count: 1 }]);
  assert.equal(r.autonomousMessageGenerationReady, true);
  assert.equal(r.pushDeliveryReady, true);
  assert.equal(r.autonomousContactAndPushReady, true);
  assert.deepEqual(r.autonomyExecutionBlockers, []);
  assert.deepEqual(r.pushDeliveryBlockers, []);
  // 总开关关时闭环 false 且 blocker 出现，证据字段本身不变。
  await call('/api/autonomy/global', 'PUT', { enabled: false });
  const off = (await call('/api/autonomy/readiness')).json;
  assert.equal(off.autonomousContactAndPushReady, false);
  assert.ok(off.autonomyExecutionBlockers.includes('global_autonomy_not_enabled'));
  assert.equal(off.cloudModelGenerationVerified, true);
});

test('other account/device records, stale records, qaPilot and http 500 never verify', async t => {
  const { h, id, call, now } = await fixture(t);
  const DAY = 86400000;
  // 他账号设备：tick 与出站都不串。
  h.exec(`INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at)
    VALUES('other-device','hash','MAO-OTHERACCOUNT01',?,?)`, now, now);
  insertTick(h, 'other-device', now - 60000);
  insertOutbound(h, { deviceId: 'other-device', at: now - 3600000, suffix: 'other' });
  // 他设备回执不算当前设备。
  const otherSub = insertSubscription(h, 'other-device', now - 7200000);
  insertDelivery(h, { subId: otherSub, at: now - 1800000, suffix: 'other' });
  // 本账号但过期：16 分钟前 tick、31 天前出站/回执不算。
  insertTick(h, id, now - 16 * 60000);
  insertOutbound(h, { deviceId: id, at: now - 31 * DAY, suffix: 'stale' });
  const subId = insertSubscription(h, id, now - 40 * DAY);
  insertDelivery(h, { subId, at: now - 31 * DAY, suffix: 'stale' });
  // qaPilot 试点出站不算正常生成；http 500 的 sent 不算接受。
  insertOutbound(h, { deviceId: id, at: now - 3600000, suffix: 'pilot', qaPilot: true });
  insertDelivery(h, { subId, at: now - 1800000, httpStatus: 500, suffix: 'http500' });
  const r = (await call('/api/autonomy/readiness')).json;
  assert.equal(r.cloudSchedulerRuntimeVerified, false);
  assert.equal(r.cloudSchedulerLastRunAt, now - 16 * 60000);
  assert.equal(r.cloudModelGenerationVerified, false);
  assert.equal(r.cloudPushAcceptanceVerified, false);
  assert.equal(r.autonomousMessageGenerationReady, false);
  assert.equal(r.pushDeliveryReady, false);
  assert.equal(r.autonomousContactAndPushReady, false);
});

test('future records cannot establish readiness or hide valid current evidence', async t => {
  const { h, id, call, now } = await fixture(t);
  const subId = insertSubscription(h, id, now - 60000);
  const record = (at, suffix) => {
    insertTick(h, id, at);
    insertOutbound(h, { deviceId: id, at, suffix });
    insertDelivery(h, { subId, at, suffix });
  };
  record(now + 3600000, 'future');
  const read = async () => (await call('/api/autonomy/readiness')).json;
  const future = await read();
  assert.equal(future.cloudSchedulerRuntimeVerified, false);
  assert.equal(future.cloudModelGenerationVerified, false);
  assert.equal(future.cloudPushAcceptanceVerified, false);
  assert.equal(future.autonomousContactAndPushReady, false);
  record(now - 5000, 'current');
  const current = await read();
  assert.equal(current.cloudSchedulerLastRunAt, now - 5000);
  assert.equal(current.cloudModelLastGeneratedAt, now - 5000);
  assert.equal(current.cloudPushLastAcceptedAt, now - 5000);
  assert.equal(current.autonomousContactAndPushReady, true);
});
