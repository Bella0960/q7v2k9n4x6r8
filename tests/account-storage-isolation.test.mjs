import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const root = process.cwd();
const scopeSource = fs.readFileSync(root + '/shared/js/mao-account-scope.js', 'utf8');
const workerSource = fs.readFileSync(root + '/worker.js', 'utf8');
const appSource = fs.readFileSync(root + '/worker/lib/app.js', 'utf8');
const serviceWorkerSource = fs.readFileSync(root + '/sw.js', 'utf8');
const fontLoaderSource = fs.readFileSync(root + '/shared/js/font-loader.js', 'utf8');

function makeStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
    clear() { values.clear(); },
    snapshot() { return new Map(values); }
  };
}

function createNativeCacheStorage() {
  const entries = new Map();
  const calls = [];
  const storage = {
    calls,
    async open(name) {
      const key = String(name);
      calls.push(['open', key]);
      if (!entries.has(key)) {
        entries.set(key, {
          name: key,
          async put(request, response) {
            calls.push(['cache.put', key, request]);
            return true;
          },
          async delete(request) {
            calls.push(['cache.delete', key, request]);
            return true;
          },
          async match(request, options) {
            calls.push(['cache.match', key, options || null]);
            return 'cache-response:' + key;
          },
          async matchAll(request, options) {
            calls.push(['cache.matchAll', key, options || null]);
            return ['cache-response:' + key];
          }
        });
      }
      return entries.get(key);
    },
    async delete(name) {
      calls.push(['delete', String(name)]);
      return entries.delete(String(name));
    },
    async has(name) { return entries.has(String(name)); },
    async keys() { return [...entries.keys()]; },
    async match(request, options) {
      calls.push(['storage.match', request, options || null]);
      for (const cache of entries.values()) {
        const response = await cache.match(request, options);
        if (response) return response;
      }
      return undefined;
    }
  };
  return storage;
}

function createScope({ accountId, role = 'user', fetchImpl = null, caches = null, localStorageBacking = null, indexedDB = null }) {
  const local = localStorageBacking || makeStorage({ ai_custom_characters: '[{"id":"legacy-owner"}]' });
  const session = makeStorage({ active_tab: 'home' });
  const openCalls = [];
  const nativeCaches = caches || createNativeCacheStorage();
  const nativeIndexedDB = indexedDB || {
    open(name, version) { openCalls.push(['open', name, version]); return { name, version }; },
    deleteDatabase(name) { openCalls.push(['delete', name]); return { name }; },
    databases() { return Promise.resolve([{ name: 'public-db', version: 1 }, { name: '__mao_account_v1__' + encodeURIComponent(accountId) + '__private-db', version: 2 }]); }
  };
  const document = {
    querySelector(selector) {
      if (selector.includes('mao-account-id')) return { content: accountId };
      if (selector.includes('mao-account-role')) return { content: role };
      return null;
    },
    open() { this.opened = true; },
    write(value) { this.written = value; },
    close() { this.closed = true; },
    documentElement: {}
  };
  const storageListeners = [];
  const clock = { now: 10000 };
  function MockXHR() {
    this.headers = {};
  }
  MockXHR.prototype.open = function (method, url) {
    this.method = method;
    this.url = url;
  };
  MockXHR.prototype.setRequestHeader = function (name, value) {
    this.headers[String(name).toLowerCase()] = String(value);
  };
  MockXHR.prototype.send = function (body) {
    this.body = body;
  };
  MockXHR.prototype.abort = function () {
    this.aborted = true;
  };

  const defaultFetch = async () => ({
    ok: true,
    json: async () => ({ account: { id: accountId, role, status: 'active' } })
  });
  const window = {
    location: {
      href: 'https://mao.test/index.html',
      origin: 'https://mao.test',
      replace(url) { window.redirectedTo = url; }
    },
    fetch: fetchImpl || defaultFetch,
    Headers,
    URL,
    AbortController,
    setTimeout() { return 1; },
    clearTimeout() {},
    XMLHttpRequest: MockXHR,
    localStorage: local,
    sessionStorage: session,
    indexedDB: nativeIndexedDB,
    caches: nativeCaches,
    addEventListener(type, listener, capture) {
      storageListeners.push({ type, listener, capture });
    },
    stop() { this.stopped = true; }
  };
  vm.runInNewContext(scopeSource, { window, document, console, Object, Array, Proxy, Reflect, Promise, encodeURIComponent, Symbol, Date: { now: () => clock.now } });
  return { window, document, local, session, openCalls, nativeIndexedDB, nativeCaches, storageListeners, clock };
}

test('普通 MAO 账号的 localStorage 与 sessionStorage 只读写自己的命名空间', () => {
  const a = createScope({ accountId: 'MAO-AAAAAAAAAAAA', role: 'user' });
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__?.ready, true, 'readiness is published only after all storage guards install');
  a.window.localStorage.setItem('ai_custom_characters', '[{"id":"account-a"}]');
  a.window.localStorage.setItem('profile', 'A');
  assert.equal(a.window.localStorage.getItem('ai_custom_characters'), '[{"id":"account-a"}]');
  assert.equal(a.window.localStorage.length, 2);
  assert.deepEqual([a.window.localStorage.key(0), a.window.localStorage.key(1)].sort(), ['ai_custom_characters', 'profile']);
  assert.equal(a.local.getItem('ai_custom_characters'), '[{"id":"legacy-owner"}]', '普通账号不能读取或覆盖遗留未分区数据');
  assert.equal(a.local.getItem('__mao_account_v1__MAO-AAAAAAAAAAAA__ai_custom_characters'), '[{"id":"account-a"}]');
  a.window.sessionStorage.setItem('active_tab', 'chat');
  assert.equal(a.window.sessionStorage.getItem('active_tab'), 'chat');
  assert.equal(a.session.getItem('active_tab'), 'home', 'sessionStorage 也必须按账号隔离');
});

test('页面同源 API 请求会自动绑定注入的 MAO 永久 ID', async () => {
  const requests = [];
  const accountId = 'MAO-AAAAAAAAAAAA';
  const a = createScope({
    accountId,
    role: 'user',
    fetchImpl: async (input, init) => {
      requests.push({ input, headers: new Headers(init && init.headers) });
      return {
        ok: true,
        json: async () => ({ account: { id: accountId, role: 'user', status: 'active' } })
      };
    }
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(requests[0].headers.get('x-mao-account-context'), accountId,
    '会话复核请求也必须携带页面账号上下文');

  await a.window.fetch('/api/accounts/security');
  assert.equal(requests[1].headers.get('x-mao-account-context'), accountId);

  await a.window.fetch('https://external.example/resource');
  assert.equal(requests[2].headers.has('x-mao-account-context'), false,
    '不得给跨域请求增加 MAO 专用头，避免触发不必要的 CORS 预检');
});

test('旧页面使用 XMLHttpRequest 请求同源 API 时也会绑定页面 MAO ID', () => {
  const accountId = 'MAO-AAAAAAAAAAAA';
  const a = createScope({ accountId, role: 'user' });

  const privateRequest = new a.window.XMLHttpRequest();
  privateRequest.open('POST', '/api/accounts/security');
  privateRequest.send('{}');
  assert.equal(privateRequest.headers['x-mao-account-context'], accountId,
    '旧式 XHR 也必须显式携带当前页面的 MAO 账号上下文');

  const externalRequest = new a.window.XMLHttpRequest();
  externalRequest.open('GET', 'https://external.example/resource');
  externalRequest.send();
  assert.equal(externalRequest.headers['x-mao-account-context'], undefined,
    '跨域 XHR 不得附加 MAO 专用请求头');
});

test('同一设备在其他标签页切换 MAO 账号后，旧账号页面必须退出', async () => {
  const a = createScope({
    accountId: 'MAO-AAAAAAAAAAAA',
    role: 'user',
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        account: {
          id: 'MAO-BBBBBBBBBBBB',
          role: 'user',
          status: 'active'
        }
      })
    })
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(
    a.window.redirectedTo,
    '/account/index.html?switched=1',
    '服务端会话的永久 ID 与当前页面不一致时不得继续显示旧账号数据'
  );
});

test('账号会话仍属于当前 MAO ID 和角色时，页面不应误退出', async () => {
  const a = createScope({
    accountId: 'MAO-AAAAAAAAAAAA',
    role: 'user',
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        account: {
          id: 'MAO-AAAAAAAAAAAA',
          role: 'user',
          status: 'active'
        }
      })
    })
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(a.window.redirectedTo, undefined);
});

test('QA session probe failure must not redirect a verified account page', async () => {
  const accountId = 'MAO-AAAAAAAAAAAA';
  for (const scenario of [
    { label: 'temporary unavailable', status: 503, code: 'IDENTITY_AUTHORITY_UNAVAILABLE' },
    { label: 'unconfirmed 401', status: 401, code: 'IDENTITY_SERVICE_TRANSIENT' },
    { label: 'API forbidden without proof of logout', status: 403, code: 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY' },
    { label: 'invalid response', status: 200, code: '', ok: true }
  ]) {
    const a = createScope({
      accountId,
      role: 'super_admin',
      fetchImpl: async () => ({
        ok: scenario.ok === true,
        status: scenario.status,
        json: async () => scenario.code
          ? { ok: false, error: { code: scenario.code } }
          : { ok: true }
      })
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(a.window.redirectedTo, undefined, scenario.label);
    assert.equal(a.window.__MAO_ACCOUNT_SCOPE__?.ready, true, scenario.label);
  }
});

test('confirmed session expiry, disabled account and identity switch still redirect', async () => {
  const scenarios = [
    { status: 401, code: 'LOGIN_REQUIRED', expected: '/account/index.html' },
    { status: 403, code: 'ACCOUNT_DISABLED', expected: '/account/index.html?disabled=1' },
    { status: 403, code: 'IDENTITY_AUTHORITY_CHANGED', expected: '/account/index.html?switched=1' },
    { status: 409, code: 'ACCOUNT_CONTEXT_CHANGED', expected: '/account/index.html?switched=1' }
  ];
  for (const scenario of scenarios) {
    const a = createScope({
      accountId: 'MAO-AAAAAAAAAAAA', role: 'super_admin',
      fetchImpl: async () => ({
        ok: false, status: scenario.status,
        json: async () => ({ ok: false, error: { code: scenario.code } })
      })
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(a.window.redirectedTo, scenario.expected, scenario.code);
  }
});

test('409 with unrelated error code must not log out or clear a scoped account', async () => {
  const accountId = 'MAO-AAAAAAAAAAAA';
  const a = createScope({
    accountId,
    fetchImpl: async () => ({
      ok: false, status: 409,
      json: async () => ({ error: { code: 'OTHER_CONFLICT' } })
    })
  });
  a.window.localStorage.setItem('chat_history_1', '[{"mid":"m1"}]');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(a.window.redirectedTo, undefined);
  assert.equal(a.window.localStorage.getItem('chat_history_1'), '[{"mid":"m1"}]');
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__?.ready, true);
});

test('late 409 from older heartbeat cannot undo a newer verified session', async () => {
  const pending = [];
  const accountId = 'MAO-AAAAAAAAAAAA';
  const a = createScope({
    accountId,
    fetchImpl: () => new Promise(resolve => pending.push(resolve))
  });
  assert.equal(pending.length, 1);
  a.window.localStorage.setItem('ai_custom_characters', '[{"id":"own"}]');
  const focus = a.storageListeners.find(item => item.type === 'focus');
  assert.ok(focus, 'session validation must also run when tab receives focus');
  focus.listener();
  assert.equal(pending.length, 1, 'startup/focus burst must not duplicate requests');
  a.clock.now += 1100;
  focus.listener();
  assert.equal(pending.length, 2, 'later independent focus supersedes stale probe');

  // A newer check sees the correct account first.
  pending[1]({
    ok: true, status: 200, json: async () => ({
      account: { id: accountId, role: 'user', status: 'active' }
    })
  });
  await new Promise(resolve => setTimeout(resolve, 0));

  // A stale older response arrives last and must not forcibly redirect.
  pending[0]({
    ok: false, status: 409, json: async () => ({
      error: { code: 'ACCOUNT_CONTEXT_CHANGED' }
    })
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(a.window.redirectedTo, undefined);
  assert.equal(a.window.localStorage.getItem('ai_custom_characters'), '[{"id":"own"}]');
});

test('latest 409 redirects an old account tab even when an earlier check was valid', async () => {
  const pending = [];
  const a = createScope({
    accountId: 'MAO-AAAAAAAAAAAA',
    fetchImpl: () => new Promise(resolve => pending.push(resolve))
  });
  const focus = a.storageListeners.find(item => item.type === 'focus');
  a.clock.now += 1100;
  focus.listener();
  pending[1]({
    ok: false, status: 409, json: async () => ({
      error: { code: 'ACCOUNT_CONTEXT_CHANGED' }
    })
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(a.window.redirectedTo, '/account/index.html?switched=1');
  pending[0]({
    ok: true, status: 200, json: async () => ({
      account: { id: 'MAO-AAAAAAAAAAAA', role: 'user', status: 'active' }
    })
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(a.window.redirectedTo, '/account/index.html?switched=1');
});

test('不同 MAO 永久 ID 的 localStorage、IndexedDB 与 CacheStorage 相互隔离', async () => {
  const sharedCaches = createNativeCacheStorage();
  await sharedCaches.open('shared-app-shell');
  await sharedCaches.open('__mao_account_v1__MAO-BBBBBBBBBBBB__font-assets');
  const a = createScope({ accountId: 'MAO-AAAAAAAAAAAA', role: 'user', caches: sharedCaches });
  const b = createScope({ accountId: 'MAO-BBBBBBBBBBBB', role: 'user', caches: sharedCaches });

  a.window.localStorage.setItem('private', 'A');
  b.window.localStorage.setItem('private', 'B');
  assert.equal(a.window.localStorage.getItem('private'), 'A');
  assert.equal(b.window.localStorage.getItem('private'), 'B');

  a.window.indexedDB.open('media-library', 3);
  b.window.indexedDB.open('media-library', 3);
  assert.match(a.openCalls[0][1], /MAO-AAAAAAAAAAAA.*media-library/);
  assert.match(b.openCalls[0][1], /MAO-BBBBBBBBBBBB.*media-library/);
  assert.notEqual(a.openCalls[0][1], b.openCalls[0][1]);

  await a.window.caches.open('font-assets');
  await b.window.caches.open('font-assets');
  const keysA = await a.window.caches.keys();
  const keysB = await b.window.caches.keys();
  assert.deepEqual(keysA, ['font-assets']);
  assert.deepEqual(keysB, ['font-assets']);
  assert.ok(sharedCaches.calls.some(call => call[1] === 'shared-app-shell'));
  assert.ok(sharedCaches.calls.some(call => call[1] === '__mao_account_v1__MAO-BBBBBBBBBBBB__font-assets'));

  const matchA = await a.window.caches.match('/private-resource');
  assert.equal(
    matchA,
    'cache-response:__mao_account_v1__MAO-AAAAAAAAAAAA__font-assets',
    'CacheStorage.match 不得从共享 shell 或 B 账号缓存返回响应'
  );
  assert.equal(
    sharedCaches.calls.some(call => call[0] === 'storage.match'),
    false,
    '代理不能调用会跨整个 origin 搜索的原生 CacheStorage.match'
  );
  assert.equal(
    typeof a.window.caches.matchAll,
    'undefined',
    'CacheStorage 没有 matchAll 原生方法，账号代理不能虚构它并掩盖错误调用'
  );
  const accountCache = await a.window.caches.open('font-assets');
  const accountCacheMatches = await accountCache.matchAll('/private-resource');
  assert.deepEqual(accountCacheMatches, [
    'cache-response:__mao_account_v1__MAO-AAAAAAAAAAAA__font-assets'
  ], 'Cache.matchAll 只能作用于当前账号明确打开的缓存');

  assert.equal(await a.window.caches.has('font-assets'), true);
  assert.equal(await a.window.caches.delete('font-assets'), true,
    'A 账号只能删除自己的物理缓存');
  assert.equal(await a.window.caches.has('font-assets'), false);
  assert.equal(await b.window.caches.has('font-assets'), true,
    'A 删除自己的缓存不能影响 B 账号的同名缓存');
});
test('唯一超级管理员继续使用创作者现有本地数据，不迁移或清空旧数据', () => {
  const admin = createScope({ accountId: 'MAO-CCCCCCCCCCCC', role: 'super_admin' });
  // R59：super_admin 不再直接暴露原生存储对象，而是加失效守卫代理；
  // 但键名与数据保持创作者原样——不加前缀、不迁移、不清空。
  assert.equal(admin.window.localStorage.getItem('ai_custom_characters'), '[{"id":"legacy-owner"}]');
  admin.window.localStorage.setItem('creator_pref', 'kept');
  assert.equal(admin.local.getItem('creator_pref'), 'kept', 'super_admin 写入必须落在原始键');
  assert.equal(admin.local.getItem('__mao_account_v1__' + encodeURIComponent('MAO-CCCCCCCCCCCC') + '__creator_pref'), null,
    'super_admin 不得产生账号前缀键');
  assert.equal(admin.window.sessionStorage.getItem('active_tab'), 'home');
  admin.window.indexedDB.open('creator-db', 3);
  assert.deepEqual(admin.openCalls[0], ['open', 'creator-db', 3], 'super_admin 不得给 IndexedDB 加前缀');
  admin.window.caches.open('creator-cache');
  assert.equal(admin.nativeCaches.calls.some(c => c[0] === 'open' && c[1] === 'creator-cache'), true,
    'super_admin 不得给 Cache 加前缀');
});

test('无法安装账号存储命名空间时阻止继续加载页面', () => {
  const local = makeStorage();
  const window = { localStorage: local, sessionStorage: makeStorage(), indexedDB: null, caches: null, stop() {} };
  const document = {
    querySelector(selector) {
      if (selector.includes('mao-account-id')) return { content: 'MAO-DDDDDDDDDDDD' };
      if (selector.includes('mao-account-role')) return { content: 'user' };
      return null;
    },
    open() {}, write() { this.blocked = true; }, close() {}
  };
  vm.runInNewContext(scopeSource, { window, document, console, Object, Array, Proxy, Reflect, Promise, encodeURIComponent, Symbol });
  assert.equal(document.blocked, true);
  assert.equal(window.__MAO_ACCOUNT_SCOPE__, undefined,
    'failure must never expose a falsely ready account namespace marker');
});

test('Worker 只对已授权账号页面注入数据命名空间，并禁止缓存个人 HTML', () => {
  // Confirmed pending/disabled/revoked accounts must not open private HTML,
  // while missing/unknown identity data must still fail closed with 503.
  assert.match(workerSource, /const accountStatus = authPayload\?\.account\?\.status/);
  assert.match(workerSource, /accountStatus === 'pending_invite'/);
  assert.match(workerSource, /accountStatus === 'disabled'/);
  assert.match(workerSource, /accountStatus === 'revoked'/);
  assert.match(workerSource, /if \(accountStatus !== 'active'\) \{[\s\S]*?return accountAuthenticationUnavailable\(\)/);
  assert.match(workerSource, /return redirectToVerifiedLogin\(url,/);
  assert.match(workerSource, /return Response.redirect\(new URL\('\/index\.html', url\), 302\)/);
  // The route now requires an active, server-verified founder UID in delegated
  // QA. Checking only the role string would allow forged super-admin sessions.
  assert.match(workerSource, /function isVerifiedFounderSession\(account, env\)/);
  assert.match(workerSource, /account\.role !== 'super_admin'/);
  assert.match(workerSource, /env\?\.MAO_IDENTITY_MODE === 'delegated_preview'/);
  assert.match(workerSource, /account\.id === expected/);
  assert.match(workerSource, /url\.pathname\.startsWith\('\/admin\/'\) && !isVerifiedFounderSession\(authorizedAccount, env\)/);
  assert.match(workerSource, /isVerifiedFounderSession\(account, env\) \? 'super_admin' : 'user'/);
  assert.match(workerSource, /meta name="mao-account-id"/);
  assert.match(workerSource, /mao-account-role/);
  assert.ok(workerSource.includes('shared/js/mao-account-scope.js'));
  assert.match(workerSource, /mao-account-scope\.js\?v=4/,
    'Worker 注入的账号隔离脚本必须使用本次更新版本，避免旧 PWA 缓存继续加载 v1');
  assert.match(serviceWorkerSource, /if \(url\.pathname === '\/shared\/js\/mao-account-scope\.js'\)[\s\S]*?fetch\(req, \{ cache: 'no-store' \}/,
    'Service Worker 必须读取当前账号隔离脚本且绕过旧缓存');
  assert.doesNotMatch(workerSource, /mao-account-scope\.js\?v=2/);
  assert.doesNotMatch(serviceWorkerSource, /mao-account-scope\.js\?v=2/);
  assert.match(scopeSource, /fetch\('\/api\/accounts\/me'/);
  assert.match(scopeSource, /setInterval\(verifyAccountSession, 30000\)/);
  assert.match(workerSource, /cache-control', 'private, no-store, max-age=0/);
  assert.match(workerSource, /storage\.transactionSync/);
  assert.match(appSource, /x-mao-account-context/);
  assert.match(appSource, /ACCOUNT_CONTEXT_CHANGED/);
  assert.match(scopeSource, /headers\.set\('x-mao-account-context', accountId\)/);
  assert.match(scopeSource, /function installAccountBoundXHR\(\)/);
  assert.match(scopeSource, /nativeSetRequestHeader\.call\(this, 'x-mao-account-context', accountId\)/);
  assert.match(scopeSource, /!installAccountBoundXHR\(\)/);
  assert.match(workerSource, /let injected = false/);
  assert.match(workerSource, /if \(!injected\) return blockedPage/);
  assert.match(workerSource, /!\['user', 'super_admin'\]\.includes\(role\)/);
});

test('Service Worker 按 MAO 会话读取对应账号的字体 CacheStorage，创作者旧缓存名保持兼容', () => {
  assert.match(serviceWorkerSource, /fetch\('\/api\/accounts\/me'/);
  assert.match(serviceWorkerSource, /account\.role === 'super_admin'[\s\S]*?FONT_ASSET_CACHE/);
  assert.match(serviceWorkerSource, /__mao_account_v1__/);
  assert.match(serviceWorkerSource, /encodeURIComponent\(account\.id\)/);
  assert.match(serviceWorkerSource, /credentials:\s*'same-origin'/);
  assert.match(serviceWorkerSource, /req\.headers\.get\('x-mao-account-context'\)/);
  assert.match(serviceWorkerSource, /authHeaders\.set\('x-mao-account-context', pageAccountContext\)/);
  assert.match(serviceWorkerSource, /status:\s*503/);
  assert.match(serviceWorkerSource, /requestedAccountId !== account\.id/);
  assert.match(serviceWorkerSource, /hasAccountPath/);
  assert.match(fontLoaderSource, /fontAssetPath \+= encodeURIComponent\(maoScope\.accountId\)/);
  assert.match(scopeSource, /global\.__MAO_ACCOUNT_SCOPE__ = Object\.freeze/);
});

test('localStorage 的键枚举只返回当前账号键，跨账号 storage 事件不会泄漏 payload', () => {
  const account = createScope({ accountId: 'MAO-EEEEEEEEEEEE', role: 'user' });
  account.window.localStorage.setItem('own-key', 'own-value');
  const iterated = Array.from(account.window.localStorage);
  assert.deepEqual(iterated, ['own-key']);

  const listener = account.storageListeners.find(item => item.type === 'storage' && item.capture);
  assert.ok(listener, '必须在 capture 阶段监听原生 storage 事件');
  const foreign = {
    storageArea: account.local,
    key: '__mao_account_v1__MAO-FFFFFFFFFFFF__private',
    newValue: 'foreign-secret',
    stopped: false,
    stopImmediatePropagation() { this.stopped = true; }
  };
  listener.listener(foreign);
  assert.equal(foreign.stopped, true, '其他账号变更事件必须在普通页面监听器之前被拦截');

  const own = {
    storageArea: account.local,
    key: '__mao_account_v1__MAO-EEEEEEEEEEEE__own-key',
    newValue: 'own-value',
    stopped: false,
    stopImmediatePropagation() { this.stopped = true; }
  };
  listener.listener(own);
  assert.equal(own.stopped, false, '当前账号自己的存储事件可以正常传播');
});

test('管理中心桌面入口只为超级管理员加入个人布局', () => {
  const home = fs.readFileSync(root + '/index.html', 'utf8');
  assert.match(home, /data-href="admin\/admin-center\.html" data-drag="app_admin_center"/);
  assert.match(home, /roleMeta\.content === 'super_admin'/);
  assert.match(home, /currentLayout\.pages\[pageIndex\]\.splice/);
  assert.match(home, /currentLayout\.pages = \(currentLayout\.pages \|\| \[\]\)\.map/);
});

test('未知账号角色在解析阶段显示阻断页', () => {
  const local = makeStorage();
  const window = { localStorage: local, sessionStorage: makeStorage(), indexedDB: null, caches: null, stop() {} };
  const document = {
    querySelector(selector) {
      if (selector.includes('mao-account-id')) return { content: 'MAO-DDDDDDDDDDDD' };
      if (selector.includes('mao-account-role')) return { content: 'unknown' };
      return null;
    },
    documentElement: { innerHTML: '' }
  };
  vm.runInNewContext(scopeSource, { window, document, console, Object, Array, Proxy, Reflect, Promise, encodeURIComponent, Symbol });
  assert.match(document.documentElement.innerHTML, /账号数据隔离暂不可用/);
  assert.equal(window.__MAO_ACCOUNT_SCOPE__, undefined,
    'failure must never expose a falsely ready account namespace marker');
});

test('会话失效后旧页面的存储、IndexedDB 与 Cache 访问都会被拒绝', async () => {
  const accountId = 'MAO-AAAAAAAAAAAA';
  let probes = 0;
  const a = createScope({
    accountId,
    role: 'user',
    fetchImpl: async () => {
      probes += 1;
      if (probes === 1) {
        return {
          ok: true, status: 200,
          json: async () => ({ account: { id: accountId, role: 'user', status: 'active' } })
        };
      }
      return {
        ok: false, status: 401,
        json: async () => ({ error: { code: 'ACCOUNT_SESSION_REQUIRED' } })
      };
    }
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.ready, true);
  a.window.localStorage.setItem('profile', 'A');
  assert.equal(a.window.localStorage.getItem('profile'), 'A');

  // 推进探针节流时间，再触发一次 focus 会话复核（401）。
  a.clock.now += 2000;
  const focus = a.storageListeners.find(item => item.type === 'focus');
  assert.ok(focus, 'session probe focus listener must be registered');
  focus.listener();
  await new Promise(resolve => setTimeout(resolve, 0));

  assert.equal(a.window.redirectedTo, '/account/index.html');
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.ready, false, '失效后 ready 必须立即变为 false');
  assert.equal(a.window.localStorage.getItem('profile'), null, '失效后不得继续读取旧账号数据');
  assert.equal(a.window.localStorage.length, 0);
  assert.throws(() => a.window.localStorage.setItem('profile', 'B'), /存储访问被拒绝/);
  assert.throws(() => a.window.localStorage.removeItem('profile'), /存储访问被拒绝/);
  assert.throws(() => a.window.indexedDB.open('private-db'), /存储访问被拒绝/);
  await assert.rejects(a.window.caches.open('private-cache'), /存储访问被拒绝/);
});

/* ===== R59：失效前已持有句柄必须在会话失效后被撤销（super_admin 与普通账号） ===== */

function createGuardedIdb() {
  const openCalls = [];
  const operations = [];
  function makeRequest(name, version) {
    const listeners = {};
    const request = {
      name, version, result: null,
      addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
      _fire(type) { (listeners[type] || []).forEach(fn => fn({ target: request })); }
    };
    setTimeout(() => {
      const store = {
        put(...args) { operations.push(['put', ...args]); return { ok: true }; },
        get(...args) { operations.push(['get', ...args]); return { ok: true }; },
        getAll() { operations.push(['getAll']); return { ok: true }; }
      };
      const db = {
        closed: false,
        close() { db.closed = true; },
        transaction() { return { objectStore() { return store; } }; }
      };
      request.result = db;
      request._fire('success');
    }, 0);
    return request;
  }
  return {
    openCalls, operations,
    open(name, version) { openCalls.push(['open', name, version]); return makeRequest(name, version); },
    deleteDatabase(name) { return { name }; },
    databases() { return Promise.resolve([]); }
  };
}

function sessionProbeSequence(accountId, role, okProbes) {
  let probes = 0;
  return async () => {
    probes += 1;
    if (probes <= okProbes) {
      return { ok: true, status: 200, json: async () => ({ account: { id: accountId, role, status: 'active' } }) };
    }
    return { ok: false, status: 401, json: async () => ({ error: { code: 'LOGIN_REQUIRED' } }) };
  };
}

const tick = (ms = 10) => new Promise(resolve => setTimeout(resolve, ms));

test('R59 super_admin 会话失效后不得再用已持有存储/IndexedDB/Cache 句柄', async () => {
  const accountId = 'MAO-CCCCCCCCCCCC';
  const idb = createGuardedIdb();
  const a = createScope({
    accountId, role: 'super_admin', indexedDB: idb,
    fetchImpl: sessionProbeSequence(accountId, 'super_admin', 1)
  });
  await tick();
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.ready, true);

  // 失效前：原始键可读写、可打开 DB、可拿 Cache
  a.window.localStorage.setItem('creator_key', 'v1');
  assert.equal(a.local.getItem('creator_key'), 'v1');
  const request = a.window.indexedDB.open('creator-db', 1);
  await tick();
  const db = request.result;
  assert.deepEqual(idb.openCalls[0], ['open', 'creator-db', 1], 'super_admin 打开原始库名');
  db.transaction().objectStore().put({ id: 1 });
  const cache = await a.window.caches.open('creator-cache');
  await cache.put('r1', 'resp');

  // 触发会话失效
  a.clock.now += 2000;
  a.storageListeners.find(i => i.type === 'focus').listener();
  await tick();
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.ready, false);

  // 失效后：存储、已持有 DB、已持有 Cache 全部拒绝
  assert.equal(a.window.localStorage.getItem('creator_key'), null);
  assert.throws(() => a.window.localStorage.setItem('creator_key', 'v2'), /存储访问被拒绝/);
  assert.equal(db.closed, true, '失效时必须关闭已打开的 IndexedDB 连接');
  assert.throws(() => db.transaction().objectStore().put({ id: 2 }), /存储访问被拒绝/);
  await assert.rejects(cache.put('r2', 'resp'), /存储访问被拒绝/);
  await assert.rejects(cache.match('r1'), /存储访问被拒绝/);
});

test('R59 普通账号失效后已打开的 IndexedDB 句柄与 Cache 句柄均被撤销', async () => {
  const accountId = 'MAO-AAAAAAAAAAAA';
  const idb = createGuardedIdb();
  const a = createScope({
    accountId, role: 'user', indexedDB: idb,
    fetchImpl: sessionProbeSequence(accountId, 'user', 1)
  });
  await tick();
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.ready, true);

  const request = a.window.indexedDB.open('private-db', 1);
  await tick();
  const db = request.result;
  assert.deepEqual(idb.openCalls[0], ['open', '__mao_account_v1__' + encodeURIComponent(accountId) + '__private-db', 1],
    '普通账号 IndexedDB 必须加账号前缀');
  const cache = await a.window.caches.open('private-cache');
  await cache.put('r1', 'resp');

  a.clock.now += 2000;
  a.storageListeners.find(i => i.type === 'focus').listener();
  await tick();
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.ready, false);

  assert.equal(db.closed, true, '失效时必须关闭已打开的 IndexedDB 连接');
  assert.throws(() => db.transaction().objectStore().get('k'), /存储访问被拒绝/);
  await assert.rejects(cache.put('r2', 'resp'), /存储访问被拒绝/);
  await assert.rejects(cache.match('r1'), /存储访问被拒绝/);
});

test('R59 会话仍有效时已持有句柄保持可读写（不误伤）', async () => {
  const accountId = 'MAO-DDDDDDDDDDDD';
  const idb = createGuardedIdb();
  const a = createScope({
    accountId, role: 'user', indexedDB: idb,
    fetchImpl: sessionProbeSequence(accountId, 'user', 99)
  });
  await tick();
  const request = a.window.indexedDB.open('ok-db', 1);
  await tick();
  const db = request.result;
  db.transaction().objectStore().put({ id: 1 });
  assert.equal(idb.operations.some(op => op[0] === 'put'), true, '会话有效时 DB 写入必须放行');
  const cache = await a.window.caches.open('ok-cache');
  await cache.put('r1', 'resp');
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.ready, true);
  assert.equal(a.window.localStorage !== null, true);
});
