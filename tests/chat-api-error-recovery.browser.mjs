/**
 * P0-02e API 异常修正与恢复浏览器回归（mock 服务商，不使用真实密钥）。
 *
 * 覆盖：
 *  - 401 后修改为有效方案（模拟设置保存后的持久化结果）→ RETRY → 成功并清除失败标记；
 *    RETRY 不新增用户消息，且重试请求使用最新密钥/模型；
 *  - 404 模型不存在 / 429 限流 / 402 额度不足 / 空响应：失败落库、错误码可区分、不自动无限重试；
 *  - 断网与连接超时由 PhoneStream 快速返回错误而非挂死；
 *  - 失败浮层与聊天记录不泄露完整密钥。
 *
 * 运行：CHROMIUM_PATH=/path/to/chrome node tests/chat-api-error-recovery.browser.mjs
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8',
  '.mjs': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8',
  '.json': 'application/json;charset=utf-8'
};
const ACCOUNT = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const MOCK_BASE = 'https://mock-api-errors.test/v1';
const CID = 'err_a';
const OLD_KEY = 'bad-secret-key-OLD';
const NEW_KEY = 'good-secret-key-NEW';

function sse(text) {
  return String(text).match(/[\s\S]{1,8}/g)
    .map((p) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
}

function startServer() {
  return http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/api/accounts/me') {
      res.writeHead(200, { 'Content-Type': MIME['.json'] });
      return res.end(JSON.stringify({ ok: true, account: ACCOUNT }));
    }
    const filePath = path.join(ROOT, urlPath);
    if (!filePath.startsWith(ROOT)) { res.writeHead(403); return res.end('forbidden'); }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) { res.writeHead(404); return res.end('not found'); }
      if (MIME[path.extname(filePath).toLowerCase()]?.startsWith('text/html')) {
        const inject = `<meta name="mao-account-id" content="${ACCOUNT.id}">` +
          `<meta name="mao-account-role" content="${ACCOUNT.role}">` +
          '<script src="/shared/js/mao-account-scope.js"></script>';
        return res.end(fs.readFileSync(filePath, 'utf8').replace(/<head[^>]*>/i, (h) => h + inject));
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(filePath).pipe(res);
    });
  });
}

async function openPage(browser, port, routeHandler) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
  });
  const requests = [];
  await ctx.route(MOCK_BASE + '/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    let payload = {};
    try { payload = JSON.parse(route.request().postData() || '{}'); } catch (_) {}
    requests.push({
      model: payload.model,
      authorization: route.request().headers()['authorization'] || '',
      payload
    });
    await routeHandler(route, payload, requests.length);
  });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
  await page.addInitScript(() => {
    if (localStorage.getItem('__api_error_seed')) return;
    localStorage.setItem('__api_error_seed', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'err_a', name: '错误测试角色', persona: '你是错误恢复测试角色。ERR_PERSONA', createdAt: 1 }
    ]));
    const profile = {
      id: 'errp', name: 'err', provider: 'custom', baseUrl: 'https://mock-api-errors.test/v1',
      apiKey: 'bad-secret-key-OLD', model: 'old-model', temperature: 0.7
    };
    localStorage.setItem('api_profiles_v1', JSON.stringify([profile]));
    localStorage.setItem('api_active_profile', 'errp');
    localStorage.setItem('api_settings', JSON.stringify(profile));
    localStorage.setItem('chat_history_err_a', '[]');
  });
  await page.goto(`http://127.0.0.1:${port}/chat/v21/r21.html?id=${CID}&type=role&name=ERR`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#messageInput', { timeout: 20000 });
  await page.waitForFunction(() => window.MaoV21Chat && typeof window.MaoV21Chat.sendText === 'function', null, { timeout: 15000 });
  return { ctx, page, requests, pageErrors };
}

async function send(page, text = '触发一次请求') {
  await page.fill('#messageInput', text);
  await page.evaluate(() => {
    const form = document.querySelector('#messageInput')?.closest('form');
    if (form && form.requestSubmit) form.requestSubmit();
  });
}

async function waitUserFailed(page, timeout = 20000) {
  await page.waitForFunction((cid) => {
    const h = JSON.parse(localStorage.getItem('chat_history_' + cid) || '[]');
    const u = h.find((m) => m.role === 'user');
    return u && u.sendFailed === true;
  }, CID, { timeout });
  return page.evaluate((cid) => {
    const h = JSON.parse(localStorage.getItem('chat_history_' + cid) || '[]');
    const u = h.find((m) => m.role === 'user');
    return { reason: u && u.sendFailedReason, userCount: h.filter((m) => m.role === 'user').length, assistantCount: h.filter((m) => m.role === 'assistant').length };
  }, CID);
}

const jsonError = (status, code, message) => (route) => route.fulfill({
  status,
  headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
  body: JSON.stringify({ error: { code, message } })
});

async function main() {
  const server = startServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--no-sandbox', '--no-proxy-server']
  });
  const results = [];
  const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  << ' + detail)); };

  try {
    // 1) 401 -> 改配置 -> RETRY 成功并清除标记，不新增用户消息，使用新密钥/模型。
    {
      let mode = 'unauthorized';
      const { ctx, page, requests } = await openPage(browser, port, async (route) => {
        if (mode === 'unauthorized') {
          return jsonError(401, 'invalid_api_key', 'invalid key')(route);
        }
        return route.fulfill({
          status: 200,
          headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
          body: sse('换钥后恢复_OK')
        });
      });
      await send(page);
      const failed = await waitUserFailed(page);
      check('401 后用户消息标记失败且错误码为 HTTP_401', /401/.test(failed.reason || ''), JSON.stringify(failed));
      check('401 不自动重试（仅 1 次请求）', requests.length === 1, 'count=' + requests.length);
      check('首次请求使用旧密钥', /bad-secret-key-OLD/.test(requests[0].authorization), requests[0].authorization);

      await page.waitForFunction(() => /身份验证.*401/.test(document.querySelector('#overlay')?.innerText || ''));
      const overlayText1 = await page.evaluate(() => document.querySelector('#overlay')?.innerText || '');
      check('R21 错误浮层显示 401 和身份验证', /身份验证.*401/.test(overlayText1), overlayText1);
      check('错误浮层不泄露完整密钥', !overlayText1.includes(OLD_KEY), '');
      const stored1 = await page.evaluate((cid) => localStorage.getItem('chat_history_' + cid) || '', CID);
      check('失败记录不写入密钥', !stored1.includes(OLD_KEY), '');

      // 模拟设置页保存新方案后持久化的结果（运行时每次生成重新解析激活方案）。
      await page.evaluate(({ key, model }) => {
        const profiles = JSON.parse(localStorage.getItem('api_profiles_v1') || '[]');
        profiles[0].apiKey = key;
        profiles[0].model = model;
        localStorage.setItem('api_profiles_v1', JSON.stringify(profiles));
        localStorage.setItem('api_settings', JSON.stringify(profiles[0]));
      }, { key: NEW_KEY, model: 'fixed-model' });
      mode = 'recovered';

      await page.click('#overlay .actions button:has-text("RETRY")');
      await page.waitForFunction((cid) => {
        const h = JSON.parse(localStorage.getItem('chat_history_' + cid) || '[]');
        const u = h.find((m) => m.role === 'user');
        return h.some((m) => m.role === 'assistant' && String(m.text).includes('恢复_OK')) &&
          u && u.sendFailed !== true;
      }, CID, { timeout: 20000 });

      const after = await page.evaluate((cid) => {
        const h = JSON.parse(localStorage.getItem('chat_history_' + cid) || '[]');
        const u = h.find((m) => m.role === 'user');
        return {
          userCount: h.filter((m) => m.role === 'user').length,
          assistantCount: h.filter((m) => m.role === 'assistant').length,
          failed: !!(u && u.sendFailed),
          texts: h.map((m) => m.text)
        };
      }, CID);
      check('RETRY 成功后失败标记清除', after.failed === false, '');
      check('RETRY 不重复插入用户消息（仍 1 条用户）', after.userCount === 1, 'users=' + after.userCount);
      check('RETRY 产生 1 条助手回复', after.assistantCount >= 1, 'assistants=' + after.assistantCount);
      const retryReq = requests[requests.length - 1];
      check('重试请求使用新密钥', new RegExp(NEW_KEY).test(retryReq.authorization), retryReq.authorization);
      check('重试请求使用新模型', retryReq.model === 'fixed-model', retryReq.model);
      check('重试总请求数为 2（401 + 成功），无无限重试', requests.length === 2, 'count=' + requests.length);
      await ctx.close();
    }

    // 2) 错误码矩阵：404 / 429 / 402 / 空响应，均失败落库且不自动连发。
    const matrix = [
      { name: '模型不存在 404', expect: /404/, handle: jsonError(404, 'model_not_found', 'no model') },
      { name: '限流 429', expect: /PROVIDER_RATE_LIMITED/, handle: jsonError(429, 'rate_limit_exceeded', 'slow down') },
      { name: '额度不足 402', expect: /PROVIDER_QUOTA_EXHAUSTED/, handle: jsonError(402, 'insufficient_quota', 'quota') },
      { name: '额度不足 429', expect: /PROVIDER_QUOTA_EXHAUSTED/, handle: jsonError(429, 'insufficient_quota', 'provider-private-sentinel') },
      { name: '非流式额度不足 429', nonStream: true, expect: /PROVIDER_QUOTA_EXHAUSTED/, handle: jsonError(429, 'insufficient_quota', 'provider-private-sentinel') },
      { name: '流内额度不足', expect: /PROVIDER_QUOTA_EXHAUSTED/, handle: route => route.fulfill({
        status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
        body: 'data: {"error":{"code":"insufficient_quota","message":"provider-private-sentinel"}}\n\n'
      }) },
      { name: '未知 429', expect: /HTTP_429/, handle: jsonError(429, 'other', 'provider-private-sentinel') },
      {
        name: '空响应', expect: /empty|EMPTY_REPLY/i,
        handle: (route) => route.fulfill({
          status: 200,
          headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
          body: 'data: [DONE]\n\n'
        })
      }
    ];
    for (const item of matrix) {
      const { ctx, page, requests } = await openPage(browser, port, item.handle);
      if (item.nonStream) await page.evaluate(cid => localStorage.setItem('chat_stream_' + cid, '0'), CID);
      await send(page, '矩阵-' + item.name);
      const failed = await waitUserFailed(page);
      await page.waitForTimeout(800);
      check(item.name + ' 错误码正确', item.expect.test(failed.reason || ''), JSON.stringify(failed));
      const expectedLabel = ({'模型不存在 404':'404', '限流 429':'请求太频繁', '额度不足 402':'额度已用完', '额度不足 429':'额度已用完', '非流式额度不足 429':'额度已用完', '流内额度不足':'额度已用完', '未知 429':'没说明是频率限制还是额度不足', '空响应':'没有返回有效文本'})[item.name];
      await page.waitForFunction(text => (document.querySelector('#overlay')?.innerText || '').includes(text), expectedLabel);
      const overlay = await page.locator('#overlay').innerText();
      check(item.name + ' 浮层说明可见', overlay.includes(expectedLabel), overlay);
      const stored = await page.evaluate(cid => localStorage.getItem('chat_history_' + cid) || '', CID);
      check(item.name + ' 不泄露服务商详情', !overlay.includes('provider-private-sentinel') && !stored.includes('provider-private-sentinel'), '');
      check(item.name + ' 仅 1 条用户消息', failed.userCount === 1, 'users=' + failed.userCount);
      check(item.name + ' 不自动无限重试（请求<=2）', requests.length <= 2, 'count=' + requests.length);
      await ctx.close();
    }

    // 3) 断网：请求被中断时快速失败而非挂死。
    {
      const { ctx, page } = await openPage(browser, port, (route) => route.abort('failed'));
      await send(page, '断网');
      const failed = await waitUserFailed(page);
      await page.waitForFunction(() => /没连上模型服务/.test(document.querySelector('#overlay')?.innerText || ''));
      check('断网时浮层说明可见', /没连上模型服务/.test(await page.locator('#overlay').innerText()), '');
      check('断网被标记失败且有网络类错误码', /network|abort|CHAT_SERVICE|Failed/i.test(failed.reason || ''), JSON.stringify(failed));
      await ctx.close();
    }

    // 4) 连接/看门狗超时：直接用小超时调用 PhoneStream，验证有界返回。
    {
      const { ctx, page } = await openPage(browser, port, () => new Promise(() => {}));
      const outcome = await page.evaluate(async (baseUrl) => {
        const started = Date.now();
        const r = await window.PhoneStream.chat({
          baseUrl, apiKey: 'k', model: 'hang-model',
          messages: [{ role: 'user', content: 'x' }],
          connectMs: 300, watchdogMs: 300
        });
        return { ok: r.ok, kind: r.error && r.error.kind, elapsed: Date.now() - started };
      }, MOCK_BASE + '/v1');
      check('超时在约 1 秒内有界返回错误', outcome.ok === false && outcome.elapsed < 4000, JSON.stringify(outcome));
      await ctx.close();
    }
  } catch (e) {
    console.error('FATAL', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }

  const failedCount = results.filter((r) => !r.ok).length;
  console.log('---');
  console.log(`total: ${results.length}, pass: ${results.length - failedCount}, fail: ${failedCount}`);
  if (failedCount) process.exit(1);
}

main();
