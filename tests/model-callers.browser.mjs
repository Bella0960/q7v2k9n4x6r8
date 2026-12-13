/**
 * R60 B 轨：32 个生产模型调用者 → 真实宿主页面逐页 Chromium 矩阵。
 *
 * 不测代表页：每个包含模型调用代码的宿主页面都在真实 Chromium 中加载，
 * 由本地静态服务器提供页面与脚本，并严格按 Worker 的注入契约写入
 * mao-account-id / mao-account-role / mao-account-scope.js。
 *
 * 每页断言：
 *   1. 账号保护脚本在页面内真正执行（__MAO_ACCOUNT_SCOPE__.ready === true）。
 *   2. 页面自身静态加载的共享传输层（PhoneAPI）可用。
 *   3. 合法作用域下 complete() 真实发出一次模型请求（被本地拦截）。
 *   4. 作用域丢失后 complete() 以 ACCOUNT_SCOPE_UNAVAILABLE 拒绝且零发包。
 *
 * 运行：node --test tests/model-callers.browser.mjs
 * 全部请求本地拦截，不访问真实付费模型，不使用真实账号。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream, existsSync, readFileSync, statSync} from 'node:fs';
import {dirname, extname, join, normalize, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ACCOUNT = 'MAO-SYNTHACCOUNT01';
const MODEL_ORIGIN = 'https://model.invalid';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4',
  '.gif': 'image/gif', '.avif': 'image/avif'
};

function startServer() {
  const server = createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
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

/* 32 个生产模型调用者 → 真实宿主页面。清单缺失/新增会让本测试失败。 */
const CALLER_HOST = {
  'cafe/cafe.html': 'cafe/cafe.html',
  'chat/chat/chat-detail.html': 'chat/chat/chat-detail.html',
  'chat/chat/chat-settings.html': 'chat/chat/chat-settings.html',
  'chat/chat/js/chat-fanwai.js': 'chat/chat/chat-detail.html',
  'chat/date/date.html': 'chat/date/date.html',
  'chat/date/journey.html': 'chat/date/journey.html',
  'chat/footprint/footprint.html': 'chat/footprint/footprint.html',
  'chat/moments/moments.html': 'chat/moments/moments.html',
  'chat/shake/shake.html': 'chat/shake/shake.html',
  'companion/live.html': 'companion/live.html',
  'companion/rituals.html': 'companion/rituals.html',
  'diary/diary.html': 'diary/diary.html',
  'envelope/envelope.html': 'envelope/envelope.html',
  'forum/forum.html': 'forum/forum.html',
  'forum/forum-detail.html': 'forum/forum-detail.html',
  'forum/post-create.html': 'forum/post-create.html',
  'games/games.html': 'games/games.html',
  'games/js/cooking.js': 'games/cooking.html',
  'games/js/interrogation-v20.js': 'games/games.html',
  'library/library.html': 'library/library.html',
  'luck-room/js/luck-room.js': 'luck-room/luck-room.html',
  'novel/js/novel-ai.js': 'novel/novel.html',
  'settings/js/settings.js': 'settings/settings.html',
  'shared/js/chat-notifier.js': 'chat/chat/chat-detail.html',
  'shared/js/phone/image-generation.js': 'chat/chat/chat-detail.html',
  'shared/js/phone/npc-social.js': 'chat/contacts/npc-friends.html',
  'wallet/finance.html': 'wallet/finance.html',
  'worldbook/characters/js/character-ai-drafts.js': 'worldbook/characters/characters.html',
  'worldbook/characters/js/characters-manager.js': 'worldbook/characters/characters.html',
  'worldbook/memory/memory.html': 'worldbook/memory/memory.html'
};

const HOST_PAGES = [...new Set(Object.values(CALLER_HOST))];
/* 调试用：MODEL_MATRIX_ONLY=forum/forum.html 只跑单页。 */
const SELECTED_PAGES = process.env.MODEL_MATRIX_ONLY
  ? HOST_PAGES.filter(page => page === process.env.MODEL_MATRIX_ONLY)
  : HOST_PAGES;

const FIXTURE = `(() => {
  const prefix = '__mao_account_v1__' + encodeURIComponent('${ACCOUNT}') + '__';
  const seed = (key, value) => {
    localStorage.setItem(key, value);
    localStorage.setItem(prefix + key, value);
  };
  seed('ai_custom_characters', JSON.stringify([
    {id:'a', name:'合成角色A', persona:'合成人设A', worldBookIds:['wb1']},
    {id:'b', name:'合成角色B', persona:'合成人设B', worldBookIds:[]}
  ]));
  seed('phone_current_contact', 'a');
  seed('phone_worldbooks', JSON.stringify([
    {id:'wb1', title:'合成世界书', content:'合成设定', scope:'local'}
  ]));
  seed('chat_worldbooks_a', JSON.stringify(['wb1']));
  seed('chat_worldbooks_g1', JSON.stringify(['wb1']));
  seed('chat_memories_a', JSON.stringify([]));
  seed('chat_memories_b', JSON.stringify([]));
  seed('api_settings', JSON.stringify({
    model:'fixture', apiKey:'fixture', baseUrl:'https://model.invalid/v1'
  }));
})();`;

function documentInjection(account) {
  return '<meta name="mao-account-id" content="' + account + '">' +
    '<meta name="mao-account-role" content="user">' +
    '<script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>';
}

/* 与 Worker 一致：注入到 <head> 之后、页面脚本之前。 */
function injectHead(html, account) {
  return html.replace(/<head\b[^>]*>/i, match => match + documentInjection(account));
}

test('32 个模型调用者的宿主页面全部真实加载并通过分发闸门', async t => {
  const {server, origin} = await startServer();
  t.after(() => server.close());
  const browser = await chromium.launch({headless: true});
  t.after(() => browser.close());

  const modelRequests = [];
  const pageErrors = new Map();

  for (const pagePath of SELECTED_PAGES) {
    await t.test(pagePath, async () => {
      const context = await browser.newContext({
        viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true,
        serviceWorkers: 'block', deviceScaleFactor: 2
      });
      const page = await context.newPage();
      try {
        await page.addInitScript(FIXTURE);
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.origin === MODEL_ORIGIN) {
            modelRequests.push({page: pagePath, body: route.request().postDataJSON()});
            return route.fulfill({json: {choices: [{message: {content: '{}'}}]}});
          }
          if (url.origin !== origin) return route.abort();
          if (url.pathname === '/api/accounts/me') {
            return route.fulfill({json: {ok: true, account: {id: ACCOUNT, role: 'user', status: 'active'}}});
          }
          if (url.pathname.startsWith('/api/')) {
            return route.fulfill({json: {ok: true}});
          }
          if (/\.html$/i.test(url.pathname) || url.pathname === '/') {
            const response = await route.fetch();
            const body = await response.text();
            return route.fulfill({response, body: injectHead(body, ACCOUNT)});
          }
          return route.continue();
        });

        const errors = [];
        page.on('pageerror', error => errors.push(String(error && error.message || error)));
        pageErrors.set(pagePath, errors);

        const response = await page.goto(origin + '/' + pagePath, {waitUntil: 'domcontentloaded', timeout: 30000});
        assert.ok(response && response.ok(), pagePath + ' 文档未成功返回');

        await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready === true,
          {timeout: 15000});
        assert.equal(await page.evaluate(() => window.__MAO_ACCOUNT_SCOPE__.accountId),
          ACCOUNT, pagePath + ' 账号作用域未绑定当前页面账号');

        const probe = await page.evaluate(async () => {
          const API = window.PhoneAPI;
          if (!API || typeof API.complete !== 'function') return {transport: false};
          const messages = [{role: 'user', content: 'R60 合成探针'}];
          const outcome = {transport: true};
          try {
            await API.complete({messages, timeoutMs: 8000});
            outcome.valid = {ok: true};
          } catch (error) {
            outcome.valid = {ok: false, code: error && error.code, message: String(error && error.message || error)};
          }
          const original = window.__MAO_ACCOUNT_SCOPE__;
          window.__MAO_ACCOUNT_SCOPE__ = undefined;
          try {
            await API.complete({messages, timeoutMs: 5000});
            outcome.blocked = {ok: true};
          } catch (error) {
            outcome.blocked = {ok: false, code: error && error.code};
          }
          window.__MAO_ACCOUNT_SCOPE__ = original;
          return outcome;
        });

        const pageRequests = () => modelRequests.filter(item => item.page === pagePath);
        const probeRequests = () => pageRequests().filter(item =>
          JSON.stringify(item.body && item.body.messages || []).includes('R60 合成探针'));
        assert.equal(probe.transport, true, pagePath + ' 未加载共享传输层 PhoneAPI');
        assert.equal(probe.valid.ok, true,
          pagePath + ' 合法作用域下模型请求失败：' + JSON.stringify(probe.valid));
        assert.equal(probeRequests().length, 1, pagePath + ' 合法探针必须恰好发出一次');
        const body = probeRequests()[0].body;
        assert.equal(body.stream, false, pagePath + ' 非流式请求必须显式声明 stream:false');
        assert.ok(Array.isArray(body.messages) && body.messages.length > 0,
          pagePath + ' 模型请求必须携带 messages');

        assert.equal(probe.blocked.ok, false, pagePath + ' 作用域丢失后不得继续发包');
        assert.equal(probe.blocked.code, 'ACCOUNT_SCOPE_UNAVAILABLE',
          pagePath + ' 作用域丢失必须以 ACCOUNT_SCOPE_UNAVAILABLE 拒绝');
        assert.equal(probeRequests().length, 1, pagePath + ' 被拒绝的请求不得消耗模型调用');
      } finally {
        await context.close();
      }
    });
  }

  t.diagnostic('host pages=' + SELECTED_PAGES.length + ' callers=' + Object.keys(CALLER_HOST).length);
  for (const [pagePath, errors] of pageErrors) {
    if (errors.length) t.diagnostic('pageerror ' + pagePath + ': ' + errors.slice(0, 3).join(' | '));
  }
});

test('调用者宿主映射与 model-caller-inventory 清单一致', () => {
  const inventory = readFileSync(resolve(root, 'tests/model-caller-inventory.test.mjs'), 'utf8');
  const declared = [...inventory.matchAll(/^  '([^']+)',?$/gm)].map(match => match[1])
    .filter(value => value.includes('/'));
  const expected = Object.keys(CALLER_HOST).sort();
  assert.deepEqual([...declared].sort(), expected,
    '每个模型调用者必须映射到真实宿主页面，清单变化必须同步本矩阵');
  for (const pagePath of HOST_PAGES) {
    assert.ok(existsSync(resolve(root, pagePath)), '宿主页面不存在：' + pagePath);
  }
});
