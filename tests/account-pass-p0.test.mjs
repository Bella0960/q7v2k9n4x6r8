/**
 * ACCOUNT-REVOKE-STRICT-1230 — unified gate route x identity matrix and
 * session lifecycle (cap, idle, touch throttle, rotation, revocation
 * cascades, audit). Real router + real SQLite + real sessions via harness.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createHarness, SENTINELS, HOUR } from './fixtures/admin-cloud-harness.mjs';
import { classifyRoute, publicAllowlist, ROUTE_ACCESS } from '../worker/lib/route-policy.js';
import {
  SESSION_MAX_ACTIVE_PER_ACCOUNT, SESSION_IDLE_TIMEOUT_MS, SESSION_TOUCH_THROTTLE_MS
} from '../worker/lib/store.js';

const DAY = 24 * HOUR;
const sha = value => createHash('sha256').update(value).digest('hex');

async function setup() {
  const h = createHarness();
  const admin = await h.bootstrapAdmin();
  const user = await h.createActiveUser('matrix_user');
  return { h, admin, user };
}

async function login(h, identifier) {
  const r = await h.call('/api/accounts/login', {
    method: 'POST', body: { identifier, password: SENTINELS.password }
  });
  assert.equal(r.status, 200, r.text);
  return { accountId: r.json.account.id, cookie: h.cookieFrom(r) };
}

test('route policy: default-deny classification and explicit public allowlist', () => {
  assert.deepEqual(publicAllowlist(), [
    'GET /api/admin/bootstrap/status',
    'GET /api/health',
    'GET /api/push/config',
    'POST /api/accounts/email-verification/send',
    'POST /api/accounts/enrollment/activate',
    'POST /api/accounts/enrollment/email-verification/send',
    'POST /api/accounts/enrollment/register',
    'POST /api/accounts/login',
    'POST /api/accounts/logout',
    'POST /api/accounts/register',
    'POST /api/admin/bootstrap',
    'POST /api/admin/bootstrap/preflight'
  ]);
  // Method matters: same path, other method is not public.
  assert.equal(classifyRoute('/api/health', 'POST'), ROUTE_ACCESS.ACTIVE);
  assert.equal(classifyRoute('/api/accounts/login', 'GET'), ROUTE_ACCESS.ACTIVE);
  assert.equal(classifyRoute('/api/does-not-exist', 'GET'), ROUTE_ACCESS.ACTIVE);
  assert.equal(classifyRoute('/api/admin/anything', 'GET'), ROUTE_ACCESS.ADMIN);
  assert.equal(classifyRoute('/api/internal/identity/status', 'POST'), ROUTE_ACCESS.INTERNAL);
  assert.equal(classifyRoute('/api/devices/register', 'POST'), ROUTE_ACCESS.ENROLL);
  assert.equal(classifyRoute('/api/devices/pairing-token', 'POST'), ROUTE_ACCESS.DEVICE);
  assert.equal(classifyRoute('/api/accounts/me', 'GET'), ROUTE_ACCESS.PENDING);
});

test('route x identity matrix: anon / pending / active / admin / disabled', async () => {
  const { h, admin, user } = await setup();
  // Pending account: register then log in without activation.
  const sent = await h.call('/api/accounts/email-verification/send', {
    method: 'POST', body: { qqEmail: 'pendinguser@qq.com' }
  });
  assert.equal(sent.status, 200, sent.text);
  const code = String(h.sentEmails.at(-1)?.text || '').match(/你的邮箱验证码是：(\d{6})/)?.[1];
  const registered = await h.call('/api/accounts/register', {
    method: 'POST',
    body: {
      username: 'pending_user', password: SENTINELS.password,
      confirmPassword: SENTINELS.password, qqEmail: 'pendinguser@qq.com', emailCode: code
    }
  });
  assert.equal(registered.status, 201, registered.text);
  const pending = await login(h, 'pending_user');

  const identities = {
    anon: {},
    pending: { cookie: pending.cookie, accountId: pending.accountId },
    active: { cookie: user.cookie, accountId: user.accountId },
    admin: { cookie: admin.cookie, accountId: admin.accountId }
  };
  // [path, method, expected status per identity]
  const matrix = [
    ['/api/health', 'GET', { anon: 200, pending: 200, active: 200, admin: 200 }],
    ['/api/accounts/me', 'GET', { anon: 401, pending: 200, active: 200, admin: 200 }],
    ['/api/accounts/security', 'GET', { anon: 401, pending: 200, active: 200, admin: 200 }],
    ['/api/unknown-route', 'GET', { anon: 401, pending: 403, active: 404, admin: 404 }],
    ['/api/admin/accounts', 'GET', { anon: 401, pending: 403, active: 403, admin: 200 }],
    ['/api/admin/unknown', 'GET', { anon: 401, pending: 403, active: 403, admin: 404 }],
    ['/api/voice-license/status', 'GET', { anon: 401, pending: 403, active: 200, admin: 200 }],
    ['/api/devices/pairing-token', 'POST', { anon: 401, pending: 403, active: 401, admin: 401 }],
    ['/api/social/status', 'GET', { anon: 401, pending: 403, active: 503, admin: 503 }],
    ['/api/creator-market/status', 'GET', { anon: 401, pending: 403, active: 404, admin: 404 }]
  ];
  for (const [path, method, expected] of matrix) {
    for (const [name, identity] of Object.entries(identities)) {
      const r = await h.call(path, {
        method, ...identity, body: method === 'GET' ? undefined : {}
      });
      assert.equal(r.status, expected[name], `${name} ${method} ${path}: ${r.text}`);
    }
  }
  // Anonymous health carries no aggregate counts; active session does.
  const anonHealth = await h.call('/api/health');
  assert.equal('counts' in anonHealth.json, false);
  const activeHealth = await h.call('/api/health', identities.active);
  assert.equal(typeof activeHealth.json.counts.devices, 'number');

  // Disabled account: existing session immediately loses every route.
  const disabled = await h.call(`/api/admin/accounts/${user.accountId}/action`, {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId,
    body: { action: 'disable', reason: 'matrix' }
  });
  assert.equal(disabled.status, 200, disabled.text);
  for (const path of ['/api/accounts/me', '/api/unknown-route', '/api/admin/accounts']) {
    const r = await h.call(path, identities.active);
    assert.equal(r.status, 403, path);
    assert.equal(r.json.error.code, 'ACCOUNT_DISABLED', path);
  }
  // ...but credential entry stays reachable with the stale cookie present.
  const relogin = await h.call('/api/accounts/login', {
    method: 'POST', cookie: user.cookie,
    body: { identifier: 'matrix_user', password: SENTINELS.password }
  });
  assert.equal(relogin.status, 403);
  assert.equal(relogin.json.error.code, 'ACCOUNT_DISABLED');
});

test('session cap evicts oldest, idle revokes, touch is throttled', async () => {
  const { h, user } = await setup();
  const now = h.clock.t;
  for (let i = 0; i < SESSION_MAX_ACTIVE_PER_ACCOUNT + 3; i += 1) {
    assert.equal(h.store.createMaoAccountSession({
      id: 'cap-session-' + String(i).padStart(4, '0'),
      accountId: user.accountId,
      tokenHash: sha('cap-token-' + i),
      now: now + i,
      expiresAt: now + 30 * DAY
    }), true);
  }
  const live = h.exec(
    'SELECT COUNT(*) AS n FROM mao_account_sessions WHERE account_id = ? AND revoked_at IS NULL',
    user.accountId
  )[0].n;
  assert.equal(Number(live), SESSION_MAX_ACTIVE_PER_ACCOUNT);

  // Touch throttle: fresh last_used is not rewritten; stale is refreshed.
  const sessionId = h.exec(
    'SELECT id, last_used_at FROM mao_account_sessions WHERE account_id = ? AND revoked_at IS NULL ORDER BY last_used_at DESC LIMIT 1',
    user.accountId
  )[0];
  assert.equal(h.store.touchMaoAccountSession(sessionId.id, now + 1000), true);
  assert.equal(
    Number(h.exec('SELECT last_used_at FROM mao_account_sessions WHERE id = ?', sessionId.id)[0].last_used_at),
    Number(sessionId.last_used_at)
  );
  const later = Number(sessionId.last_used_at) + SESSION_TOUCH_THROTTLE_MS + 1;
  assert.equal(h.store.touchMaoAccountSession(sessionId.id, later), true);
  assert.equal(
    Number(h.exec('SELECT last_used_at FROM mao_account_sessions WHERE id = ?', sessionId.id)[0].last_used_at),
    later
  );

  // Idle timeout revokes the session and audits it.
  h.exec('UPDATE mao_account_sessions SET last_used_at = ? WHERE account_id = ? AND revoked_at IS NULL',
    h.clock.t - SESSION_IDLE_TIMEOUT_MS - 1, user.accountId);
  const me = await h.call('/api/accounts/me', { cookie: 'MAO_SESSION=cap-token-12', accountId: user.accountId });
  assert.equal(me.status, 401, me.text);
  const idleAudit = h.exec(
    "SELECT COUNT(*) AS n FROM mao_account_audit WHERE action = 'session_idle_expire' AND target_account_id = ?",
    user.accountId
  )[0].n;
  assert.equal(Number(idleAudit), 1);
});

test('token rotation: new cookie, previous-token grace, then previous dies', async () => {
  const { h, user } = await setup();
  h.exec('UPDATE mao_account_sessions SET rotated_at = ?, created_at = ? WHERE account_id = ?',
    h.clock.t - 25 * HOUR, h.clock.t - 25 * HOUR, user.accountId);
  // Passive probes (me) never rotate; the next real request does.
  const probe = await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId });
  assert.equal(probe.headers.get('set-cookie'), null, 'me heartbeat must not rotate or extend idle');
  const rotated = await h.call('/api/voice-license/status', { cookie: user.cookie, accountId: user.accountId });
  assert.equal(rotated.status, 200, rotated.text);
  const nextCookie = h.cookieFrom(rotated);
  assert.ok(nextCookie && nextCookie !== user.cookie, 'rotation must issue a new token');
  // Previous token still works inside grace; new token works too.
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 200);
  assert.equal((await h.call('/api/accounts/me', { cookie: nextCookie, accountId: user.accountId })).status, 200);
  // Past grace the previous token is dead, the current one lives.
  h.clock.t += 11 * 60 * 1000;
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 401);
  assert.equal((await h.call('/api/accounts/me', { cookie: nextCookie, accountId: user.accountId })).status, 200);
  const audit = h.exec(
    "SELECT COUNT(*) AS n FROM mao_account_audit WHERE action = 'session_rotate' AND target_account_id = ?",
    user.accountId
  )[0].n;
  assert.equal(Number(audit), 1);
});

test('revoke-others, admin force-offline, founder protection, push cascade, audit', async () => {
  const { h, admin, user } = await setup();
  const userSecond = await login(h, 'matrix_user');
  const adminSecond = await login(h, 'founder_admin');

  // Bind a device + subscription + social consent to the user's session.
  const userSessionId = h.exec(
    'SELECT id FROM mao_account_sessions WHERE account_id = ? AND revoked_at IS NULL ORDER BY created_at ASC LIMIT 1',
    user.accountId
  )[0].id;
  h.exec(
    'INSERT INTO devices (id, secret_hash, platform, created_at, last_seen_at, user_id, session_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'device-pass-0001', 'hash', 'test', h.clock.t, h.clock.t, user.accountId, userSessionId
  );
  h.exec(
    'INSERT INTO push_subscriptions (id, device_id, endpoint, p256dh, auth_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'sub-pass-0001', 'device-pass-0001', 'https://push.example.test/a', 'k', 'a', h.clock.t, h.clock.t
  );
  h.exec(
    'INSERT INTO mao_social_push_consent (subscription_id, device_id, account_id, session_id, subscription_updated_at) VALUES (?, ?, ?, ?, ?)',
    'sub-pass-0001', 'device-pass-0001', user.accountId, userSessionId, h.clock.t
  );
  assert.equal(h.store.isActivePushSubscription('sub-pass-0001', 'device-pass-0001', h.clock.t), true);

  // User revokes other sessions: second login dies, current lives.
  const revokeOthers = await h.call('/api/accounts/sessions/revoke-others', {
    method: 'POST', cookie: user.cookie, accountId: user.accountId, body: {}
  });
  assert.equal(revokeOthers.status, 200, revokeOthers.text);
  assert.ok(revokeOthers.json.revokedSessions >= 1);
  assert.equal((await h.call('/api/accounts/me', { cookie: userSecond.cookie, accountId: user.accountId })).status, 401);
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 200);

  // Admin force-offline: all user sessions die, consent cascades, push
  // dispatch gate closes, account status stays active (can sign in again).
  const forced = await h.call(`/api/admin/accounts/${user.accountId}/force-offline`, {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId, body: { reason: 'test' }
  });
  assert.equal(forced.status, 200, forced.text);
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 401);
  assert.equal(Number(h.exec('SELECT COUNT(*) AS n FROM mao_social_push_consent WHERE account_id = ?', user.accountId)[0].n), 0);
  assert.equal(h.store.isActivePushSubscription('sub-pass-0001', 'device-pass-0001', h.clock.t), false);
  assert.equal(h.store.getMaoAccountById(user.accountId).status, 'active');
  const relogin = await login(h, 'matrix_user');
  assert.equal((await h.call('/api/accounts/me', { cookie: relogin.cookie, accountId: user.accountId })).status, 200);

  // Founder: force-offline keeps the acting session, kills the other;
  // revoking the current founder session is refused.
  const founderForced = await h.call(`/api/admin/accounts/${admin.accountId}/force-offline`, {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId, body: {}
  });
  assert.equal(founderForced.status, 200, founderForced.text);
  assert.equal(founderForced.json.founder, true);
  assert.equal((await h.call('/api/accounts/me', { cookie: admin.cookie, accountId: admin.accountId })).status, 200);
  assert.equal((await h.call('/api/accounts/me', { cookie: adminSecond.cookie, accountId: admin.accountId })).status, 401);
  const currentAdminSession = h.exec(
    'SELECT id FROM mao_account_sessions WHERE account_id = ? AND revoked_at IS NULL',
    admin.accountId
  )[0].id;
  const refuse = await h.call(`/api/admin/accounts/${admin.accountId}/sessions/${currentAdminSession}/revoke`, {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId, body: {}
  });
  assert.equal(refuse.status, 403, refuse.text);

  // Non-admin cannot force anyone offline.
  const forbidden = await h.call(`/api/admin/accounts/${admin.accountId}/force-offline`, {
    method: 'POST', cookie: relogin.cookie, accountId: user.accountId, body: {}
  });
  assert.equal(forbidden.status, 403, forbidden.text);

  // Audit completeness for the transitions exercised above.
  const actions = new Set(h.exec('SELECT DISTINCT action FROM mao_account_audit').map(r => r.action));
  for (const action of [
    'login_success', 'sessions_revoke_others', 'admin_force_offline',
    'founder_sessions_revoke'
  ]) assert.ok(actions.has(action), 'missing audit action ' + action);

  // Failed login and logout are audited too.
  const bad = await h.call('/api/accounts/login', {
    method: 'POST', body: { identifier: 'matrix_user', password: 'wrong-password-1' }
  });
  assert.equal(bad.status, 401);
  const out = await h.call('/api/accounts/logout', {
    method: 'POST', cookie: relogin.cookie, accountId: user.accountId, body: {}
  });
  assert.equal(out.status, 200, out.text);
  const after = new Set(h.exec('SELECT DISTINCT action FROM mao_account_audit').map(r => r.action));
  assert.ok(after.has('login_failed'));
  assert.ok(after.has('logout'));
});
