/**
 * ACCOUNT-REVOKE-STRICT-1230 remediation round (independent review 82 -> 95):
 * legacy-device push pause, session lifecycle boundaries, passive-heartbeat
 * vs real activity, transactional password change, controlled audit codes,
 * bootstrap/enrollment closed-config behavior, delegated identity cost,
 * and 0026 migration upgrade/rollback. Synthetic accounts only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createHarness, fullEnv, SENTINELS, HOUR } from './fixtures/admin-cloud-harness.mjs';
import { applyMigrations, MIGRATIONS } from '../worker/lib/migrations.js';
import {
  SESSION_MAX_ACTIVE_PER_ACCOUNT, SESSION_IDLE_TIMEOUT_MS
} from '../worker/lib/store.js';

const DAY = 24 * HOUR;
const sha = value => createHash('sha256').update(value).digest('hex');

async function setup() {
  const h = createHarness();
  const admin = await h.bootstrapAdmin();
  const user = await h.createActiveUser('remed_user');
  return { h, admin, user };
}

async function login(h, identifier, password = SENTINELS.password) {
  const r = await h.call('/api/accounts/login', {
    method: 'POST', body: { identifier, password }
  });
  assert.equal(r.status, 200, r.text);
  return { accountId: r.json.account.id, cookie: h.cookieFrom(r) };
}

function liveSessions(h, accountId) {
  return h.exec(
    'SELECT id, last_used_at FROM mao_account_sessions WHERE account_id = ? AND revoked_at IS NULL ORDER BY created_at ASC',
    accountId
  );
}

test('legacy unbound device: push paused, subscription kept, other session cannot resurrect it', async () => {
  const { h, admin, user } = await setup();
  const second = await login(h, 'remed_user'); // session B; user.cookie is session A
  const [sessionA, sessionB] = liveSessions(h, user.accountId).map(row => row.id);
  assert.ok(sessionA && sessionB && sessionA !== sessionB);

  // Legacy device enrolled before session binding.
  h.exec(
    'INSERT INTO devices (id, secret_hash, platform, created_at, last_seen_at, user_id, session_id) VALUES (?, ?, ?, ?, ?, ?, NULL)',
    'device-legacy-01', 'hash', 'test', h.clock.t, h.clock.t, user.accountId
  );
  h.exec(
    'INSERT INTO push_subscriptions (id, device_id, endpoint, p256dh, auth_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'sub-legacy-01', 'device-legacy-01', 'https://push.example.test/legacy', 'k', 'a', h.clock.t, h.clock.t
  );
  // Both sessions online: still paused (no account-wide fallback).
  assert.equal(h.store.isActivePushSubscription('sub-legacy-01', 'device-legacy-01', h.clock.t), false);
  // Subscription row is preserved, not disabled or deleted.
  const kept = h.exec('SELECT disabled_at FROM push_subscriptions WHERE id = ?', 'sub-legacy-01')[0];
  assert.equal(kept.disabled_at, null);

  // This device re-enrolls under session B: delivery resumes.
  assert.equal(h.store.refreshActiveDeviceProfile(
    'device-legacy-01', user.accountId, 'hash',
    { label: '', platform: 'test', now: h.clock.t, sessionId: sessionB }
  ), true);
  assert.equal(h.store.isActivePushSubscription('sub-legacy-01', 'device-legacy-01', h.clock.t), true);

  // Admin revokes only session B: push stops, A stays online, row kept.
  const revoked = await h.call(`/api/admin/accounts/${user.accountId}/sessions/${sessionB}/revoke`, {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId, body: {}
  });
  assert.equal(revoked.status, 200, revoked.text);
  assert.equal(h.store.isActivePushSubscription('sub-legacy-01', 'device-legacy-01', h.clock.t), false);
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 200);
  assert.equal((await h.call('/api/accounts/me', { cookie: second.cookie, accountId: user.accountId })).status, 401);
  assert.equal(h.exec('SELECT disabled_at FROM push_subscriptions WHERE id = ?', 'sub-legacy-01')[0].disabled_at, null);

  // B signs in again (new session): the device bound to dead B must not
  // resume until this device itself re-enrolls under the new session.
  const relogin = await login(h, 'remed_user');
  assert.equal(h.store.isActivePushSubscription('sub-legacy-01', 'device-legacy-01', h.clock.t), false);
  const newSession = liveSessions(h, user.accountId).at(-1).id;
  assert.equal(h.store.refreshActiveDeviceProfile(
    'device-legacy-01', user.accountId, 'hash',
    { label: '', platform: 'test', now: h.clock.t, sessionId: newSession }
  ), true);
  assert.equal(h.store.isActivePushSubscription('sub-legacy-01', 'device-legacy-01', h.clock.t), true);
  assert.ok(relogin.cookie);
});

test('disable vs single-session revoke are distinct; dual accounts never cross', async () => {
  const { h, admin, user } = await setup();
  const other = await h.createActiveUser('remed_other');
  const otherSession = liveSessions(h, other.accountId)[0].id;
  h.exec(
    'INSERT INTO devices (id, secret_hash, platform, created_at, last_seen_at, user_id, session_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'device-other-01', 'hash', 'test', h.clock.t, h.clock.t, other.accountId, otherSession
  );
  h.exec(
    'INSERT INTO push_subscriptions (id, device_id, endpoint, p256dh, auth_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'sub-other-01', 'device-other-01', 'https://push.example.test/other', 'k', 'a', h.clock.t, h.clock.t
  );
  assert.equal(h.store.isActivePushSubscription('sub-other-01', 'device-other-01', h.clock.t), true);

  // Force-offline user: other account session + push untouched.
  const forced = await h.call(`/api/admin/accounts/${user.accountId}/force-offline`, {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId,
    body: { reason: 'FREE-TEXT-SENTINEL-9f3', reasonCode: 'not_a_code' }
  });
  assert.equal(forced.status, 200, forced.text);
  assert.equal((await h.call('/api/accounts/me', { cookie: other.cookie, accountId: other.accountId })).status, 200);
  assert.equal(h.store.isActivePushSubscription('sub-other-01', 'device-other-01', h.clock.t), true);
  // Audit carries only the controlled code, never the free text.
  const audit = h.exec(
    "SELECT detail_json FROM mao_account_audit WHERE action = 'admin_force_offline' ORDER BY created_at DESC LIMIT 1"
  )[0];
  assert.ok(!String(audit.detail_json).includes('FREE-TEXT-SENTINEL-9f3'));
  assert.equal(JSON.parse(audit.detail_json).reasonCode, 'admin_action');

  // Disable other: subscription disabled + device revoked (account-level).
  const disabled = await h.call(`/api/admin/accounts/${other.accountId}/action`, {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId,
    body: { action: 'disable', reason: 'matrix' }
  });
  assert.equal(disabled.status, 200, disabled.text);
  assert.notEqual(h.exec('SELECT disabled_at FROM push_subscriptions WHERE id = ?', 'sub-other-01')[0].disabled_at, null);
  assert.equal(h.store.isActivePushSubscription('sub-other-01', 'device-other-01', h.clock.t), false);
});

test('idle boundary, passive heartbeat does not extend, real activity does', async () => {
  const { h, user } = await setup();
  const sessionId = liveSessions(h, user.accountId)[0].id;
  const t0 = h.clock.t;

  // Heartbeat at +13d: still valid, last_used_at unchanged.
  h.clock.t = t0 + 13 * DAY;
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 200);
  assert.equal(Number(liveSessions(h, user.accountId)[0].last_used_at), t0);
  assert.equal((await h.call('/api/accounts/security', { cookie: user.cookie, accountId: user.accountId })).status, 200);
  assert.equal(Number(liveSessions(h, user.accountId)[0].last_used_at), t0);

  // Exactly at the idle boundary the session is dead and revoked.
  h.clock.t = t0 + SESSION_IDLE_TIMEOUT_MS;
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 401);
  assert.equal(liveSessions(h, user.accountId).length, 0);
  assert.ok(sessionId);

  // One millisecond inside the boundary: alive; real activity extends it.
  const again = await login(h, 'remed_user');
  const t1 = h.clock.t;
  h.exec('UPDATE mao_account_sessions SET last_used_at = ? WHERE account_id = ? AND revoked_at IS NULL',
    t1 - SESSION_IDLE_TIMEOUT_MS + 1, user.accountId);
  assert.equal((await h.call('/api/accounts/me', { cookie: again.cookie, accountId: user.accountId })).status, 200);
  const real = await h.call('/api/voice-license/status', { cookie: again.cookie, accountId: user.accountId });
  assert.equal(real.status, 200, real.text);
  assert.equal(Number(liveSessions(h, user.accountId)[0].last_used_at), t1);
});

test('concurrent logins never exceed the session cap', async () => {
  const { h, user } = await setup();
  const attempts = await Promise.all(
    Array.from({ length: SESSION_MAX_ACTIVE_PER_ACCOUNT + 4 }, () =>
      h.call('/api/accounts/login', {
        method: 'POST', body: { identifier: 'remed_user', password: SENTINELS.password }
      }))
  );
  assert.ok(attempts.every(r => r.status === 200));
  assert.equal(liveSessions(h, user.accountId).length, SESSION_MAX_ACTIVE_PER_ACCOUNT);
});

test('password change is one transaction: credential version, token replacement, grace cleared', async () => {
  const { h, user } = await setup();
  const other = await login(h, 'remed_user');

  // Ordinary rotation first, so a previous token exists inside grace.
  h.exec('UPDATE mao_account_sessions SET rotated_at = ?, created_at = ? WHERE account_id = ?',
    h.clock.t - 25 * HOUR, h.clock.t - 25 * HOUR, user.accountId);
  const rotated = await h.call('/api/voice-license/status', { cookie: user.cookie, accountId: user.accountId });
  const rotatedCookie = h.cookieFrom(rotated);
  assert.ok(rotatedCookie && rotatedCookie !== user.cookie);

  // Change password presenting the previous (grace) token.
  const changed = await h.call('/api/accounts/password/change', {
    method: 'POST', cookie: user.cookie, accountId: user.accountId,
    body: {
      currentPassword: SENTINELS.password,
      newPassword: 'NewPassword-12345',
      confirmPassword: 'NewPassword-12345'
    }
  });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.json.tokenRotated, true);
  const freshCookie = h.cookieFrom(changed);
  assert.ok(freshCookie);
  // Every pre-change token is dead: previous, rotated-current, other session.
  for (const cookie of [user.cookie, rotatedCookie, other.cookie]) {
    assert.equal((await h.call('/api/accounts/me', { cookie, accountId: user.accountId })).status, 401);
  }
  assert.equal((await h.call('/api/accounts/me', { cookie: freshCookie, accountId: user.accountId })).status, 200);
  await login(h, 'remed_user', 'NewPassword-12345');

  // Credential-version conflict at the store boundary rolls back cleanly.
  const account = h.store.getMaoAccountById(user.accountId);
  const auditsBefore = Number(h.exec(
    "SELECT COUNT(*) AS n FROM mao_account_audit WHERE action = 'password_change'")[0].n);
  const conflict = h.store.updateMaoAccountPasswordAndRevokeOtherSessions({
    accountId: user.accountId,
    keepSessionId: liveSessions(h, user.accountId)[0].id,
    passwordSalt: 'conflict-salt-value',
    passwordHash: sha('conflict'),
    expectedPasswordSalt: account.password_salt,
    expectedPasswordHash: sha('stale-credential-version'),
    now: h.clock.t
  });
  assert.equal(conflict, false);
  assert.equal(h.store.getMaoAccountById(user.accountId).password_hash, account.password_hash);
  assert.equal(Number(h.exec(
    "SELECT COUNT(*) AS n FROM mao_account_audit WHERE action = 'password_change'")[0].n), auditsBefore);
});

test('concurrent password changes: exactly one wins', async () => {
  const { h, user } = await setup();
  const second = await login(h, 'remed_user');
  const attempt = (cookie, next) => h.call('/api/accounts/password/change', {
    method: 'POST', cookie, accountId: user.accountId,
    body: { currentPassword: SENTINELS.password, newPassword: next, confirmPassword: next }
  });
  const results = await Promise.all([
    attempt(user.cookie, 'WinnerPassword-A1'),
    attempt(second.cookie, 'WinnerPassword-B1')
  ]);
  assert.equal(results.filter(r => r.status === 200).length, 1, results.map(r => r.text).join(' | '));
  const winner = results[0].status === 200 ? 'WinnerPassword-A1' : 'WinnerPassword-B1';
  const loser = results[0].status === 200 ? 'WinnerPassword-B1' : 'WinnerPassword-A1';
  await login(h, 'remed_user', winner);
  const loserLogin = await h.call('/api/accounts/login', {
    method: 'POST', body: { identifier: 'remed_user', password: loser }
  });
  assert.equal(loserLogin.status, 401);
});

test('audit write failure rolls back logout and password change', async () => {
  const { h, user } = await setup();
  h.exec(`CREATE TRIGGER fail_logout_audit BEFORE INSERT ON mao_account_audit
          WHEN NEW.action = 'logout'
          BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END`);
  const out = await h.call('/api/accounts/logout', {
    method: 'POST', cookie: user.cookie, accountId: user.accountId, body: {}
  });
  assert.equal(out.status, 500, out.text);
  // Session was not revoked without its audit row.
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 200);
  h.exec('DROP TRIGGER fail_logout_audit');
  const retry = await h.call('/api/accounts/logout', {
    method: 'POST', cookie: user.cookie, accountId: user.accountId, body: {}
  });
  assert.equal(retry.status, 200, retry.text);
  assert.equal((await h.call('/api/accounts/me', { cookie: user.cookie, accountId: user.accountId })).status, 401);
});

test('bootstrap/enrollment closed config and logout with expired session', async () => {
  // No bootstrap secret configured and no admin yet.
  const closed = createHarness({
    env: fullEnv({ MAO_SUPER_ADMIN_BOOTSTRAP_SECRET: '', DEVICE_SECRET_PEPPER: '' })
  });
  const status = await closed.call('/api/admin/bootstrap/status');
  assert.equal(status.status, 200, status.text);
  assert.equal(status.json.configured, false);
  assert.equal(status.json.initialized, false);
  const boot = await closed.call('/api/admin/bootstrap', {
    method: 'POST',
    body: {
      bootstrapSecret: 'synthetic-bootstrap-attempt-value-123456',
      username: 'would_be_admin', password: SENTINELS.password,
      confirmPassword: SENTINELS.password, qqEmail: SENTINELS.email
    }
  });
  assert.equal(boot.status, 503, boot.text);
  assert.equal(boot.json.error.code, 'ADMIN_BOOTSTRAP_NOT_CONFIGURED');
  // Enrollment routes are closed unless explicitly enabled.
  for (const path of [
    '/api/accounts/enrollment/register',
    '/api/accounts/enrollment/email-verification/send',
    '/api/accounts/enrollment/activate'
  ]) {
    const r = await closed.call(path, { method: 'POST', body: {} });
    assert.equal(r.status, 404, path + ' ' + r.text);
    assert.equal(r.json.error.code, 'QA_ENROLLMENT_DISABLED');
  }

  // Logout with an expired session still clears the cookie.
  const { h, user } = await setup();
  h.exec('UPDATE mao_account_sessions SET expires_at = ? WHERE account_id = ?',
    h.clock.t - 1, user.accountId);
  const out = await h.call('/api/accounts/logout', {
    method: 'POST', cookie: user.cookie, accountId: user.accountId, body: {}
  });
  assert.equal(out.status, 200, out.text);
  assert.match(out.headers.get('set-cookie') || '', /MAO_SESSION=;.*Max-Age=0/);
  // Garbage cookie logout is also a clean clear, never an error.
  const garbage = await h.call('/api/accounts/logout', {
    method: 'POST', cookie: 'MAO_SESSION=garbage-token-value-1234567890', body: {}
  });
  assert.equal(garbage.status, 200, garbage.text);
  assert.match(garbage.headers.get('set-cookie') || '', /Max-Age=0/);
});

test('delegated mode: one me/security request costs exactly one authority call', async () => {
  const id = 'MAO-TESTADMIN000001';
  const token = randomBytes(32).toString('base64url');
  const state = { meCalls: 0 };
  const binding = {
    async fetch(request) {
      const pathname = new URL(request.url).pathname;
      if (pathname === '/api/admin/bootstrap/status') {
        return Response.json({ ok: true, initialized: true, configured: true });
      }
      if (pathname === '/api/accounts/login' && request.method === 'POST') {
        return Response.json(
          { ok: true, account: { id, username: 'cloud_admin_test', status: 'active', role: 'super_admin', founderNumber: '001' } },
          { headers: { 'set-cookie': 'MAO_SESSION=' + token + '; Path=/; Secure; HttpOnly; SameSite=Lax' } }
        );
      }
      if (pathname === '/api/accounts/me' && request.method === 'GET') {
        state.meCalls += 1;
        return Response.json({
          ok: true,
          account: { id, username: 'cloud_admin_test', status: 'active', role: 'super_admin', founderNumber: '001' }
        });
      }
      return Response.json({ ok: false }, { status: 404 });
    }
  };
  const h = createHarness({
    env: fullEnv({
      MAO_IDENTITY_MODE: 'delegated_preview',
      MAO_IDENTITY_AUTHORITY_MODE: 'existing_worker',
      MAO_IDENTITY_AUTHORITY: binding,
      MAO_EXPECTED_FOUNDER_ID: id
    })
  });
  const loginResult = await h.call('/api/accounts/login', {
    method: 'POST', body: { identifier: 'synthetic_identity', password: 'synthetic-password-only' }
  });
  assert.equal(loginResult.status, 200, loginResult.text);
  const cookie = h.cookieFrom(loginResult);

  state.meCalls = 0;
  const me = await h.call('/api/accounts/me', { cookie, accountId: id });
  assert.equal(me.status, 200, me.text);
  assert.equal(state.meCalls, 1, 'gate identity must be reused by context check and handler');

  state.meCalls = 0;
  const security = await h.call('/api/accounts/security', { cookie, accountId: id });
  assert.equal(security.status, 200, security.text);
  assert.equal(state.meCalls, 1);
});

test('0026 migration: stock rows, repeat start, interrupt rollback, old-code rollback and re-upgrade', () => {
  const db = new DatabaseSync(':memory:');
  const exec = (sql, ...params) => db.prepare(sql).all(...params).map(row => ({ ...row }));
  const before0026 = MIGRATIONS.filter(m => m.version !== '0026_account_session_hardening');
  applyMigrations(exec, 1000, null, before0026);
  // Stock rows written by the old code.
  exec(`INSERT INTO mao_accounts (id, username, username_key, password_salt, password_hash, role, status, created_at, updated_at)
        VALUES ('MAO-STOCKACCOUNT01', 'stock_user', 'stock_user', 'salt', 'hash', 'user', 'active', 1, 1)`);
  exec(`INSERT INTO mao_account_sessions (id, account_id, token_hash, created_at, expires_at, last_used_at)
        VALUES ('stock-session-0001', 'MAO-STOCKACCOUNT01', 'token-hash', 1, 9999999999999, 1)`);
  exec(`INSERT INTO devices (id, secret_hash, created_at, last_seen_at, user_id)
        VALUES ('stock-device-0001', 'hash', 1, 1, 'MAO-STOCKACCOUNT01')`);

  const only0026 = MIGRATIONS.filter(m => m.version === '0026_account_session_hardening');
  assert.deepEqual(applyMigrations(exec, 2000, null, MIGRATIONS), ['0026_account_session_hardening']);
  const session = exec('SELECT prev_token_hash, prev_expires_at, rotated_at FROM mao_account_sessions')[0];
  assert.deepEqual(
    [session.prev_token_hash, session.prev_expires_at, session.rotated_at],
    [null, null, null]
  );
  assert.equal(exec('SELECT session_id FROM devices')[0].session_id, null);
  // Repeat start is a no-op via the version ledger.
  assert.deepEqual(applyMigrations(exec, 3000, null, MIGRATIONS), []);

  // Interrupted migration rolls back DDL and ledger together.
  const db2 = new DatabaseSync(':memory:');
  const exec2 = (sql, ...params) => db2.prepare(sql).all(...params).map(row => ({ ...row }));
  applyMigrations(exec2, 1000, null, before0026);
  const interrupted = [{
    version: '0026_account_session_hardening',
    sql: only0026[0].sql + '\nALTER TABLE no_such_table ADD COLUMN boom TEXT;'
  }];
  assert.throws(() => applyMigrations(exec2, 2000, null, interrupted));
  const columns = exec2("SELECT name FROM pragma_table_info('mao_account_sessions')").map(r => r.name);
  assert.ok(!columns.includes('prev_token_hash'), 'partial DDL must roll back');
  assert.equal(
    exec2("SELECT COUNT(*) AS n FROM schema_migrations WHERE version = '0026_account_session_hardening'")[0].n,
    0
  );
  // Retry after interruption succeeds.
  assert.deepEqual(applyMigrations(exec2, 3000, null, MIGRATIONS), ['0026_account_session_hardening']);

  // Rollback to old code: added columns stay, old queries keep working,
  // data is not deleted, and re-upgrade is a ledger no-op.
  const oldRead = exec(
    'SELECT id, account_id, token_hash, expires_at, revoked_at FROM mao_account_sessions'
  );
  assert.equal(oldRead.length, 1);
  assert.equal(exec('SELECT COUNT(*) AS n FROM devices')[0].n, 1);
  assert.deepEqual(applyMigrations(exec, 4000, null, MIGRATIONS), []);
});

test('disable/restore/revoke audit: free text never persists, only reason code + counts', async () => {
  const { h, admin, user } = await setup();
  const SENTINEL = 'FREE-TEXT-SENTINEL-720-audit';
  const act = (action, body) => h.call(`/api/admin/accounts/${user.accountId}/action`, {
    method: 'POST', cookie: admin.cookie, accountId: admin.accountId,
    body: { action, ...body }
  });

  // Bogus code + free text on disable: code falls back, text is dropped.
  assert.equal((await act('disable', { reason: SENTINEL, reasonCode: 'not_a_code' })).status, 200);
  // A whitelisted code on restore is kept; free text still dropped.
  assert.equal((await act('restore', { reason: SENTINEL, reasonCode: 'security_review' })).status, 200);
  // Snake-case lookalike is not a whitelisted code on revoke.
  assert.equal((await act('revoke', { reason: SENTINEL, reasonCode: 'looks_like_a_code' })).status, 200);

  const rows = h.exec(
    `SELECT actor_account_id, target_account_id, action, detail_json, created_at
     FROM mao_account_audit WHERE target_account_id = ?
       AND action IN ('disable', 'restore', 'revoke') ORDER BY created_at ASC, rowid ASC`,
    user.accountId
  );
  assert.deepEqual(rows.map(r => r.action), ['disable', 'restore', 'revoke']);
  assert.deepEqual(rows.map(r => JSON.parse(r.detail_json).reasonCode),
    ['admin_action', 'security_review', 'admin_action']);
  for (const row of rows) {
    assert.equal(row.actor_account_id, admin.accountId);
    assert.equal(row.target_account_id, user.accountId);
    assert.ok(Number(row.created_at) > 0);
    const detail = JSON.parse(row.detail_json);
    assert.deepEqual(Object.keys(detail).sort(),
      ['reasonCode', 'revokedInvites', 'revokedSessions']);
    assert.ok(Number.isSafeInteger(detail.revokedSessions));
    assert.ok(Number.isSafeInteger(detail.revokedInvites));
  }
  // The sentinel appears nowhere in the audit table.
  const leaked = h.exec(
    'SELECT COUNT(*) AS n FROM mao_account_audit WHERE detail_json LIKE ?',
    '%' + SENTINEL + '%'
  )[0];
  assert.equal(Number(leaked.n), 0);

  // Storage-layer whitelist: even a direct caller cannot smuggle free text
  // or an unlisted code into an account-state audit row.
  h.store.insertMaoAccountAudit({
    actorAccountId: admin.accountId, targetAccountId: user.accountId,
    action: 'disable', now: h.clock.t,
    detail: { reason: SENTINEL, reasonCode: SENTINEL, note: SENTINEL, revokedSessions: 2 }
  });
  const direct = h.exec(
    "SELECT detail_json FROM mao_account_audit WHERE action = 'disable' ORDER BY rowid DESC LIMIT 1"
  )[0];
  assert.deepEqual(JSON.parse(direct.detail_json),
    { revokedSessions: 2, reasonCode: 'admin_action' });

  // Legacy rows written before this rule are not re-exposed by read APIs.
  h.exec(
    `INSERT INTO mao_account_audit (id, actor_account_id, target_account_id, action, detail_json, created_at)
     VALUES (?, ?, ?, 'disable', ?, ?)`,
    'audit_legacy720', admin.accountId, user.accountId,
    JSON.stringify({ reason: SENTINEL }), h.clock.t
  );
  for (const path of ['/api/admin/audit', `/api/admin/accounts/${user.accountId}/audit`]) {
    const res = await h.call(path, { cookie: admin.cookie, accountId: admin.accountId });
    assert.equal(res.status, 200, res.text);
    assert.ok(!res.text.includes(SENTINEL), path + ' must not expose legacy free text');
    assert.ok(!res.text.includes('"reason":'), path + ' must not return a reason field');
  }
});

test('0026 upgrade scrubs legacy free-text audit notes, keeps rows and codes', () => {
  const db = new DatabaseSync(':memory:');
  const exec = (sql, ...params) => db.prepare(sql).all(...params).map(row => ({ ...row }));
  const before0026 = MIGRATIONS.filter(m => m.version !== '0026_account_session_hardening');
  applyMigrations(exec, 1000, null, before0026);
  const seed = (id, action, detail) => exec(
    'INSERT INTO mao_account_audit (id, actor_account_id, target_account_id, action, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, 'MAO-ACTOR0000001', 'MAO-TARGET000001', action, detail, 1234
  );
  seed('audit_legacy_disable', 'disable', JSON.stringify({ reason: 'FREE-TEXT-SENTINEL-720', fromStatus: 'active', toStatus: 'disabled' }));
  seed('audit_legacy_revoke', 'revoke', JSON.stringify({ reason: 'FREE-TEXT-SENTINEL-720', reasonCode: 'admin_action' }));
  seed('audit_legacy_broken', 'restore', 'not json FREE-TEXT-SENTINEL-720');
  seed('audit_legacy_invite', 'invite_revoke', JSON.stringify({ inviteId: 'inv-1', sourceAction: 'disable' }));

  assert.deepEqual(applyMigrations(exec, 2000, null, MIGRATIONS),
    ['0026_account_session_hardening']);
  const rows = Object.fromEntries(exec(
    'SELECT id, detail_json FROM mao_account_audit ORDER BY id'
  ).map(r => [r.id, r.detail_json]));
  assert.deepEqual(JSON.parse(rows.audit_legacy_disable),
    { fromStatus: 'active', toStatus: 'disabled' });
  assert.deepEqual(JSON.parse(rows.audit_legacy_revoke), { reasonCode: 'admin_action' });
  // Invalid JSON cannot be scrubbed in place; it stays but read APIs mask it.
  assert.equal(rows.audit_legacy_broken, 'not json FREE-TEXT-SENTINEL-720');
  assert.deepEqual(JSON.parse(rows.audit_legacy_invite),
    { inviteId: 'inv-1', sourceAction: 'disable' });
  // Repeat start is a no-op and does not resurrect anything.
  assert.deepEqual(applyMigrations(exec, 3000, null, MIGRATIONS), []);
});
