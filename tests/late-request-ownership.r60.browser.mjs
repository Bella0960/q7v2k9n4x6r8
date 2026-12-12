/**
 * R60 B 轨：账号 / 角色切换后的迟到请求归属（真实 Chromium）。
 *
 * 覆盖两条共享链路：
 *   A. PhoneEngine.refreshApp / refreshAll：请求发出后切换当前角色或账号作用域，
 *      迟到回包必须被拒绝（CONTEXT_TARGET_CHANGED），且不得把结果写入任何存储。
 *   B. 真实聊天页：流式请求发出后账号作用域变化，迟到回复不得落库到任何命名空间。
 *
 * 全部请求本地拦截；不访问真实模型、不使用真实账号。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream, readFileSync, statSync} from 'node:fs';
import {dirname, extname, join, normalize, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ACCOUNT = 'MAO-SYNTHACCOUNT01';
const OTHER_ACCOUNT = 'MAO-SYNTHACCOUNT02';
const OTHER_ROLE = 'b';
const MODEL_ORIGIN = 'https://model.invalid';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2'
};

function startServer(extraRoutes = {}) {
  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const extra = extraRoutes[url.pathname];
      if (extra) { res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'}); res.end(extra); return; }
      let pathname = decodeURIComponent(url.pathname);
      if (pathname.endsWith('/')) pathname += 'index.html';
      const file = normalize(join(root, pathname));
      if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
      const stat = statSync(file);
      if (stat.isDirectory()) { res.writeHead(302, {location: pathname + '/'}); res.end(); return; }
      res.writeHead(200, {'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store'});
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404, {'content-type': 'text/plain'});
      res.end('not found');
    }
  });
  return new Promise(done => server.listen(0, '127.0.0.1', () => done({
    server, origin: 'http://127.0.0.1:' + server.address().port
  })));
}

const ENGINE_FIXTURE = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta name="mao-account-id" content="${ACCOUNT}">
<meta name="mao-account-role" content="user">
<script src="/shared/js/mao-account-scope.js?v=4"></script>
<script src="/shared/js/phone/phone_storage.js"></script>
<script src="/shared/js/phone/role-worldbook-bindings.js"></script>
<script src="/shared/js/phone/chat-context-policy.js"></script>
<script src="/shared/js/phone/phone_api.js"></script>
<script src="/shared/js/phone/phone_context.js"></script>
<script src="/shared/js/phone/phone_apps.js"></script>
<script src="/shared/js/phone/phone_engine.js"></script>
</head><body></body></html>`;

const scopePrefix = account => '__mao_account_v1__' + encodeURIComponent(account) + '__';
const ENGINE_SEED = `(() => {
  const prefix = ${JSON.stringify(scopePrefix(ACCOUNT))};
  const seed = (key, value) => { localStorage.setItem(prefix + key, value); };
  seed('ai_custom_characters', JSON.stringify([
    {id:'a', name:'合成角色A', persona:'合成人设A'},
    {id:'b', name:'合成角色B', persona:'合成人设B'}
  ]));
  seed('phone_current_contact', 'a');
  seed('phone_worldbooks', '[]');
  seed('chat_memories_a', '[]');
  seed('chat_memories_b', '[]');
  seed('api_settings', JSON.stringify({model:'fixture', apiKey:'fixture', baseUrl:'https://model.invalid/v1'}));
})();`;

function documentRoutes(pagePath, origin, account = ACCOUNT) {
  return async route => {
    const url = new URL(route.request().url());
    if (url.origin === MODEL_ORIGIN) return route.fulfill({json: {choices: [{message: {content: '{}'}}]}});
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/accounts/me') {
      return route.fulfill({json: {ok: true, account: {id: account, role: 'user', status: 'active'}}});
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({json: {ok: true}});
    if (/\.html$/i.test(url.pathname) || url.pathname === '/') {
      const response = await route.fetch();
      const body = (await response.text()).replace(/<head\b[^>]*>/i, head => head +
        '<meta name="mao-account-id" content="' + account + '">' +
        '<meta name="mao-account-role" content="user">' +
        '<script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>');
      return route.fulfill({response, body});
    }
    return route.continue();
  };
}

test('PhoneEngine：请求发出后切换当前角色，迟到回包被拒绝且不写入任何角色数据', async t => {
  const {server, origin} = await startServer();
  t.after(() => server.close());
  const browser = await chromium.launch({headless: true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  t.after(() => page.close());

  const request = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === MODEL_ORIGIN) {
      request.resolve(route.request().postDataJSON());
      await release.promise;
      return route.fulfill({json: {choices: [{message: {content: '{"items":["迟到结果"]}'}}]}});
    }
    return documentRoutes(null, origin)(route);
  });
  await page.route(origin + '/engine-fixture.html', route => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: ENGINE_FIXTURE
  }));
  await page.addInitScript(ENGINE_SEED);
  await page.goto(origin + '/engine-fixture.html');
  await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready === true);

  const storageBefore = await page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort()));
  const run = page.evaluate(async () => {
    const appId = window.PhoneApps.list()[0].id;
    try {
      await window.PhoneEngine.refreshApp({contactId: 'a', appId});
      return {ok: true};
    } catch (error) {
      return {ok: false, message: String(error && error.message || error)};
    }
  });
  await request.promise;
  await page.evaluate(role => localStorage.setItem('phone_current_contact', role), OTHER_ROLE);
  release.resolve();
  const outcome = await run;
  assert.equal(outcome.ok, false, '切换角色后迟到回包必须被拒绝');
  assert.match(outcome.message, /CONTEXT_TARGET_CHANGED|CONTEXT_ACCOUNT_CHANGED/,
    '拒绝原因必须明确是上下文归属变化：' + outcome.message);
  const storageAfter = await page.evaluate(() => JSON.stringify(Object.keys(localStorage)
    .filter(key => key !== 'api_call_logs').sort()));
  assert.equal(storageAfter, storageBefore, '迟到回包不得写入任何应用数据键');
  const leaked = await page.evaluate(() => {
    const hits = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (String(localStorage.getItem(key) || '').includes('迟到结果')) hits.push(key);
    }
    return hits;
  });
  assert.deepEqual(leaked, [], '迟到回包内容不得进入任何存储：' + leaked.join(','));
});

test('PhoneEngine：请求发出后账号作用域失效，迟到回包被拒绝', async t => {
  const {server, origin} = await startServer();
  t.after(() => server.close());
  const browser = await chromium.launch({headless: true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  t.after(() => page.close());

  const request = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === MODEL_ORIGIN) {
      request.resolve(route.request().postDataJSON());
      await release.promise;
      return route.fulfill({json: {choices: [{message: {content: '{"items":[]}'}}]}});
    }
    return documentRoutes(null, origin)(route);
  });
  await page.route(origin + '/engine-fixture.html', route => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: ENGINE_FIXTURE
  }));
  await page.addInitScript(ENGINE_SEED);
  await page.goto(origin + '/engine-fixture.html');
  await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready === true);

  const run = page.evaluate(async () => {
    const appId = window.PhoneApps.list()[0].id;
    try {
      await window.PhoneEngine.refreshApp({contactId: 'a', appId});
      return {ok: true};
    } catch (error) {
      return {ok: false, message: String(error && error.message || error)};
    }
  });
  await request.promise;
  await page.evaluate(() => { window.__MAO_ACCOUNT_SCOPE__ = undefined; });
  release.resolve();
  const outcome = await run;
  assert.equal(outcome.ok, false, '账号作用域失效后迟到回包必须被拒绝');
  assert.match(outcome.message, /CONTEXT_TARGET_CHANGED|CONTEXT_ACCOUNT_CHANGED/);
});

test('真实聊天页：流式请求中途账号作用域变化，迟到回复不得落库', async t => {
  const {server, origin} = await startServer();
  t.after(() => server.close());
  const browser = await chromium.launch({headless: true, args: ['--disable-dev-shm-usage']});
  t.after(() => browser.close());
  const page = await browser.newPage();
  t.after(() => page.close());

  const request = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === MODEL_ORIGIN && url.pathname.endsWith('/chat/completions')) {
      request.resolve(route.request().postDataJSON());
      await release.promise;
      return route.fulfill({
        contentType: 'text/event-stream; charset=utf-8',
        body: 'data: {"choices":[{"delta":{"content":"LATE_REPLY_AFTER_ACCOUNT_SWITCH"}}]}\n\n' +
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
      });
    }
    return documentRoutes('chat/chat/chat-detail.html', origin)(route);
  });
  const prefix = scopePrefix(ACCOUNT);
  await page.addInitScript(({prefix}) => {
    const seed = (key, value) => localStorage.setItem(prefix + key, value);
    seed('ai_custom_characters', JSON.stringify([{id:'a', name:'合成角色A', persona:'合成人设A'}]));
    seed('phone_current_contact', 'a');
    seed('phone_worldbooks', '[]');
    seed('chat_worldbooks_a', '[]');
    seed('phone_data_v2', JSON.stringify({a: {chat: {history: []}}}));
    // Seed the verified primary too. Legacy-only history intentionally blocks writes.
    seed('chat_history_a', '[]');
    seed('api_settings', JSON.stringify({model:'fixture', apiKey:'fixture', baseUrl:'https://model.invalid/v1'}));
  }, {prefix});

  await page.goto(origin + '/chat/chat/chat-detail.html?id=a');
  await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready === true);
  await page.waitForFunction(() => document.querySelector('#chat-input'));
  await page.locator('#chat-input').fill('R60 迟到归属探针');
  await page.locator('#chat-input').press('Enter');
  await request.promise;

  // 账号作用域在请求中途变化（模拟另一个账号接管 / 会话切换）。
  await page.evaluate(account => {
    window.__MAO_ACCOUNT_SCOPE__ = Object.freeze({accountId: account, role: 'user', ready: true});
  }, OTHER_ACCOUNT);
  release.resolve();
  await page.waitForTimeout(1500);

  const leaked = await page.evaluate(() => {
    const hits = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      const value = localStorage.getItem(key) || '';
      if (value.includes('LATE_REPLY_AFTER_ACCOUNT_SWITCH')) hits.push(key);
    }
    return hits;
  });
  assert.deepEqual(leaked, [], '账号切换后的迟到回复不得写入任何本地存储：' + leaked.join(','));
});

test('group speaker muted before response leaves no temporary bubble or saved reply', {timeout: 20000}, async t => {
  const {server, origin} = await startServer();
  t.after(() => server.close());
  const browser = await chromium.launch({headless: true});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 390, height: 844}});
  const local = documentRoutes('chat/chat/chat-detail.html', origin);
  let calls = 0;
  await page.route('**/*', async route => {
    if (new URL(route.request().url()).origin !== MODEL_ORIGIN) return local(route);
    calls++;
    await page.evaluate(() => {
      const groups = JSON.parse(localStorage.getItem('phone_groups'));
      groups[0].members[0].muted = true;
      localStorage.setItem('phone_groups', JSON.stringify(groups));
    });
    return route.fulfill({
      contentType: 'text/event-stream',
      body: 'data: {"choices":[{"delta":{"content":"等会儿见。"}}]}\n\ndata: [DONE]\n\n'
    });
  });
  await page.addInitScript(prefix => {
    const roles = [{id: 'a', name: '阿甲', persona: '住在海边。'}];
    const seed = (key, data) => localStorage.setItem(prefix + key, JSON.stringify(data));
    seed('ai_custom_characters', roles);
    seed('phone_groups', [{id: 'g1', name: '测试群', ownerId: '__user', members: roles}]);
    seed('chat_history_g1', []);
    seed('api_settings', {model: 'fixture', apiKey: 'fixture', baseUrl: 'https://model.invalid/v1'});
  }, scopePrefix(ACCOUNT));
  await page.goto(origin + '/chat/chat/chat-detail.html?id=g1');
  await page.evaluate(() => window.sendMsg({text: '@阿甲 几点见？'}));
  assert.equal(calls, 1);
  assert.doesNotMatch(await page.locator('#chat-messages').innerText(), /等会儿见/);
  assert.deepEqual(await page.evaluate(() =>
    JSON.parse(localStorage.getItem('chat_history_g1')).map(m => m.role)), ['user']);
});
