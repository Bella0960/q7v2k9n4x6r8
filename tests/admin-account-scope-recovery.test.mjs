import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const admin = readFileSync(new URL('../admin/admin-center.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');

function makeInit({ scopedId = '', serverAccount = null, apiError = null, nextScopedId = scopedId } = {}) {
  const start = admin.indexOf('  async function init() {');
  const end = admin.indexOf('\n\n  init();', start);
  assert.ok(start >= 0 && end > start, 'admin init contract exists');
  // 行为级保真：直接执行 admin-center.js 里真实的 401 会话失效分类器，
  // 而不是用 () => false 替身，这样撤销/过期会话的跳转是被真实代码驱动的。
  const expiryStart = admin.indexOf('  function isConfirmedSessionExpired(error) {');
  const expiryEnd = admin.indexOf('\n  }', expiryStart);
  assert.ok(expiryStart >= 0 && expiryEnd > expiryStart, 'real session expiry classifier exists');
  const isConfirmedSessionExpired = new Function(
    'return (' + admin.slice(expiryStart, expiryEnd + 4) + ');'
  )();
  const factory = new Function('pageAccountContext', 'api', '$', 'refreshAll',
    'loadOverviewDetails', 'hideError', 'showError', 'window', 'el', 'isConfirmedSessionExpired',
    'let initializing = false;\n' + admin.slice(start, end) + '\nreturn init;');
  const apiCalls = [];
  const errors = [];
  const redirects = [];
  let refreshes = 0, overviews = 0;
  const elements = new Map();
  const $ = id => {
    if (!elements.has(id)) elements.set(id, {
      textContent: '',
      replaceChildren() {}
    });
    return elements.get(id);
  };
  const init = factory(
    () => apiCalls.length ? nextScopedId : scopedId,
    async path => {
      apiCalls.push(path);
      if (apiError) throw apiError;
      return { account: serverAccount };
    },
    $, async () => { refreshes++; },
    async () => { overviews++; },
    () => {}, message => errors.push(String(message)),
    {
      location: {
        search: '',
        replace: path => redirects.push(path)
      }
    },
    () => ({ textContent: '' }),
    isConfirmedSessionExpired
  );
  return { init, apiCalls, errors, redirects,
    stats: () => ({ refreshes, overviews }) };
}

test('no injected account context fails closed before any private API read', async () => {
  const app = makeInit({ scopedId: '' });
  await app.init();
  assert.deepEqual(app.apiCalls, []);
  assert.deepEqual(app.redirects, []);
  assert.match(app.errors.at(-1), /服务器注入的账号上下文/);
  assert.equal(app.stats().refreshes, 0);
});

test('verified founder with matching page scope loads management workspace', async () => {
  const id = 'MAO-SYNTHETICFOUNDER01';
  const app = makeInit({
    scopedId: id,
    serverAccount: { id, role: 'super_admin', status: 'active' }
  });
  await app.init();
  assert.deepEqual(app.apiCalls, ['/api/accounts/me']);
  assert.deepEqual(app.errors, []);
  assert.deepEqual(app.redirects, []);
  assert.deepEqual(app.stats(), { refreshes: 1, overviews: 1 });
});

test('a different logged-in account cannot reuse old founder page scope', async () => {
  const app = makeInit({
    scopedId: 'MAO-SYNTHETICFOUNDER01',
    serverAccount: { id: 'MAO-SYNTHETICOTHER01', role: 'super_admin', status: 'active' }
  });
  await app.init();
  assert.equal(app.stats().refreshes, 0);
  assert.match(app.errors.at(-1), /账号上下文与当前登录账号不一致/);
});

test('non-admin account still cannot enter management center', async () => {
  const id = 'MAO-SYNTHETICREGULAR01';
  const app = makeInit({ scopedId: id,
    serverAccount: { id, role: 'user', status: 'active' } });
  await app.init();
  assert.deepEqual(app.redirects, ['/account/index.html?admin=1']);
  assert.equal(app.stats().refreshes, 0);
});

test('missing scope notice leads to existing same-origin login, never desktop loop or account guessing', () => {
  const start = admin.indexOf('  function showError(message, retry) {');
  const end = admin.indexOf('\n\n  function hideError()', start);
  const src = admin.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(src, /登录已有账号/);
  assert.match(src, /\/account\/index\.html\?admin=1/);
  assert.doesNotMatch(src, /location\.assign\('\/index\.html'\)/);
  assert.doesNotMatch(src.replace(/\/\/[^\n]*/g, ''), /localStorage|sessionStorage|document\.cookie/);
  assert.match(worker, /return redirectToVerifiedLogin\(url/);
  assert.match(worker, /const isProtectedDocument = isHtmlDocument && !isPublicAccountDocument/);
  assert.match(worker, /if \(isProtectedDocument && request\.method !== 'GET' && request\.method !== 'HEAD'\)/);
  assert.match(worker, /if \(isProtectedDocument && authorizedAccount\)/);
  assert.match(worker, /request\.method === 'HEAD'/);
  assert.match(worker, /'cache-control': 'no-store'/);
});

test('incomplete identity responses offer retry without redirecting or loading private data', async () => {
  const id = 'MAO-SYNTHETICFOUNDER01';
  for (const serverAccount of [null, {}, { id, role: 'super_admin' }]) {
    const app = makeInit({ scopedId: id, serverAccount });
    await app.init();
    assert.deepEqual(app.redirects, []);
    assert.deepEqual(app.stats(), { refreshes: 0, overviews: 0 });
    assert.match(app.errors.at(-1), /未返回可验证的登录状态/);
  }
});

// ---- B01-05 追加：未登录、撤销会话、禁用账号、网络失败与审计脱敏的行为级覆盖 ----

function authError(status, code) {
  const error = new Error(code);
  error.status = status;
  error.code = code;
  return error;
}

test('a not-logged-in session goes to the real sign-in instead of an admin error loop', async () => {
  const id = 'MAO-SYNTHETICFOUNDER01';
  const app = makeInit({ scopedId: id, apiError: authError(401, 'LOGIN_REQUIRED') });
  await app.init();
  assert.deepEqual(app.apiCalls, ['/api/accounts/me']);
  assert.deepEqual(app.redirects, ['/account/index.html?admin=1']);
  assert.equal(app.stats().refreshes, 0, 'a 401 must never load management data');
});

test('a revoked or expired session redirects to sign-in without private reads', async () => {
  const id = 'MAO-SYNTHETICFOUNDER01';
  const app = makeInit({ scopedId: id, apiError: authError(401, 'ACCOUNT_SESSION_REQUIRED') });
  await app.init();
  assert.deepEqual(app.redirects, ['/account/index.html?admin=1']);
  assert.equal(app.stats().refreshes, 0);
});

test('a disabled or revoked account lands on the disabled notice, never the workspace', async () => {
  const id = 'MAO-SYNTHETICFOUNDER01';
  const app = makeInit({ scopedId: id, apiError: authError(403, 'ACCOUNT_DISABLED') });
  await app.init();
  assert.deepEqual(app.apiCalls, ['/api/accounts/me']);
  assert.deepEqual(app.redirects, ['/account/index.html?disabled=1']);
  assert.equal(app.stats().refreshes, 0);
});

test('a plain active account is redirected out before any management read', async () => {
  const id = 'MAO-SYNTHETICREGULAR01';
  const app = makeInit({
    scopedId: id,
    serverAccount: { id, role: 'user', status: 'active' }
  });
  await app.init();
  assert.deepEqual(app.apiCalls, ['/api/accounts/me']);
  assert.deepEqual(app.redirects, ['/account/index.html?admin=1']);
  assert.deepEqual(app.stats(), { refreshes: 0, overviews: 0 });
});

test('a network failure keeps the page alive with retry and never redirects or loads data', async () => {
  const id = 'MAO-SYNTHETICFOUNDER01';
  const app = makeInit({ scopedId: id, apiError: new TypeError('Failed to fetch') });
  await app.init();
  assert.deepEqual(app.redirects, [], 'a transport failure is not a confirmed logout');
  assert.deepEqual(app.stats(), { refreshes: 0, overviews: 0 });
  assert.match(app.errors.at(-1), /管理员身份尚未重新验证|Failed to fetch/);
});

test('audit API responses stay a whitelisted projection without credentials or emails', () => {
  const auth = readFileSync(new URL('../worker/lib/account-auth.js', import.meta.url), 'utf8');
  const start = auth.indexOf('  async function adminAudit(request) {');
  const end = auth.indexOf('  async function adminAccountAudit(request, accountId) {', start);
  assert.ok(start >= 0 && end > start, 'global audit handler exists');
  const globalAudit = auth.slice(start, end);
  const accountAuditStart = auth.indexOf('  async function adminAccountAudit(request, accountId) {');
  const accountAuditEnd = auth.indexOf('\n  async function accountAction(', accountAuditStart);
  assert.ok(accountAuditStart >= 0 && accountAuditEnd > accountAuditStart, 'account audit handler exists');
  const accountAudit = auth.slice(accountAuditStart, accountAuditEnd);
  for (const [name, source] of [['global audit', globalAudit], ['account audit', accountAudit]]) {
    assert.doesNotMatch(source, /password/i, name + ' must never expose password fields');
    assert.doesNotMatch(source, /qq_email|email/i, name + ' must never expose email addresses');
    assert.doesNotMatch(source, /token|secret/i, name + ' must never expose session or signing secrets');
    assert.match(source, /requireActiveAdmin\(request\)/, name + ' stays admin-only');
  }
});

test('identity verification cannot unlock the workspace after page context changes', async () => {
  const id = 'MAO-SYNTHETICFOUNDER01';
  const app = makeInit({
    scopedId: id,
    nextScopedId: 'MAO-SYNTHETICOTHER01',
    serverAccount: { id, role: 'super_admin', status: 'active' }
  });
  await app.init();
  assert.deepEqual(app.redirects, []);
  assert.deepEqual(app.stats(), { refreshes: 0, overviews: 0 });
  assert.match(app.errors.at(-1), /账号上下文与当前登录账号不一致/);
});
