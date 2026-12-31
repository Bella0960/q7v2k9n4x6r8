/**
 * B01-03 账号 scope 全生命周期真实浏览器回归（Chromium）。
 *
 * 与 tests/account-storage-isolation.test.mjs 的 VM 模拟互补：
 * 这里使用真实 localStorage / sessionStorage / IndexedDB / CacheStorage，
 * 两个真实标签页、真实 location.replace 跳转与真实 storage 事件。
 * 只使用合成账号，不连接 Worker、生产库或真实用户数据。
 *
 * 运行：node tests/account-scope-lifecycle.browser.mjs
 * 前置：npm ci（需要 Playwright Chromium）
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const SCRIPT = readFileSync(new URL('../shared/js/mao-account-scope.js', import.meta.url), 'utf8');
const ACCOUNT_A = 'MAO-SYNTHSCOPEA001';
const ACCOUNT_B = 'MAO-SYNTHSCOPEB001';
const results = [];

function appHtml(accountId, role = 'user') {
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="mao-account-id" content="' + accountId + '">' +
    '<meta name="mao-account-role" content="' + role + '">' +
    '<script src="/shared/js/mao-account-scope.js"></script>' +
    '</head><body><div id="app">synthetic</div></body></html>';
}

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/app.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(appHtml(url.searchParams.get('account') || ACCOUNT_A, url.searchParams.get('role') || 'user'));
    return;
  }
  if (url.pathname === '/shared/js/mao-account-scope.js') {
    response.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
    response.end(SCRIPT);
    return;
  }
  if (url.pathname === '/account/index.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end('<!doctype html><html><body>synthetic-account-entry</body></html>');
    return;
  }
  if (url.pathname === '/plain.html') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end('<!doctype html><html><body>plain</body></html>');
    return;
  }
  response.writeHead(404);
  response.end('not found');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;

async function ok(route, accountId = ACCOUNT_A, role = 'user') {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'cache-control': 'no-store' },
    body: JSON.stringify({ ok: true, account: { id: accountId, role, status: 'active' } })
  });
}

function fail(route, status, code) {
  return route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'cache-control': 'no-store' },
    body: JSON.stringify({ ok: false, error: { code, message: code } })
  });
}

async function newContext() {
  const context = await browser.newContext();
  const state = { handler: route => ok(route) };
  await context.route('**/api/accounts/me', route => state.handler(route));
  return { context, state };
}

async function readScope(page) {
  return page.evaluate(() => ({
    ready: Boolean(window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.ready),
    accountId: window.__MAO_ACCOUNT_SCOPE__ ? window.__MAO_ACCOUNT_SCOPE__.accountId : null
  }));
}

async function idbWrite(page, name, value) {
  return page.evaluate(async ({ name, value }) => {
    return await new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('kv');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(value, 'k');
        tx.oncomplete = () => { db.close(); resolve(true); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, { name, value });
}

async function cacheWrite(page, name, text) {
  return page.evaluate(async ({ name, text }) => {
    const cache = await caches.open(name);
    await cache.put('/synthetic.txt', new Response(text, { headers: { 'content-type': 'text/plain' } }));
    return true;
  }, { name, text });
}

let browser = null;
let stage = 'start';
try {
  browser = await chromium.launch(process.env.EDGE_TEST ? {channel:'msedge'} : {});
  stage = 'two-tabs';
  const { context, state } = await newContext();

  // 1) 两个真实标签页、两个合成账号：三种存储互不串号。
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  state.handler = route => {
    const header = String(route.request().headers()['x-mao-account-context'] || '');
    return ok(route, header === ACCOUNT_B ? ACCOUNT_B : ACCOUNT_A);
  };
  await pageA.goto(origin + '/app.html?account=' + ACCOUNT_A);
  await pageB.goto(origin + '/app.html?account=' + ACCOUNT_B);
  assert.deepEqual(await readScope(pageA), { ready: true, accountId: ACCOUNT_A });
  assert.deepEqual(await readScope(pageB), { ready: true, accountId: ACCOUNT_B });

  await pageA.evaluate(() => {
    localStorage.setItem('chat', 'A');
    sessionStorage.setItem('draft', 'A');
  });
  await pageB.evaluate(() => {
    localStorage.setItem('chat', 'B');
    sessionStorage.setItem('draft', 'B');
  });
  assert.equal(await pageA.evaluate(() => localStorage.getItem('chat')), 'A');
  assert.equal(await pageB.evaluate(() => localStorage.getItem('chat')), 'B');
  assert.equal(await pageA.evaluate(() => sessionStorage.getItem('draft')), 'A','session storage stays scoped');
  assert.equal(await pageA.evaluate(() => localStorage.length), 1, 'A only enumerates its own key');
  await idbWrite(pageA, 'phone-db', 'A');
  await idbWrite(pageB, 'phone-db', 'B');
  await cacheWrite(pageA, 'media', 'A');
  await cacheWrite(pageB, 'media', 'B');

  const plain = await context.newPage();
  await plain.goto(origin + '/plain.html');
  const raw = await plain.evaluate(async () => {
    const localKeys = Object.keys(localStorage).sort();
    const databases = (await indexedDB.databases()).map(item => item.name).sort();
    const cacheNames = (await caches.keys()).sort();
    const bodies = {};
    for (const name of cacheNames) {
      const cache = await caches.open(name);
      const found = await cache.match('/synthetic.txt');
      bodies[name] = found ? await found.text() : null;
    }
    return { localKeys, databases, cacheNames, bodies };
  });
  assert.deepEqual(raw.localKeys.filter(key => key.endsWith('__chat')).length, 2,
    'raw storage holds one namespace per account');
  assert.ok(raw.localKeys.some(key => key.includes(ACCOUNT_A) && key.endsWith('__chat')));
  assert.ok(raw.localKeys.some(key => key.includes(ACCOUNT_B) && key.endsWith('__chat')));
  assert.equal(raw.databases.filter(name => name.endsWith('phone-db')).length, 2);
  assert.equal(raw.cacheNames.filter(name => name.endsWith('media')).length, 2);
  const bodyA = raw.bodies[raw.cacheNames.find(name => name.includes(ACCOUNT_A))];
  const bodyB = raw.bodies[raw.cacheNames.find(name => name.includes(ACCOUNT_B))];
  assert.equal(bodyA, 'A');
  assert.equal(bodyB, 'B');
  results.push('两标签页真实 localStorage / IndexedDB / CacheStorage 隔离');

  // 2) 同页切换账号：旧 scope 立即失效，不静默改挂到新账号。
  stage = 'same-page-switch';
  const oldStorage = await pageA.evaluateHandle(() => window.localStorage);
  const switchResult = await pageA.evaluate(async () => {
    document.querySelector('meta[name="mao-account-id"]').content = 'MAO-SYNTHSCOPEB001';
    await new Promise(resolve => {
      const script = document.createElement('script');
      script.src = '/shared/js/mao-account-scope.js?' + Date.now();
      script.onload = resolve;
      script.onerror = resolve;
      document.head.appendChild(script);
    });
    await new Promise(resolve => setTimeout(resolve, 50));
    return {
      ready: Boolean(window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.ready),
      blocked: document.documentElement.textContent.includes('账号数据隔离暂不可用')
    };
  });
  assert.equal(switchResult.ready, false, 'old scope must not stay ready after an identity switch');
  assert.equal(switchResult.blocked, true, 'the unsafe old page must be stopped');
  const closed = await pageA.evaluate(proxy => {
    let writeError = '';
    let read = null;
    let length = -1;
    try { proxy.setItem('late', 'x'); } catch (error) { writeError = String(error.message || error); }
    try { read = proxy.getItem('chat'); } catch (error) { read = 'THREW:' + error.message; }
    try { length = proxy.length; } catch (error) { length = -1; }
    return { writeError, read, length };
  }, oldStorage);
  assert.match(closed.writeError, /会话已失效|存储访问被拒绝/);
  assert.equal(closed.read, null, 'old page reads must not expose the previous account data');
  assert.equal(closed.length, 0);
  const idbClosed = await pageA.evaluate(async () => {
    try { await indexedDB.open('late-db', 1); return 'opened'; }
    catch (error) { return String(error.message || error); }
  });
  assert.match(idbClosed, /会话已失效|存储访问被拒绝/);
  const cacheClosed = await pageA.evaluate(async () => {
    try { await caches.open('late-cache'); return 'opened'; }
    catch (error) { return String(error.message || error); }
  });
  assert.match(cacheClosed, /会话已失效|存储访问被拒绝/);
  results.push('同页账号切换后旧页面读写与 IndexedDB/Cache 全部拒绝');

  await context.close();

  stage = 'session-401';
  // 3) 真实 401：确认失效后跳转账号入口，而不是继续展示旧页面。
  {
    const session = await newContext();
    const page = await session.context.newPage();
    await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
    await page.waitForTimeout(1100);
    session.state.handler = route => fail(route, 401, 'LOGIN_REQUIRED');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForURL('**/account/index.html', { timeout: 5000 });
    results.push('真实 401 会话失效触发账号入口跳转');
    await session.context.close();
  }

  stage = 'identity-changed';
  // 4) 身份被切换（403 IDENTITY_AUTHORITY_CHANGED）跳转 switched=1。
  {
    const session = await newContext();
    const page = await session.context.newPage();
    await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
    await page.waitForTimeout(1100);
    session.state.handler = route => fail(route, 403, 'IDENTITY_AUTHORITY_CHANGED');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForURL('**/account/index.html?switched=1', { timeout: 5000 });
    results.push('403 身份改变跳转 switched=1');
    await session.context.close();
  }

  stage = 'plain-403-5xx';
  // 5) 普通 403 与 5xx 不代表退出：不跳转、不清数据，但页面暂停为
  //    可重试状态，探针恢复 active 后才解锁（720 整改口径）。
  for (const [status, code] of [[403, 'ADMIN_ONLY'], [500, 'SERVER_ERROR']]) {
    const session = await newContext();
    const page = await session.context.newPage();
    await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
    await page.waitForTimeout(1100);
    await page.evaluate(() => localStorage.setItem('keep', 'still-here'));
    session.state.handler = route => status === 500
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
      : fail(route, status, code);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(600);
    assert.equal(page.url(), origin + '/app.html?account=' + ACCOUNT_A, 'unconfirmed failure must not redirect');
    assert.equal((await readScope(page)).ready, false, 'unconfirmed failure pauses the open page');
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('mao-account-gate-retry'))), true);
    session.state.handler = route => ok(route);
    await page.click('#mao-account-gate-retry');
    await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready === true, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => localStorage.getItem('keep')), 'still-here');
    await session.context.close();
  }
  results.push('普通 403 / 5xx 不误退出、暂停可重试且保留本地数据');

  stage = 'late-probe';
  // 6) 迟到的旧探测结果不能覆盖更新的有效会话。
  {
    const session = await newContext();
    const page = await session.context.newPage();
    await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
    await page.waitForTimeout(1200);
    let first = true;
    session.state.handler = async route => {
      if (first) {
        first = false;
        await new Promise(resolve => setTimeout(resolve, 1500));
        return fail(route, 401, 'LOGIN_REQUIRED');
      }
      return ok(route);
    };
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(1100);
    session.state.handler = route => ok(route);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(1700);
    assert.equal(page.url(), origin + '/app.html?account=' + ACCOUNT_A,
      'a stale late 401 must not log out a newer verified session');
    assert.equal((await readScope(page)).ready, true);
    results.push('迟到旧探测结果被丢弃，不覆盖新会话');
    await session.context.close();
  }

  stage = 'relogin';
  // 7) 重新登录后旧数据仍在，另一账号数据不受影响。
  {
    const session = await newContext();
    const page = await session.context.newPage();
    session.state.handler = route => {
      const header = String(route.request().headers()['x-mao-account-context'] || '');
      return ok(route, header === ACCOUNT_B ? ACCOUNT_B : ACCOUNT_A);
    };
    await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
    await page.evaluate(() => localStorage.setItem('chat', 'A'));
    await page.waitForTimeout(1100);
    session.state.handler = route => fail(route, 401, 'LOGIN_REQUIRED');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForURL('**/account/index.html', { timeout: 5000 });

    session.state.handler = route => {
      const header = String(route.request().headers()['x-mao-account-context'] || '');
      return ok(route, header === ACCOUNT_B ? ACCOUNT_B : ACCOUNT_A);
    };
    await page.goto(origin + '/app.html?account=' + ACCOUNT_B);
    await page.evaluate(() => localStorage.setItem('chat', 'B'));
    await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
    assert.equal(await page.evaluate(() => localStorage.getItem('chat')), 'A',
      're-login must restore the same account namespace');
    await page.goto(origin + '/app.html?account=' + ACCOUNT_B);
    assert.equal(await page.evaluate(() => localStorage.getItem('chat')), 'B');
    results.push('退出后重新登录保留各自账号数据');
    await session.context.close();
  }

  stage = 'revoked-handles';
  // 8) 会话失效后，失效前已持有的 localStorage/IndexedDB/Cache 句柄必须全部拒绝。
  //    用「同页身份切换」触发失效（不导航，文档存储仍可访问，才能验证旧句柄）。
  {
    const session = await newContext();
    const page = await session.context.newPage();
    session.state.handler = route => ok(route);
    await page.goto(origin + '/app.html?account=' + ACCOUNT_A);
    assert.deepEqual(await readScope(page), { ready: true, accountId: ACCOUNT_A });

    const prepared = await page.evaluate(async () => {
      localStorage.setItem('held_key', 'v1');
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('held-db', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('kv');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const cache = await caches.open('held-cache');
      await cache.put('/held.txt', new Response('v1'));
      window.__heldDb = db;
      window.__heldCache = cache;
      return { read: localStorage.getItem('held_key') };
    });
    assert.equal(prepared.read, 'v1');

    const switched = await page.evaluate(async () => {
      document.querySelector('meta[name="mao-account-id"]').content = 'MAO-SYNTHSCOPEB001';
      await new Promise(resolve => {
        const script = document.createElement('script');
        script.src = '/shared/js/mao-account-scope.js?' + Date.now();
        script.onload = resolve;
        script.onerror = resolve;
        document.head.appendChild(script);
      });
      await new Promise(resolve => setTimeout(resolve, 60));
      return {
        ready: Boolean(window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.ready),
        blocked: document.documentElement.textContent.includes('账号数据隔离暂不可用')
      };
    });
    assert.equal(switched.ready, false, '失效后 ready 必须为 false');

    const after = await page.evaluate(async () => {
      const out = { read: null, readError: null, writeError: null, txError: null,
        cacheError: null, cacheMatchError: null, openError: null, guarded: window.__heldDb?.__maoScopeGuarded === true };
      try { out.read = localStorage.getItem('held_key'); } catch (e) { out.read = 'threw'; out.readError = String(e && e.message || e); }
      try { localStorage.setItem('held_key', 'v2'); } catch (e) { out.writeError = String(e && e.message || e); }
      try { window.__heldDb.transaction('kv').objectStore('kv').put('v2', 'k'); }
      catch (e) { out.txError = String(e && e.message || e); }
      try { await window.__heldCache.put('/held2.txt', new Response('v2')); }
      catch (e) { out.cacheError = String(e && e.message || e); }
      try { await window.__heldCache.match('/held.txt'); }
      catch (e) { out.cacheMatchError = String(e && e.message || e); }
      try { indexedDB.open('held-db'); } catch (e) { out.openError = String(e && e.message || e); }
      return out;
    });
    assert.equal(after.read, null, '失效后不得继续读取旧账号数据: ' + String(after.readError));
    assert.match(after.writeError || '', /会话已失效|存储访问被拒绝/);
    assert.match(after.txError || '', /会话已失效|存储访问被拒绝/, '失效前打开的 IndexedDB 连接必须拒绝新事务');
    assert.equal(after.guarded, true, '失效前打开的 IndexedDB 连接必须已安装守卫');
    assert.match(after.cacheError || '', /会话已失效|存储访问被拒绝/, '失效前打开的 Cache 句柄必须拒绝写入');
    assert.match(after.cacheMatchError || '', /会话已失效|存储访问被拒绝/, '失效前打开的 Cache 句柄必须拒绝读取');
    assert.match(after.openError || '', /会话已失效|存储访问被拒绝/);
    results.push('失效前已持有的 localStorage/IndexedDB/Cache 句柄在失效后全部拒绝');
    await session.context.close();
  }

  stage = 'super-admin-revoke';
  // 9) super_admin 同样受会话失效约束：保留原始键，但不得绕过失效保护。
  {
    const session = await newContext();
    const page = await session.context.newPage();
    session.state.handler = route => ok(route, ACCOUNT_A, 'super_admin');
    await page.goto(origin + '/app.html?account=' + ACCOUNT_A + '&role=super_admin');
    assert.deepEqual(await readScope(page), { ready: true, accountId: ACCOUNT_A });

    const prepared = await page.evaluate(async () => {
      localStorage.setItem('creator_key', 'v1');
      const cache = await caches.open('creator-cache');
      await cache.put('/c.txt', new Response('v1'));
      window.__creatorCache = cache;
      return { read: localStorage.getItem('creator_key'), rawKeys: Object.keys(localStorage) };
    });
    assert.equal(prepared.read, 'v1');
    assert.equal(prepared.rawKeys.includes('creator_key'), true, 'super_admin 必须使用原始键，不加账号前缀');

    const switched = await page.evaluate(async () => {
      document.querySelector('meta[name="mao-account-id"]').content = 'MAO-SYNTHSCOPEB001';
      document.querySelector('meta[name="mao-account-role"]').content = 'user';
      await new Promise(resolve => {
        const script = document.createElement('script');
        script.src = '/shared/js/mao-account-scope.js?' + Date.now();
        script.onload = resolve;
        script.onerror = resolve;
        document.head.appendChild(script);
      });
      await new Promise(resolve => setTimeout(resolve, 60));
      return { ready: Boolean(window.__MAO_ACCOUNT_SCOPE__ && window.__MAO_ACCOUNT_SCOPE__.ready) };
    });
    assert.equal(switched.ready, false, 'super_admin 失效后 ready 必须为 false');

    const after = await page.evaluate(async () => {
      const out = { read: null, readError: null, writeError: null, cacheError: null, openError: null };
      try { out.read = localStorage.getItem('creator_key'); } catch (e) { out.read = 'threw'; out.readError = String(e && e.message || e); }
      try { localStorage.setItem('creator_key', 'v2'); } catch (e) { out.writeError = String(e && e.message || e); }
      try { await window.__creatorCache.put('/c2.txt', new Response('v2')); }
      catch (e) { out.cacheError = String(e && e.message || e); }
      try { indexedDB.open('creator-db'); } catch (e) { out.openError = String(e && e.message || e); }
      return out;
    });
    assert.equal(after.read, null, 'super_admin 失效后不得继续读取创作者数据: ' + String(after.readError));
    assert.match(after.writeError || '', /会话已失效|存储访问被拒绝/);
    assert.match(after.cacheError || '', /会话已失效|存储访问被拒绝/);
    assert.match(after.openError || '', /会话已失效|存储访问被拒绝/);
    results.push('super_admin 会话失效后不再拥有存储/IndexedDB/Cache 访问权限');
    await session.context.close();
  }

  console.log('ACCOUNT_SCOPE_BROWSER_PASS ' + results.length + '/9');
  for (const line of results) console.log('PASS ' + line);
} catch (error) {
  console.error('ACCOUNT_SCOPE_BROWSER_FAIL stage=' + stage, String(error?.stack || error).slice(0, 1600));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  await new Promise(resolve => server.close(resolve));
}
