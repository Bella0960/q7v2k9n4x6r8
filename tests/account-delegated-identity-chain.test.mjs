import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from '../worker/lib/migrations.js';
import { createStore } from '../worker/lib/store.js';
import { createAccountAuth } from '../worker/lib/account-auth.js';

// B01-01 委托身份链路：真实迁移 + 真实 store + 合成账号。
// 不连接生产、不写入真实账号，只验证 fail-closed 与唯一 001 规则。
const ORIGIN = 'https://mao.test';
const FOUNDER = 'MAO-SYNTHFOUNDER001';
const USER_A = 'MAO-SYNTHACCOUNTA01';
const USER_B = 'MAO-SYNTHACCOUNTB01';
const SYNTH_PASSWORD = 'synthetic-password-123456';

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  });
}

function loginCookie(token) {
  return 'MAO_SESSION=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax';
}

function createAuthority() {
  const state = {
    accounts: {},
    tokens: {},
    loginTokens: {},
    loginError: null,
    statusError: null,
    statusHangs: false,
    logoutThrows: false,
    pendingEmails: {},
    calls: []
  };
  return {
    state,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const authorization = String(request.headers.get('authorization') || '');
      state.calls.push({ path, method: request.method, authorization });
      if (path === '/api/accounts/login') {
        const body = await request.json();
        if (state.loginError) return jsonResponse(state.loginError.body, state.loginError.status);
        const account = state.accounts[body.identifier];
        if (!account) return jsonResponse({ ok: false, error: { code: 'LOGIN_FAILED' } }, 401);
        const token = state.loginTokens[body.identifier];
        return jsonResponse({ ok: true, account }, 200, { 'set-cookie': loginCookie(token) });
      }
      if (path === '/api/accounts/me') {
        if (state.statusHangs) {
          return new Promise((resolve, reject) => {
            request.signal.addEventListener('abort', () => reject(new Error('authority aborted')));
          });
        }
        if (state.statusError) return jsonResponse(state.statusError.body, state.statusError.status);
        const token = authorization.replace(/^Bearer /, '');
        const account = state.tokens[token];
        if (!account) return jsonResponse({ ok: false, error: { code: 'LOGIN_REQUIRED' } }, 401);
        return jsonResponse({ ok: true, account, capabilities: { emailChange: account.emailChangeEnabled === true } });
      }
      if (path === '/api/accounts/email/change/send') {
        const token = authorization.replace(/^Bearer /, '');
        const account = state.tokens[token];
        if (!account) return jsonResponse({ ok: false, error: { code: 'LOGIN_REQUIRED' } }, 401);
        const body = await request.json();
        state.calls[state.calls.length - 1].body = body;
        if (account.emailChangeEnabled !== true) return jsonResponse({ ok: false, error: { code: 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY' } }, 403);
        state.pendingEmails[token] = body.qqEmail;
        return jsonResponse({ ok: true, sent: true, expiresIn: 300, retryAfter: 60 });
      }
      if (path === '/api/accounts/email/change/confirm') {
        const token = authorization.replace(/^Bearer /, '');
        const account = state.tokens[token];
        if (!account) return jsonResponse({ ok: false, error: { code: 'LOGIN_REQUIRED' } }, 401);
        const body = await request.json();
        state.calls[state.calls.length - 1].body = body;
        if (state.pendingEmails[token] !== body.qqEmail || body.emailCode !== '123456') {
          return jsonResponse({ ok: false, error: { code: 'EMAIL_CODE_INVALID', message: '邮箱验证码不正确' } }, 400);
        }
        account.qqEmail = body.qqEmail;
        account.qqEmailVerified = true;
        delete state.pendingEmails[token];
        return jsonResponse({ ok: true, changed: true, account });
      }
      if (path === '/api/accounts/logout') {
        if (state.logoutThrows) throw new Error('authority offline');
        return jsonResponse({ ok: true, loggedOut: true });
      }
      return jsonResponse({ ok: false, error: { code: 'NOT_FOUND' } }, 404);
    }
  };
}

function createHarness(authority, envOverrides = {}) {
  const db = new DatabaseSync(':memory:');
  const exec = (sql, ...params) => db.prepare(sql).all(...params).map(row => ({ ...row }));
  const clock = { t: 1_800_000_000_000 };
  const now = () => clock.t;
  const env = {
    MAO_IDENTITY_MODE: 'delegated_preview',
    MAO_IDENTITY_AUTHORITY_MODE: 'existing_worker',
    MAO_QA_AUTHORITY_WORKER: 'maomao-identity-core',
    MAO_EXPECTED_FOUNDER_ID: FOUNDER,
    MAO_IDENTITY_AUTHORITY: authority,
    ...envOverrides
  };
  applyMigrations(exec, now());
  const store = createStore(exec);
  const auth = createAccountAuth({ store, env, now });
  return { db, exec, store, auth, env, clock };
}

function request(path, { method = 'GET', cookie = '', body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (method !== 'GET') {
    headers.origin = ORIGIN;
    if (body !== undefined) headers['content-type'] = 'application/json';
  }
  return new Request(ORIGIN + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function cookieToken(response) {
  const raw = response.headers.get('set-cookie') || '';
  const match = /MAO_SESSION=([^;]*)/.exec(raw);
  return match ? match[1] : '';
}

function countRows(exec, table) {
  return exec('SELECT COUNT(*) AS total FROM ' + table)[0].total;
}

async function signIn(auth, identifier) {
  const response = await auth.handle(
    request('/api/accounts/login', {
      method: 'POST',
      body: { identifier, password: SYNTH_PASSWORD }
    }),
    '/api/accounts/login',
    'POST'
  );
  assert.equal(response.status, 200);
  const token = cookieToken(response);
  assert.match(token, /^[A-Za-z0-9_-]{32,128}$/);
  return { token, cookie: 'MAO_SESSION=' + token };
}

test('delegated login imports the synthetic account and revalidates every request', async () => {
  const authority = createAuthority();
  authority.state.accounts.founder = { id: FOUNDER, username: 'founder', role: 'super_admin', status: 'active', founderNumber: '001' };
  authority.state.loginTokens.founder = 'F'.repeat(40);
  authority.state.tokens['F'.repeat(40)] = authority.state.accounts.founder;
  const { auth, exec } = createHarness(authority);

  const { token, cookie } = await signIn(auth, 'founder');
  assert.equal(token, 'F'.repeat(40), 'browser cookie mirrors the authority session token');
  assert.equal(countRows(exec, 'mao_accounts'), 1);
  assert.equal(countRows(exec, 'mao_account_sessions'), 1);
  const me = await auth.handle(request('/api/accounts/me', { cookie }), '/api/accounts/me', 'GET');
  assert.equal(me.status, 200);
  assert.equal((await me.json()).account.id, FOUNDER);
  assert.ok(authority.state.calls.some(call => call.path === '/api/accounts/me' &&
    call.authorization === 'Bearer ' + token), 'authority must confirm the identity on /me');
});

test('delegated login rejects bad credentials before creating a local session', async () => {
  const authority = createAuthority();
  authority.state.loginError = { status: 401, body: { ok: false, error: { code: 'LOGIN_FAILED' } } };
  const { auth, exec } = createHarness(authority);
  await assert.rejects(
    auth.handle(request('/api/accounts/login', {
      method: 'POST', body: { identifier: 'founder', password: SYNTH_PASSWORD }
    }), '/api/accounts/login', 'POST'),
    error => error.status === 401 && error.code === 'LOGIN_FAILED'
  );
  assert.equal(countRows(exec, 'mao_accounts'), 0);
  assert.equal(countRows(exec, 'mao_account_sessions'), 0);
});

test('authority identity changes are denied without touching the local session', async () => {
  const authority = createAuthority();
  const account = { id: USER_A, username: 'alpha', role: 'user', status: 'active' };
  authority.state.accounts.alpha = account;
  authority.state.loginTokens.alpha = 'A'.repeat(40);
  authority.state.tokens['A'.repeat(40)] = account;
  const { auth, store, exec } = createHarness(authority);
  const { cookie } = await signIn(auth, 'alpha');

  let touches = 0;
  const touch = store.touchMaoAccountSession.bind(store);
  store.touchMaoAccountSession = (...args) => { touches++; return touch(...args); };

  const variants = [
    { ...account, id: USER_B },
    { ...account, role: 'super_admin', id: FOUNDER, founderNumber: '001' },
    { ...account, username: 'renamed' }
  ];
  for (const variant of variants) {
    authority.state.tokens['A'.repeat(40)] = variant;
    await assert.rejects(
      auth.handle(request('/api/accounts/me', { cookie }), '/api/accounts/me', 'GET'),
      error => error.status === 403 && error.code === 'IDENTITY_AUTHORITY_CHANGED',
      'identity mismatch must fail closed: ' + JSON.stringify(variant)
    );
  }
  assert.equal(touches, 0, 'a rejected identity must never refresh the local session');
  assert.equal(countRows(exec, 'mao_accounts'), 1);
});

test('a centrally expired or revoked session is rejected as LOGIN_REQUIRED', async () => {
  const authority = createAuthority();
  const account = { id: USER_A, username: 'alpha', role: 'user', status: 'active' };
  authority.state.accounts.alpha = account;
  authority.state.loginTokens.alpha = 'A'.repeat(40);
  authority.state.tokens['A'.repeat(40)] = account;
  const { auth } = createHarness(authority);
  const { cookie } = await signIn(auth, 'alpha');

  authority.state.statusError = { status: 401, body: { ok: false, error: { code: 'LOGIN_REQUIRED' } } };
  await assert.rejects(
    auth.handle(request('/api/accounts/me', { cookie }), '/api/accounts/me', 'GET'),
    error => error.status === 401 && error.code === 'LOGIN_REQUIRED'
  );
});

test('a hung authority times out and the request fails closed', async () => {
  const authority = createAuthority();
  const account = { id: USER_A, username: 'alpha', role: 'user', status: 'active' };
  authority.state.accounts.alpha = account;
  authority.state.loginTokens.alpha = 'A'.repeat(40);
  authority.state.tokens['A'.repeat(40)] = account;
  const { auth, store } = createHarness(authority, { MAO_IDENTITY_AUTHORITY_TIMEOUT_MS: '100' });
  const { cookie } = await signIn(auth, 'alpha');

  let touches = 0;
  const touch = store.touchMaoAccountSession.bind(store);
  store.touchMaoAccountSession = (...args) => { touches++; return touch(...args); };
  authority.state.statusHangs = true;
  const started = Date.now();
  await assert.rejects(
    auth.handle(request('/api/accounts/me', { cookie }), '/api/accounts/me', 'GET'),
    error => error.status === 503 && error.code === 'IDENTITY_AUTHORITY_OFFLINE'
  );
  assert.ok(Date.now() - started < 2000, 'timeout must not wait for the default five seconds');
  assert.equal(touches, 0, 'an unconfirmed identity must not be treated as authenticated');
});

test('an invalid authority account payload fails closed', async () => {
  const authority = createAuthority();
  const account = { id: USER_A, username: 'alpha', role: 'user', status: 'active' };
  authority.state.accounts.alpha = account;
  authority.state.loginTokens.alpha = 'A'.repeat(40);
  authority.state.tokens['A'.repeat(40)] = account;
  const { auth } = createHarness(authority);
  const { cookie } = await signIn(auth, 'alpha');

  for (const invalid of [
    { ...account, role: 'super_admin' },
    { ...account, role: 'user', founderNumber: '001' },
    { ...account, id: 'not-an-account-id' },
    { ...account, status: 'pending' }
  ]) {
    authority.state.tokens['A'.repeat(40)] = invalid;
    await assert.rejects(
      auth.handle(request('/api/accounts/me', { cookie }), '/api/accounts/me', 'GET'),
      error => error.status === 503 && error.code === 'IDENTITY_AUTHORITY_INVALID'
    );
  }
});

test('two synthetic accounts stay isolated and a crossed token cannot read the other account', async () => {
  const authority = createAuthority();
  const alpha = { id: USER_A, username: 'alpha', role: 'user', status: 'active' };
  const beta = { id: USER_B, username: 'beta', role: 'user', status: 'active' };
  authority.state.accounts.alpha = alpha;
  authority.state.accounts.beta = beta;
  authority.state.loginTokens.alpha = 'A'.repeat(40);
  authority.state.loginTokens.beta = 'B'.repeat(40);
  authority.state.tokens['A'.repeat(40)] = alpha;
  authority.state.tokens['B'.repeat(40)] = beta;
  const { auth } = createHarness(authority);

  const first = await signIn(auth, 'alpha');
  const second = await signIn(auth, 'beta');
  const read = async cookie => {
    const response = await auth.handle(request('/api/accounts/me', { cookie }), '/api/accounts/me', 'GET');
    return (await response.json()).account.id;
  };
  assert.equal(await read(first.cookie), USER_A);
  assert.equal(await read(second.cookie), USER_B);

  // 中央服务若把 A 的令牌识别成 B，局部会话绝不能放行。
  authority.state.tokens['A'.repeat(40)] = beta;
  await assert.rejects(
    auth.handle(request('/api/accounts/me', { cookie: first.cookie }), '/api/accounts/me', 'GET'),
    error => error.status === 403 && error.code === 'IDENTITY_AUTHORITY_CHANGED'
  );
  assert.equal(await read(second.cookie), USER_B, 'the other account remains unaffected');
});

test('unique founder 001 is required for both admin and non-admin identities', async () => {
  const authority = createAuthority();
  authority.state.loginTokens.admin = 'D'.repeat(40);
  authority.state.loginTokens.user = 'U'.repeat(40);
  const { auth, exec } = createHarness(authority);

  authority.state.accounts.admin = { id: USER_A, username: 'admin_impostor', role: 'super_admin', status: 'active', founderNumber: '001' };
  await assert.rejects(
    auth.handle(request('/api/accounts/login', {
      method: 'POST', body: { identifier: 'admin', password: SYNTH_PASSWORD }
    }), '/api/accounts/login', 'POST'),
    error => error.status === 403 && error.code === 'QA_FOUNDER_MISMATCH'
  );

  authority.state.accounts.user = { id: FOUNDER, username: 'founder_as_user', role: 'user', status: 'active' };
  await assert.rejects(
    auth.handle(request('/api/accounts/login', {
      method: 'POST', body: { identifier: 'user', password: SYNTH_PASSWORD }
    }), '/api/accounts/login', 'POST'),
    error => error.status === 403 && error.code === 'QA_FOUNDER_MISMATCH'
  );
  assert.equal(countRows(exec, 'mao_accounts'), 0, 'rejected identities never reach the local store');
  assert.ok(authority.state.calls.some(call => call.path === '/api/accounts/logout'),
    'unused central sessions must be revoked after a rejected login');
});

test('a second founder identity conflicts without overwriting the existing admin', async () => {
  const authority = createAuthority();
  authority.state.accounts.founder = { id: FOUNDER, username: 'founder', role: 'super_admin', status: 'active', founderNumber: '001' };
  authority.state.loginTokens.founder = 'F'.repeat(40);
  const { auth, store, exec } = createHarness(authority);
  assert.ok(store.importMaoDelegatedAccount({
    id: 'MAO-SYNTHSUPER0001', username: 'existing_founder', role: 'super_admin',
    passwordSalt: 'salt', passwordHash: 'hash', now: 1_800_000_000_000
  }));
  await assert.rejects(
    auth.handle(request('/api/accounts/login', {
      method: 'POST', body: { identifier: 'founder', password: SYNTH_PASSWORD }
    }), '/api/accounts/login', 'POST'),
    error => error.status === 409 && error.code === 'DELEGATED_IDENTITY_CONFLICT'
  );
  const rows = exec('SELECT id, username, role FROM mao_accounts');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'MAO-SYNTHSUPER0001');
  assert.equal(rows[0].username, 'existing_founder');
  assert.ok(authority.state.calls.some(call => call.path === '/api/accounts/logout' &&
    call.authorization === 'Bearer ' + 'F'.repeat(40)), 'the unused central session must be revoked');
});


test('delegated email editing is proxied to the central authority without copying email into preview storage', async () => {
  const authority = createAuthority();
  const account = {
    id: USER_A, username: 'alpha', role: 'user', status: 'active',
    qqEmail: 'old.address@qq.com', qqEmailVerified: true, emailChangeEnabled: true
  };
  authority.state.accounts.alpha = account;
  authority.state.loginTokens.alpha = 'A'.repeat(40);
  authority.state.tokens['A'.repeat(40)] = account;
  const { auth, exec } = createHarness(authority);
  const { cookie, token } = await signIn(auth, 'alpha');

  const me = await auth.handle(request('/api/accounts/me', { cookie }), '/api/accounts/me', 'GET');
  assert.equal(me.status, 200);
  const mePayload = await me.json();
  assert.equal(mePayload.account.qqEmail, 'old.address@qq.com');
  assert.equal(mePayload.capabilities.emailChange, true);

  const sent = await auth.handle(request('/api/accounts/email/change/send', {
    method: 'POST', cookie, body: { qqEmail: 'new.address@qq.com' }
  }), '/api/accounts/email/change/send', 'POST');
  assert.equal(sent.status, 200);
  assert.equal((await sent.json()).sent, true);
  assert.ok(authority.state.calls.some(call =>
    call.path === '/api/accounts/email/change/send' &&
    call.authorization === 'Bearer ' + token &&
    call.body?.qqEmail === 'new.address@qq.com'
  ));

  const wrong = await auth.handle(request('/api/accounts/email/change/confirm', {
    method: 'POST', cookie, body: { qqEmail: 'new.address@qq.com', emailCode: '000000' }
  }), '/api/accounts/email/change/confirm', 'POST');
  assert.equal(wrong.status, 400);
  assert.equal((await wrong.json()).error.code, 'EMAIL_CODE_INVALID');
  assert.equal(account.qqEmail, 'old.address@qq.com');

  const changed = await auth.handle(request('/api/accounts/email/change/confirm', {
    method: 'POST', cookie, body: { qqEmail: 'new.address@qq.com', emailCode: '123456' }
  }), '/api/accounts/email/change/confirm', 'POST');
  assert.equal(changed.status, 200);
  const payload = await changed.json();
  assert.equal(payload.changed, true);
  assert.equal(payload.account.qqEmail, 'new.address@qq.com');
  assert.equal(payload.account.qqEmailVerified, true);
  assert.equal(exec('SELECT qq_email FROM mao_accounts WHERE id = ?', USER_A)[0].qq_email, null,
    'preview database must not persist the central mailbox');
});

test('delegated email editing stays read-only until the authority advertises the capability', async () => {
  const authority = createAuthority();
  const account = { id: USER_A, username: 'alpha', role: 'user', status: 'active', emailChangeEnabled: false };
  authority.state.accounts.alpha = account;
  authority.state.loginTokens.alpha = 'A'.repeat(40);
  authority.state.tokens['A'.repeat(40)] = account;
  const { auth } = createHarness(authority);
  const { cookie } = await signIn(auth, 'alpha');

  const me = await auth.handle(request('/api/accounts/me', { cookie }), '/api/accounts/me', 'GET');
  assert.equal((await me.json()).capabilities.emailChange, false);
  await assert.rejects(
    auth.handle(request('/api/accounts/email/change/send', {
      method: 'POST', cookie, body: { qqEmail: 'blocked.address@qq.com' }
    }), '/api/accounts/email/change/send', 'POST'),
    error => error.status === 403 && error.code === 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY'
  );
  assert.equal(authority.state.calls.some(call => call.path === '/api/accounts/email/change/send'), false,
    'unsupported central operations must not be attempted');
});

test('repeated delegated login keeps one identity and logout reports authority confirmation', async () => {
  const authority = createAuthority();
  const account = { id: USER_A, username: 'alpha', role: 'user', status: 'active' };
  authority.state.accounts.alpha = account;
  authority.state.loginTokens.alpha = 'A'.repeat(40);
  authority.state.tokens['A'.repeat(40)] = account;
  const { auth, exec } = createHarness(authority);

  const first = await signIn(auth, 'alpha');
  // 每次真实登录都会由权威服务签发新的会话令牌。
  authority.state.loginTokens.alpha = 'C'.repeat(40);
  authority.state.tokens['C'.repeat(40)] = account;
  const second = await signIn(auth, 'alpha');
  assert.equal(countRows(exec, 'mao_accounts'), 1, 'the same authority identity must not duplicate a local account');
  assert.equal(countRows(exec, 'mao_account_sessions'), 2);

  const logout = await auth.handle(request('/api/accounts/logout', { method: 'POST', cookie: first.cookie }),
    '/api/accounts/logout', 'POST');
  assert.equal(logout.status, 200);
  assert.deepEqual(await logout.json(), { ok: true, loggedOut: true, authoritySessionRevoked: true });
  await assert.rejects(
    auth.handle(request('/api/accounts/me', { cookie: first.cookie }), '/api/accounts/me', 'GET'),
    error => error.status === 401 && error.code === 'LOGIN_REQUIRED'
  );
  assert.equal((await auth.handle(request('/api/accounts/me', { cookie: second.cookie }),
    '/api/accounts/me', 'GET')).status, 200, 'the other device session is untouched');

  authority.state.logoutThrows = true;
  const unconfirmed = await auth.handle(request('/api/accounts/logout', { method: 'POST', cookie: second.cookie }),
    '/api/accounts/logout', 'POST');
  assert.deepEqual(await unconfirmed.json(), { ok: true, loggedOut: true, authoritySessionRevoked: false });
});
