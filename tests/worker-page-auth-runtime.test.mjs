import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';

// Exercise the actual Worker fetch entrypoint with a fake Durable Object
// and ASSETS binding. No real credentials, production data, or network calls.
const ACCOUNT_ID = 'MAO-AAAAAAAAAAAA';
const OTHER_ID = 'MAO-BBBBBBBBBBBB';
const ASSET_RELEASE = 'a'.repeat(24);
const html = '<!doctype html><html><head><title>Private page</title></head><body>private shell</body></html>';
const site = 'https://qa.example.test';

function makeEnv(account = null, overrides = {}) {
  const calls = { auth: [], assets: [], api: [] };
  const assets = {
    async fetch(request) {
      calls.assets.push({
        method: request.method,
        path: new URL(request.url).pathname,
        ifNoneMatch: request.headers.get('if-none-match'),
        ifModifiedSince: request.headers.get('if-modified-since'),
        range: request.headers.get('range'),
        ifRange: request.headers.get('if-range')
      });
      if (overrides.conditional304 && request.headers.has('if-none-match')) {
        return new Response(null, { status: 304, headers: { etag: '"old-etag"' } });
      }
      if (new URL(request.url).pathname === '/pwa-release.json') {
        return Response.json({ release: ASSET_RELEASE });
      }
      if (overrides.noHead) return new Response('<html><body>no head</body></html>', {
        headers: { 'content-type': 'text/html' }
      });
      return new Response(overrides.html || html, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public,max-age=3600', etag: '"old-etag"' }
      });
    }
  };
  const stub = {
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === '/api/accounts/me') {
        calls.auth.push({ cookie: request.headers.get('cookie'), path, method: request.method });
        if (overrides.authFails) throw new Error('DO unavailable');
        if (overrides.authUnavailable) {
          return Response.json({ ok: false, error: { code: 'IDENTITY_AUTHORITY_UNAVAILABLE' } }, { status: 503 });
        }
        if (overrides.identitySwitched) {
          return Response.json({ ok: false, error: { code: 'IDENTITY_AUTHORITY_CHANGED' } }, { status: 403 });
        }
        if (overrides.authDenied) {
          return Response.json({ ok: false, error: { code: 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY' } }, { status: 403 });
        }
        if (overrides.unknownUnauthorized) {
          return Response.json({ ok: false, error: { code: 'IDENTITY_SERVICE_TRANSIENT' } }, { status: 401 });
        }
        if (overrides.badIdentityResponse) {
          return Response.json({ ok: true, account: null });
        }
        if (overrides.disabled) {
          return Response.json({ ok: false, error: { code: 'ACCOUNT_DISABLED' } }, { status: 403 });
        }
        if (!account) return Response.json({ ok: false, error: { code: 'LOGIN_REQUIRED' } }, { status: 401 });
        return Response.json({ ok: true, account });
      }
      calls.api.push(path);
      return Response.json({ ok: true });
    }
  };
  const env = {
    ASSETS: assets,
    CLOUD_DB: { idFromName: name => name, get: () => stub }
  };
  if (overrides.withoutDb) delete env.CLOUD_DB;
  return { calls, env };
}
const req = (path, init = {}) => new Request(site + path, init);
const active = (role = 'user', id = ACCOUNT_ID) => ({ id, role, status: 'active' });

test('anonymous private app and admin HTML both redirect before assets are served', async () => {
  const { env, calls } = makeEnv();
  for (const path of ['/index.html', '/', '/admin/admin-center.html', '/chat/chat/chat-detail.html']) {
    const r = await worker.fetch(req(path), env);
    assert.equal(r.status, 302, path);
    assert.equal(new URL(r.headers.get('location')).pathname, '/account/index.html', path);
  }
  assert.equal(calls.assets.length, 0);
  assert.equal(calls.auth.length, 4);
});

test('new launch document is private and never bypasses the actual account/invitation check',async()=>{
 const {env,calls}=makeEnv();const r=await worker.fetch(req('/launch.html'),env);
 assert.equal(r.status,302);assert.equal(new URL(r.headers.get('location')).pathname,'/account/index.html');assert.equal(calls.assets.length,0);
 const signed=makeEnv(active());const ok=await worker.fetch(req('/launch.html'),signed.env);assert.equal(ok.status,200);const body=await ok.text();assert.match(body,/meta name="mao-account-id"/);assert.match(ok.headers.get('cache-control'),/private/);
});
test('only public account entry is readable without an account session', async () => {
  const { env, calls } = makeEnv();
  for (const path of ['/account/index.html', '/account/bootstrap.html']) {
    const r = await worker.fetch(req(path), env);
    assert.equal(r.status, 200, path);
    assert.equal((await r.text()).includes('private shell'), true);
  }
  assert.equal(calls.auth.length, 0);
  assert.equal(calls.assets.length, 2);
});

test('only explicit lost-session 401 may redirect; identity errors never impersonate logout', async () => {
  const confirmed = makeEnv();
  const login = await worker.fetch(req('/chat/chat/chat-detail.html'), confirmed.env);
  assert.equal(login.status, 302);
  assert.equal(login.headers.get('cache-control'), 'private, no-store, max-age=0');
  assert.equal(login.headers.get('vary'), 'Cookie');
  const unknown = makeEnv(active(), { unknownUnauthorized: true });
  const errorPage = await worker.fetch(req('/chat/chat/chat-detail.html'), unknown.env);
  assert.equal(errorPage.status, 503);
  assert.equal(errorPage.headers.get('location'), null);
  assert.equal(errorPage.headers.get('cache-control'), 'no-store');
  assert.equal(unknown.calls.assets.length, 0);
});

test('active ordinary account receives scoped private HTML, no public cache metadata', async () => {
  const { env, calls } = makeEnv(active());
  const r = await worker.fetch(req('/index.html', { headers: { cookie: 'mao_session=fake-test' } }), env);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'private, no-store, max-age=0');
  assert.equal(r.headers.get('vary'), 'Cookie');
  assert.equal(r.headers.has('etag'), false);
  const body = await r.text();
  assert.match(body, /meta name="mao-account-id" content="MAO-AAAAAAAAAAAA"/);
  assert.match(body, /meta name="mao-account-role" content="user"/);
  assert.match(body, /mao-account-scope\.js/);
  assert.equal(calls.auth[0].cookie, 'mao_session=fake-test');
});

test('ordinary account cannot load admin HTML even with an active session', async () => {
  const { env, calls } = makeEnv(active());
  const r = await worker.fetch(req('/admin/admin-center.html'), env);
  assert.equal(r.status, 302);
  assert.equal(new URL(r.headers.get('location')).pathname, '/index.html');
  assert.equal(calls.assets.length, 0);
});

test('active founder alone can load admin HTML with founder scope', async () => {
  const { env } = makeEnv(active('super_admin'));
  const r = await worker.fetch(req('/admin/admin-center.html'), env);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /meta name="mao-account-role" content="super_admin"/);
});

test('conditional admin navigation cannot bypass founder scope injection through a 304', async () => {
  const { env, calls } = makeEnv(active('super_admin'), { conditional304: true });
  const r = await worker.fetch(req('/admin/admin-center.html', {
    headers: {
      cookie: 'mao_session=fake-test',
      'if-none-match': '"old-etag"',
      'if-modified-since': 'Wed, 21 Oct 2015 07:28:00 GMT',
      range: 'bytes=0-1024',
      'if-range': '"old-etag"'
    }
  }), env);
  assert.equal(r.status, 200, 'private HTML must not reuse a browser-cached 304 body');
  const body = await r.text();
  assert.match(body, /meta name="mao-account-id" content="MAO-AAAAAAAAAAAA"/);
  assert.match(body, /meta name="mao-account-role" content="super_admin"/);
  assert.match(body, new RegExp('mao-account-scope\\.js\\?v=\\d+&mao_rev=' + ASSET_RELEASE + '" data-mao-account-scope'));
  assert.equal(r.headers.get('cache-control'), 'private, no-store, max-age=0');
  assert.equal(r.headers.get('vary'), 'Cookie');
  assert.equal(r.headers.has('etag'), false);
  assert.deepEqual(calls.assets.map(({ method, path }) => ({ method, path })), [
    { method: 'GET', path: '/admin/admin-center.html' },
    { method: 'GET', path: '/pwa-release.json' }
  ]);
  for (const call of calls.assets) {
    assert.equal(call.ifNoneMatch, null, call.path);
    assert.equal(call.ifModifiedSince, null, call.path);
    assert.equal(call.range, null, call.path);
    assert.equal(call.ifRange, null, call.path);
  }
  assert.equal(calls.auth.length, 1);
  assert.equal(calls.auth[0].cookie, 'mao_session=fake-test');
});

test('pending and disabled accounts cannot open private HTML', async () => {
  for (const scenario of [
    { account: { id: ACCOUNT_ID, status: 'pending_invite', role: 'user' } },
    { account: null, options: { disabled: true }, disabledRedirect: true },
    { account: { id: ACCOUNT_ID, status: 'disabled', role: 'user' }, disabledRedirect: true },
    { account: { id: ACCOUNT_ID, status: 'revoked', role: 'user' }, disabledRedirect: true }
  ]) {
    const { env, calls } = makeEnv(scenario.account, scenario.options);
    const r = await worker.fetch(req('/chat/chat/chat-detail.html'), env);
    assert.equal(r.status, 302);
    assert.equal(new URL(r.headers.get('location')).pathname, '/account/index.html');
    assert.equal(calls.assets.length, 0);
    if (scenario.disabledRedirect) assert.equal(new URL(r.headers.get('location')).searchParams.get('disabled'), '1');
  }
});

test('unknown positive identity responses never masquerade as verified pending accounts', async () => {
  for (const status of ['', 'unrecognized', 'service_unavailable']) {
    const { env, calls } = makeEnv({ id: ACCOUNT_ID, role: 'user', status });
    const r = await worker.fetch(req('/chat/chat/chat-detail.html'), env);
    assert.equal(r.status, 503, status);
    assert.equal(r.headers.get('location'), null);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(calls.assets.length, 0);
  }
});

test('missing database binding returns a safe 503 without misleading login redirect', async () => {
  const { env, calls } = makeEnv(null, { withoutDb: true });
  const r = await worker.fetch(req('/chat/chat/chat-detail.html'), env);
  assert.equal(r.status, 503);
  assert.equal(r.headers.get('location'), null);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(calls.assets.length, 0);
});

test('server-confirmed identity switch leaves protected page for sign-in', async () => {
  const { env, calls } = makeEnv(active('super_admin'), { identitySwitched: true });
  const r = await worker.fetch(req('/admin/admin-center.html'), env);
  assert.equal(r.status, 302);
  const destination = new URL(r.headers.get('location'));
  assert.equal(destination.pathname, '/account/index.html');
  assert.equal(destination.searchParams.get('switched'), '1');
  assert.equal(calls.assets.length, 0);
});

test('temporary identity service errors stay on a safe 503 page instead of faking logout', async () => {
  for (const options of [
    { authFails: true },
    { authUnavailable: true },
    { authDenied: true },
    { badIdentityResponse: true }
  ]) {
    const { env, calls } = makeEnv(active('super_admin'), options);
    const r = await worker.fetch(req('/admin/admin-center.html'), env);
    assert.equal(r.status, 503, JSON.stringify(options));
    assert.equal(r.headers.get('location'), null);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('retry-after'), '10');
    assert.match(await r.text(), /暂时无法确认登录状态/);
    assert.equal(calls.assets.length, 0, 'no unverified private HTML served');
  }
});

test('malformed or invalid account identity blocks private HTML injection', async () => {
  for (const scenario of [
    { account: active('user', 'invalid-id') },
    { account: active('user', OTHER_ID), options: { noHead: true } }
  ]) {
    const { env } = makeEnv(scenario.account, scenario.options);
    const r = await worker.fetch(req('/index.html'), env);
    assert.equal(r.status, 503);
    assert.match(await r.text(), /账号隔离暂不可用/);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  }
});

test('API calls are delegated to DO and never served from static ASSETS', async () => {
  const { env, calls } = makeEnv();
  const r = await worker.fetch(req('/api/accounts/me'), env);
  assert.equal(r.status, 401);
  assert.equal(calls.api.length, 0);
  assert.equal(calls.assets.length, 0);
  assert.equal(calls.auth.length, 1);
});


test('delegated QA only exposes the admin route and desktop icon to the exact configured founder UID', async () => {
  const untrusted = makeEnv(active('super_admin', OTHER_ID));
  untrusted.env.MAO_IDENTITY_MODE = 'delegated_preview';
  untrusted.env.MAO_EXPECTED_FOUNDER_ID = ACCOUNT_ID;
  const forbidden = await worker.fetch(req('/admin/admin-center.html'), untrusted.env);
  assert.equal(forbidden.status, 302);
  assert.equal(new URL(forbidden.headers.get('location')).pathname, '/index.html');
  const desktop = await worker.fetch(req('/index.html'), untrusted.env);
  assert.equal(desktop.status, 200);
  assert.match(await desktop.text(), /meta name="mao-account-role" content="user"/);

  const founder = makeEnv(active('super_admin', ACCOUNT_ID));
  founder.env.MAO_IDENTITY_MODE = 'delegated_preview';
  founder.env.MAO_EXPECTED_FOUNDER_ID = ACCOUNT_ID;
  const allowed = await worker.fetch(req('/admin/admin-center.html'), founder.env);
  assert.equal(allowed.status, 200);
  assert.match(await allowed.text(), /meta name="mao-account-role" content="super_admin"/);
});

test('delegated QA fails closed when the trusted founder ID configuration is missing', async () => {
  const { env } = makeEnv(active('super_admin'));
  env.MAO_IDENTITY_MODE = 'delegated_preview';
  const r = await worker.fetch(req('/admin/admin-center.html'), env);
  assert.equal(r.status, 302);
  const desktop = await worker.fetch(req('/index.html'), env);
  assert.equal(desktop.status, 200);
  assert.match(await desktop.text(), /meta name="mao-account-role" content="user"/);
});

test('release-stamped assets reject stale version and preserve private page authorization', async () => {
  const release='a'.repeat(24);
  const calls=[];
  const env={ASSETS:{async fetch(req) {
    const url=new URL(req.url);
    calls.push(url.pathname);
    if(url.pathname==='/pwa-release.json')return Response.json({release});
    return new Response('const current = true;', {headers:{'content-type':'application/javascript'}});
  }}};
  const ok=await worker.fetch(req('/shared/app.js?mao_rev='+release),env);
  assert.equal(ok.status,200);
  assert.equal(ok.headers.get('x-mao-release'),release);
  const old=await worker.fetch(req('/shared/app.js?mao_rev='+'b'.repeat(24)),env);
  assert.equal(old.status,409);
  assert.equal(old.headers.get('cache-control'),'no-store');
  assert.deepEqual(calls,['/pwa-release.json','/shared/app.js']);
  const manifest=await worker.fetch(req('/pwa-release.json'),env);
  assert.equal(manifest.headers.get('cache-control'),'no-store');
  assert.equal((await manifest.json()).release,release);
  const blocked=await worker.fetch(req('/index.html?mao_rev='+release),env);
  assert.equal(blocked.status,503);
});

test('built private HTML binds the synchronously injected account runtime to its own release',async()=>{
  const release='e'.repeat(24);
  const {env,calls}=makeEnv(active(),{html:html.replace('<head>','<head><meta name="mao-build-release" content="'+release+'">')});
  const response=await worker.fetch(req('/index.html'),env);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'private, no-store, max-age=0');
  const body=await response.text();
  assert.match(body,new RegExp('mao-account-scope\\.js\\?v=\\d+&mao_rev='+release+'" data-mao-account-scope'));
  assert.ok(body.indexOf('name="mao-account-id"')<body.indexOf('data-mao-account-scope'));
  assert.equal(calls.auth.length,1);
  assert.deepEqual(calls.assets.map(({ method, path }) => ({ method, path })), [
    { method: 'GET', path: '/index.html' }
  ], 'built HTML uses its own release without a manifest fetch');
});
