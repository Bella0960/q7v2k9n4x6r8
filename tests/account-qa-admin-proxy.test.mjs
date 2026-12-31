import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountAuth } from '../worker/lib/account-auth.js';

const FOUNDER_ID = 'MAO-SYNTHFOUNDER001';
const TOKEN = 'syntheticQaTokenForContractTests123456789012345';
const ORIGIN = 'https://mao520.com';
const BRIDGE_SECRET = 'qa-admin-proxy-test-bridge-key-1234567890';

function fixture({ role = 'super_admin', disabled = false, wrongAuthority = false, wrongFounder = false, forgedFounderSession = false, authorityError = '', revokedSession = false } = {}) {
  const calls = [];
  const account = {
    id: role === 'super_admin' ? (forgedFounderSession ? 'MAO-SYNTHOTHER001' : FOUNDER_ID) : 'MAO-SYNTHACCOUNT001',
    username: 'testcreator',
    role,
    status: 'active',
    ...(role === 'super_admin' ? { founderNumber: '001' } : {})
  };
  const store = {
    accountReviewDevices: () => ({ activeDevices: 3, newDevices: 3 }),
    getMaoAccountSession: () => ({
      session_id: 'syntheticSession',
      account_id: account.id,
      username: account.username,
      role: account.role,
      status: 'active',
      session_revoked_at: revokedSession ? Date.now() : null,
      expires_at: Date.now() + 86400000
    }),
    touchMaoAccountSession: () => true
  };
  const binding = {
    async fetch(request) {
      const url = new URL(request.url);
      calls.push({
        path: url.pathname, search: url.search, method: request.method,
        authorization: request.headers.get('authorization'),
        cookie: request.headers.get('cookie'),
        origin: request.headers.get('origin'),
        body: request.method === 'POST' ? await request.text() : ''
      });
      if (url.pathname.startsWith('/api/admin/') && url.pathname !== '/api/admin/bootstrap/status' &&
          request.headers.get('x-mao-account-context') !== FOUNDER_ID) {
        return Response.json({ ok: false, error: { code: 'ACCOUNT_CONTEXT_REQUIRED' } }, { status: 409 });
      }
      if (url.pathname.startsWith('/api/admin/') && url.pathname !== '/api/admin/bootstrap/status' && authorityError === 'forbidden') {
        return Response.json({ ok: false, error: { code: 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY',
          message: '管理权限尚未接通' } }, {
          status: 403, headers: { 'set-cookie': 'MAO_SESSION=forbidden-cookie; HttpOnly' }
        });
      }
      if (url.pathname.startsWith('/api/admin/') && url.pathname !== '/api/admin/bootstrap/status' && authorityError === 'invalid') {
        return new Response('not-json', { status: 200, headers: { 'content-type': 'text/plain' } });
      }
      if (url.pathname.startsWith('/api/admin/') && url.pathname !== '/api/admin/bootstrap/status' && authorityError === 'offline') {
        throw new Error('synthetic QA identity connection loss');
      }
      if (url.pathname === '/api/accounts/me') {
        return Response.json({ ok: true, account });
      }
      if (url.pathname === '/api/admin/bootstrap/status') {
        assert.equal(request.headers.get('x-mao-identity-bridge'), null, 'isolated QA probe must not require the retired gateway secret');
        return Response.json({
          ok: true, identityMode: 'local',
          initialized: true, configured: true, bootstrapAllowed: true,
          qaIsolatedAuthority: !wrongAuthority, qaExpectedFounderId: wrongFounder ? 'MAO-SYNTHOTHER001' : FOUNDER_ID
        });
      }
      if (url.pathname === '/api/admin/accounts/' + FOUNDER_ID + '/detail') {
        return Response.json({ok:true,account:{id:FOUNDER_ID},securityReview:{
          sessions:[{current:true}], activeDevices:0, newDevices:0, warnings:[]
        }});
      }
      if (url.pathname === '/api/admin/accounts') {
        return Response.json({
          ok: true, accounts: [{ id: FOUNDER_ID, username: 'testcreator' }],
          page: { totalCount: 1, hasMore: false }, summary: { total: 1 }
        });
      }
      if (url.pathname === '/api/admin/invites' && request.method === 'POST') {
        return Response.json({ ok: true, inviteCode: 'synthetic-invite-only' }, { status: 201 });
      }
      if (/^\/api\/admin\/accounts\/MAO-[A-Z0-9]{12,24}\/(force-offline|sessions\/[A-Za-z0-9_-]{16,64}\/revoke)$/.test(url.pathname) &&
          request.method === 'POST') {
        if (authorityError === 'missing-route') {
          // An identity core that has not deployed this contract yet.
          return Response.json({ ok: false, error: { code: 'NO_ROUTE' } }, { status: 404 });
        }
        return Response.json({ ok: true, forcedOffline: true, revokedSessions: 2, revoked: true });
      }
      return Response.json({ ok: false, error: { code: 'NO_ROUTE' } }, { status: 404 });
    }
  };
  const env = {
    MAO_IDENTITY_MODE: 'delegated_preview',
    MAO_IDENTITY_AUTHORITY_MODE: 'existing_worker',
    MAO_QA_AUTHORITY_WORKER: 'maomao-identity-core',
    MAO_DELEGATED_ADMIN_MANAGEMENT_ENABLED: disabled ? 'false' : 'true',
    MAO_EXPECTED_FOUNDER_ID: FOUNDER_ID,
    MAO_IDENTITY_BRIDGE_SECRET: BRIDGE_SECRET,
    MAO_IDENTITY_AUTHORITY: binding
  };
  const auth = createAccountAuth({ store, env });
  async function invoke(path, method = 'GET', body) {
    const url = 'https://preview.mao520.com' + path;
    const request = new Request(url, {
      method,
      headers: {
        cookie: 'MAO_SESSION=' + TOKEN,
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return auth.handle(request, new URL(url).pathname, method);
  }
  return { calls, invoke };
}

test('isolated QA account directory uses server binding and never leaks authority cookies', async () => {
  const { calls, invoke } = fixture();
  const response = await invoke('/api/admin/accounts?limit=50');
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.accounts[0].id, FOUNDER_ID);
  assert.deepEqual(calls.map(call => call.path), [
    '/api/accounts/me', '/api/admin/bootstrap/status', '/api/admin/accounts'
  ]);
  const adminCall = calls[2];
  assert.equal(adminCall.search, '?limit=50');
  assert.equal(adminCall.authorization, 'Bearer ' + TOKEN);
  assert.equal(adminCall.cookie, null);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('isolated QA admin write requires founder session and is forwarded exactly once', async () => {
  const { calls, invoke } = fixture();
  const body = { targetAccountId: 'MAO-SYNTHACCOUNT001' };
  const response = await invoke('/api/admin/invites', 'POST', body);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).inviteCode, 'synthetic-invite-only');
  const writes = calls.filter(call => call.path === '/api/admin/invites');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].authorization, 'Bearer ' + TOKEN);
  assert.equal(writes[0].cookie, null);
  assert.equal(writes[0].origin, ORIGIN);
  assert.deepEqual(JSON.parse(writes[0].body), body);
});

test('delegated management switch and unlisted routes always fail closed', async () => {
  const disabled = fixture({ disabled: true });
  await assert.rejects(disabled.invoke('/api/admin/accounts'), error =>
    error.code === 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY');
  assert.equal(disabled.calls.length, 0);
  const unlisted = fixture();
  await assert.rejects(unlisted.invoke('/api/admin/bootstrap/unknown'), error =>
    error.code === 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY');
  assert.equal(unlisted.calls.length, 0);
});

test('an authority without the isolated QA founder proof cannot access admin data', async () => {
  const { calls, invoke } = fixture({ wrongAuthority: true });
  await assert.rejects(invoke('/api/admin/accounts'), error =>
    error.code === 'QA_ADMIN_AUTHORITY_UNAVAILABLE');
  assert.deepEqual(calls.map(call => call.path), [
    '/api/accounts/me', '/api/admin/bootstrap/status'
  ]);
});

test('a non-super-admin session never reaches an admin directory or mutation', async () => {
  const { calls, invoke } = fixture({ role: 'user' });
  await assert.rejects(invoke('/api/admin/accounts'), error =>
    error.code === 'ADMIN_ONLY');
  assert.deepEqual(calls.map(call => call.path), ['/api/accounts/me']);
});

test('a forwarded QA 403 stays an API permission error, never a login redirect', async () => {
  const { invoke } = fixture({ authorityError: 'forbidden' });
  const response = await invoke('/api/admin/accounts?limit=50');
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('location'), null);
});

test('malformed identity-core response fails closed instead of inventing admin data', async () => {
  const { invoke } = fixture({ authorityError: 'invalid' });
  await assert.rejects(invoke('/api/admin/accounts'), error =>
    error.code === 'QA_ADMIN_RESPONSE_INVALID');
});

test('ambiguous failure on a delegated admin write is not retried automatically', async () => {
  const { calls, invoke } = fixture({ authorityError: 'offline' });
  await assert.rejects(invoke('/api/admin/invites', 'POST', { targetAccountId: 'MAO-SYNTHACCOUNT001' }),
    error => error.code === 'QA_ADMIN_RESULT_UNCONFIRMED');
  assert.equal(calls.filter(call => call.path === '/api/admin/invites').length, 1);
});

test('revoked QA session cannot reach the central admin service', async () => {
  const { calls, invoke } = fixture({ revokedSession: true });
  await assert.rejects(invoke('/api/admin/accounts'), error =>
    error.code === 'ACCOUNT_SESSION_REQUIRED');
  assert.equal(calls.length, 0);
});

test('a misbound authority with the wrong founder ID cannot receive privileged reads or writes', async () => {
  const { calls, invoke } = fixture({ wrongFounder: true });
  for (const method of ['GET', 'POST']) {
    await assert.rejects(
      invoke(method === 'GET' ? '/api/admin/accounts' : '/api/admin/invites', method,
        method === 'POST' ? { targetAccountId: 'MAO-SYNTHACCOUNT001' } : undefined),
      error => error.code === 'QA_ADMIN_AUTHORITY_UNAVAILABLE'
    );
  }
  assert.equal(calls.filter(call => call.path === '/api/admin/accounts' ||
    call.path === '/api/admin/invites').length, 0);
});


test('a forged super-admin role under another UID is rejected before the isolated authority is contacted', async () => {
  const { calls, invoke } = fixture({ forgedFounderSession: true });
  await assert.rejects(invoke('/api/admin/accounts'), error =>
    error.code === 'QA_FOUNDER_MISMATCH');
  await assert.rejects(invoke('/api/admin/invites', 'POST', {
    targetAccountId: 'MAO-SYNTHACCOUNT001',
    uid: FOUNDER_ID
  }), error => error.code === 'QA_FOUNDER_MISMATCH');
  // The identity core may answer a read-only /me call; no manager endpoints
  // or mutations are reachable even if the client claims the founder UID.
  assert.deepEqual(calls.map(call => call.path), ['/api/accounts/me', '/api/accounts/me']);
});

test('force-offline and single-session revoke forward to the identity core exactly once', async () => {
  const { calls, invoke } = fixture();
  const target = 'MAO-SYNTHACCOUNT001';
  const forced = await invoke('/api/admin/accounts/' + target + '/force-offline', 'POST',
    { reasonCode: 'admin_action' });
  assert.equal(forced.status, 200);
  assert.equal((await forced.json()).forcedOffline, true);
  const sessionId = 'syntheticSession0001';
  const revoked = await invoke(
    '/api/admin/accounts/' + target + '/sessions/' + sessionId + '/revoke', 'POST', {});
  assert.equal(revoked.status, 200);
  const writes = calls.filter(call => call.method === 'POST' &&
    call.path.startsWith('/api/admin/accounts/'));
  assert.deepEqual(writes.map(call => call.path), [
    '/api/admin/accounts/' + target + '/force-offline',
    '/api/admin/accounts/' + target + '/sessions/' + sessionId + '/revoke'
  ]);
  assert.deepEqual(JSON.parse(writes[0].body), { reasonCode: 'admin_action' });
  assert.ok(writes.every(call => call.authorization === 'Bearer ' + TOKEN && call.cookie === null));
});

test('an identity core without the force-offline contract surfaces 404, never fake success', async () => {
  const { invoke } = fixture({ authorityError: 'missing-route' });
  const response = await invoke(
    '/api/admin/accounts/MAO-SYNTHACCOUNT001/force-offline', 'POST',
    { reasonCode: 'admin_action' });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).ok, false);
});

test('delegated review combines central sessions with local devices once', async () => {
  const {invoke,calls} = fixture();
  const path = '/api/admin/accounts/' + FOUNDER_ID + '/detail';
  const res = await invoke(path);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const {securityReview} = await res.json();
  assert.equal(securityReview.activeDevices, 3);
  assert.deepEqual(securityReview.warnings, ['new-device-burst']);
  assert.deepEqual(securityReview.sessions, [{current:true}]);
  assert.equal(calls.filter(x=>x.path===path).length, 1);
});
