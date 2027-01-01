import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

import worker from '../worker.js';

const scopeSource = fs.readFileSync(new URL('../shared/js/mao-account-scope.js', import.meta.url), 'utf8');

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

function createScope({ accountId, role = 'user', fetchImpl = null, caches = null, localStorageBacking = null }) {
  const local = localStorageBacking || makeStorage({ ai_custom_characters: '[{"id":"legacy-owner"}]' });
  const session = makeStorage({ active_tab: 'home' });
  const openCalls = [];
  const nativeCaches = caches || createNativeCacheStorage();
  const nativeIndexedDB = {
    open(name, version) { openCalls.push(['open', name, version]); return { name, version }; },
    deleteDatabase(name) { openCalls.push(['delete', name]); return { name }; },
    databases() { return Promise.resolve([{ name: 'public-db', version: 1 }, { name: '__mao_account_v1__' + encodeURIComponent(accountId) + '__private-db', version: 2 }]); }
  };
  const node=()=>({style:{},children:[],setAttribute(){},removeAttribute(){},appendChild(n){this.children.push(n);n.parentNode=this;},removeChild(n){this.children=this.children.filter(x=>x!==n);n.parentNode=null;},querySelector(id){if(id==='#mao-account-gate-text')return this.children.flatMap(x=>x.children||[]).find(x=>x.id==='mao-account-gate-text')||null;return null;},addEventListener(){}});
  const document = {
    createElement:node,body:node(),
    querySelector(selector) {
      if (selector.includes('mao-account-id')) return { content: accountId };
      if (selector.includes('mao-account-role')) return { content: role };
      return null;
    },
    addEventListener() {},
    open() { this.opened = true; },
    write(value) { this.written = value; },
    close() { this.closed = true; },
    documentElement: node()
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
    assert.equal(a.window.__MAO_ACCOUNT_SCOPE__?.ready, false, scenario.label);
    assert.equal(a.window.__MAO_ACCOUNT_SCOPE__?.state,'paused',scenario.label);
    assert.equal(a.local.getItem('ai_custom_characters'),'[{"id":"legacy-owner"}]');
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
  assert.equal(a.window.localStorage.getItem('chat_history_1'), null, 'unconfirmed identity pauses protected reads');
  assert.equal(a.local.getItem('__mao_account_v1__'+accountId+'__chat_history_1'),'[{"mid":"m1"}]','paused data must not be cleared');
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__?.ready, false);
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
  assert.equal(admin.window.localStorage.getItem('ai_custom_characters'),'[{"id":"legacy-owner"}]');
  admin.window.localStorage.setItem('check','value');assert.equal(admin.local.getItem('check'),'value');
  admin.window.sessionStorage.setItem('check','value');assert.equal(admin.session.getItem('check'),'value');
  admin.window.indexedDB.open('creator-db',1);assert.deepEqual(admin.openCalls[0],['open','creator-db',1]);
  assert.equal(admin.local.getItem('ai_custom_characters'), '[{"id":"legacy-owner"}]');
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

test('private HTML requires an active account and loads its isolated storage before app scripts', async () => {
  const id = 'MAO-ACCOUNTTEST0001';
  const request = new Request('https://mao.example/index.html');
  const env = {
    CLOUD_DB: { idFromName: name => name },
    ASSETS: { fetch: () => new Response('<html><head><script src="app.js"></script></head></html>', {
      headers: { 'content-type': 'text/html' }
    }) }
  };
  for (const status of ['pending_invite', 'disabled', 'revoked', 'active']) {
    env.CLOUD_DB.get = () => ({ fetch: () => Response.json({ account: { id, status, role: 'user' } }) });
    const response = await worker.fetch(request, env);
    if (status !== 'active') {
      assert.equal(response.status, 302);
      assert.equal(new URL(response.headers.get('location')).pathname, '/account/index.html');
      continue;
    }
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store, max-age=0');
    assert.equal(response.headers.get('vary'), 'Cookie');
    const html = await response.text();
    assert.ok(html.includes(id));
    assert.ok(html.includes('/shared/js/mao-account-scope.js'));
    assert.ok(!html.includes('/account/account-scope.js'), 'only one account runtime');
    assert.match(html,/name="mao-storage-generation" content="dual-v1"/);
    assert.ok(html.indexOf('account-scope.js') < html.indexOf('app.js'));
  }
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

test('mask physical partition retains old default data without copying it and isolates future identity', async () => {
  const accountId = 'MAO-AAAAAAAAAAAA';
  const prefix = '__mao_account_v1__' + accountId + '__';
  const manifestKey = prefix + '__mao_mask_partition_v1__';
  const catalog = JSON.stringify([{id:'default_mask'},{id:'other_mask'}]);
  const manifest = activeId => JSON.stringify({version:1,activeId,legacyOwnerId:'default_mask'});
  const otherPrefix = prefix+'__mao_mask_v1__10_other_mask__';
  const storage = makeStorage({
    [prefix+'user_masks']:catalog,
    [prefix+'active_mask_id']:'default_mask',
    [manifestKey]:manifest('default_mask'),
    [prefix+'chat_history_role']:'old-history',
    [prefix+'myProfile']:'old-profile',
    [otherPrefix+'chat_history_role']:'other-history',
    [prefix+'api_profiles_v1']:'old-api',
    ['__mao_account_v1__MAO-BBBBBBBBBBBB__chat_history_role']:'foreign'
  });
  const caches=createNativeCacheStorage();
  const a=createScope({accountId,localStorageBacking:storage,caches});
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.maskId,'default_mask');
  assert.equal(a.window.localStorage.getItem('chat_history_role'),'old-history');
  assert.equal(a.window.localStorage.getItem('user_masks'),catalog);
  assert.equal(a.window.localStorage.getItem('active_mask_id'),'default_mask');
  assert.deepEqual(Object.keys(a.window.localStorage).sort(),['api_profiles_v1','chat_history_role','myProfile']);
  assert.equal(a.window.localStorage.getItem('__mao_mask_v1__10_other_mask__chat_history_role'),null);
  assert.throws(()=>a.window.localStorage.setItem('active_mask_id','other_mask'),/identity controller/);
  const oldCache=await a.window.caches.open('media');
  a.window.indexedDB.open('media',1);
  assert.deepEqual(a.openCalls[0],['open',prefix+'media',1]);
  storage.setItem(manifestKey,manifest('other_mask'));
  assert.throws(()=>a.window.localStorage.setItem('chat_history_role','late'),/存储访问被拒绝/);
  assert.equal(a.window.redirectedTo,'/chat/v21/home.html');
  assert.equal(a.window.__MAO_ACCOUNT_SCOPE__.ready,false);
  await assert.rejects(a.window.fetch('/api/cloud/role'),/存储访问被拒绝/);
  await assert.rejects(oldCache.match('/image'),/存储访问被拒绝/);
  assert.equal(storage.getItem(prefix+'chat_history_role'),'old-history');
  const b=createScope({accountId,localStorageBacking:storage,caches});
  assert.equal(b.window.__MAO_ACCOUNT_SCOPE__.maskId,'other_mask');
  assert.equal(b.window.localStorage.getItem('active_mask_id'),'other_mask','manifest is the authoritative selection');
  assert.equal(b.window.localStorage.getItem('chat_history_role'),'other-history');
  assert.equal(b.window.localStorage.getItem('myProfile'),null);
  assert.equal(b.window.localStorage.getItem('api_profiles_v1'),null);
  assert.deepEqual(Object.keys(b.window.localStorage),['chat_history_role']);
  b.window.localStorage.setItem('myProfile','other-profile');
  assert.equal(storage.getItem(otherPrefix+'myProfile'),'other-profile');
  b.window.indexedDB.open('media',1);
  assert.deepEqual(b.openCalls[0],['open',otherPrefix+'media',1]);
  await b.window.caches.open('media');
  assert.deepEqual(await b.window.caches.keys(),['media']);
  b.window.localStorage.clear();
  assert.equal(storage.getItem(otherPrefix+'myProfile'),null);
  assert.equal(storage.getItem(prefix+'myProfile'),'old-profile');
  assert.equal(storage.getItem(prefix+'user_masks'),catalog);
  assert.equal(storage.getItem(manifestKey),manifest('other_mask'));
  storage.setItem(manifestKey,manifest('default_mask'));
  const restored=createScope({accountId,localStorageBacking:storage,caches});
  assert.equal(restored.window.localStorage.getItem('myProfile'),'old-profile');
  assert.equal(restored.window.localStorage.getItem('chat_history_role'),'old-history');
});

test('invalid manifest fails closed, never silently selects shared data; founder cannot enumerate other accounts', () => {
  const storage=makeStorage({
    '__mao_mask_partition_v1__':'{"version":1,"activeId":"missing","legacyOwnerId":"unknown"}',
    'myProfile':'creator-data',
    '__mao_account_v1__MAO-BBBBBBBBBBBB__myProfile':'foreign-data'
  });
  const blocked=createScope({accountId:'MAO-AAAAAAAAAAAA',role:'super_admin',localStorageBacking:storage});
  assert.equal(blocked.window.__MAO_ACCOUNT_SCOPE__,undefined);
  assert.equal(storage.getItem('myProfile'),'creator-data');
  storage.removeItem('__mao_mask_partition_v1__');
  const founder=createScope({accountId:'MAO-AAAAAAAAAAAA',role:'super_admin',localStorageBacking:storage});
  assert.deepEqual(Object.keys(founder.window.localStorage),['myProfile']);
  assert.equal(founder.window.localStorage.getItem('__mao_account_v1__MAO-BBBBBBBBBBBB__myProfile'),null);
  assert.throws(()=>founder.window.localStorage.setItem('__mao_account_v1__MAO-BBBBBBBBBBBB__myProfile','corrupt'),/Reserved MAO/);
  assert.equal(storage.getItem('__mao_account_v1__MAO-BBBBBBBBBBBB__myProfile'),'foreign-data');
});

test('explicit partition switch requires verified history owner and never rewrites old identity or messages', async () => {
  const accountId='MAO-AAAAAAAAAAAA', p='__mao_account_v1__'+accountId+'__';
  const rows=JSON.stringify([{id:'first_mask'},{id:'next_mask'}]);
  const storage=makeStorage({[p+'user_masks']:rows,[p+'active_mask_id']:'first_mask',[p+'myProfile']:'original',[p+'chat_history_role']:'history'});
  const a=createScope({accountId,localStorageBacking:storage});
  const scope=a.window.__MAO_ACCOUNT_SCOPE__;
  assert.equal(await scope.switchMaskPartition('next_mask','first_mask',null),false);
  assert.equal(await scope.switchMaskPartition('next_mask','bad_mask','first_mask'),false);
  assert.equal(storage.getItem(p+'__mao_mask_partition_v1__'),null);
  assert.equal(await scope.switchMaskPartition('next_mask','first_mask','first_mask'),true);
  assert.equal(scope.ready,false);
  assert.equal(storage.getItem(p+'myProfile'),'original');
  assert.equal(storage.getItem(p+'chat_history_role'),'history');
  const b=createScope({accountId,localStorageBacking:storage});
  const bs=b.window.__MAO_ACCOUNT_SCOPE__;
  assert.equal(bs.maskId,'next_mask');
  assert.equal(bs.legacyMaskId,'first_mask');
  assert.equal(b.window.localStorage.getItem('myProfile'),null);
  b.window.localStorage.setItem('active_mask_id','next_mask'); // legacy save alias is an idempotent no-op
  assert.throws(()=>b.window.localStorage.setItem('user_masks',JSON.stringify([{id:'next_mask'}])),/history owner/);
  assert.throws(()=>b.window.localStorage.removeItem('user_masks'),/cannot be cleared/);
  assert.equal(await bs.switchMaskPartition('first_mask','next_mask','next_mask'),false);
  assert.equal(await bs.switchMaskPartition('first_mask','next_mask'),true);
  const c=createScope({accountId,localStorageBacking:storage});
  assert.equal(c.window.localStorage.getItem('chat_history_role'),'history');
});

test('explicit switch seeds only new mask persona fields, never copies prior identity or role data',async()=>{
 const accountId='MAO-AAAAAAAAAAAA',p='__mao_account_v1__'+accountId+'__';
 const rows=JSON.stringify([{id:'first_mask',nickname:'A',persona:'A person'},{id:'next_mask',nickname:'B',persona:'B person',region:'B region'}]);
 const storage=makeStorage({[p+'user_masks']:rows,[p+'active_mask_id']:'first_mask',[p+'myProfile']:'{"nickname":"A","privateField":"A only"}',[p+'ai_custom_characters']:'[{"id":"A-role"}]'});
 const a=createScope({accountId,localStorageBacking:storage});
 assert.equal(await a.window.__MAO_ACCOUNT_SCOPE__.switchMaskPartition('next_mask','first_mask','first_mask'),true);
 const b=createScope({accountId,localStorageBacking:storage});
 const profile=JSON.parse(b.window.localStorage.getItem('myProfile'));
 assert.equal(profile.nickname,'B');assert.equal(profile.about,'B person');assert.equal(profile.region,'B region');
 assert.equal(profile.privateField,undefined);assert.equal(b.window.localStorage.getItem('ai_custom_characters'),null);
 assert.equal(storage.getItem(p+'myProfile'),'{"nickname":"A","privateField":"A only"}');
 assert.equal(storage.getItem(p+'ai_custom_characters'),'[{"id":"A-role"}]');
});

test('explicit different old-history owner preserves raw profile and prevents that earlier profile appearing as selected identity',async()=>{
 const accountId='MAO-AAAAAAAAAAAA',p='__mao_account_v1__'+accountId+'__';
 const catalog=[{id:'first_mask',nickname:'A',persona:'A person'},{id:'next_mask',nickname:'B',persona:'B person'}];
 const original='{"nickname":"A","extra":"only A","about":"A person"}';
 const storage=makeStorage({[p+'user_masks']:JSON.stringify(catalog),[p+'active_mask_id']:'first_mask',[p+'myProfile']:original,[p+'chat_history_same']:'old-shared-history'});
 const a=createScope({accountId,localStorageBacking:storage});
 assert.equal(await a.window.__MAO_ACCOUNT_SCOPE__.switchMaskPartition('next_mask','first_mask','next_mask'),true);
 const b=createScope({accountId,localStorageBacking:storage});
 let current=JSON.parse(b.window.localStorage.getItem('myProfile'));
 assert.equal(current.nickname,'B');assert.equal(current.extra,undefined);
 assert.equal(b.window.localStorage.getItem('chat_history_same'),'old-shared-history');
 assert.equal(storage.getItem(p+'myProfile'),original);
 assert.ok(Object.keys(b.window.localStorage).includes('myProfile'));
 assert.equal(Object.keys(b.window.localStorage).filter(k=>k==='myProfile').length,1);
 b.window.localStorage.setItem('myProfile','{"nickname":"B changed"}');
 assert.equal(storage.getItem(p+'myProfile'),original);
 assert.equal(await b.window.__MAO_ACCOUNT_SCOPE__.switchMaskPartition('first_mask','next_mask'),true);
 const c=createScope({accountId,localStorageBacking:storage});
 assert.equal(c.window.localStorage.getItem('myProfile'),original);
 assert.equal(c.window.localStorage.getItem('chat_history_same'),null);
});
