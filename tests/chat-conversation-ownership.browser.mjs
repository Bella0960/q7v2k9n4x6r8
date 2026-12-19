/**
 * P0-02d 生成中切换会话 / 账号的在途归属浏览器回归（mock 服务商，无真实密钥）。
 *
 * 验证：
 *  1. A 会话请求在途时切到 B：A 不锁 B，B 可独立发送；
 *  2. A 成功响应延迟返回时只写回 A，不污染 B 的消息/生成状态，不弹错误浮层/RETRY；
 *     A 用户消息不被错误标记 sendFailed；
 *  3. 切走后 A 发生真实服务商错误：失败标记保留在 A（回到 A 可重试），但不在 B 弹浮层；
 *  4. 生成中账号切换：旧账号成功响应不写入、不标失败、不弹当前会话错误。
 *
 * 运行：CHROMIUM_PATH=/path/to/chrome node tests/chat-conversation-ownership.browser.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8',
  '.mjs': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8',
  '.json': 'application/json;charset=utf-8', '.svg': 'image/svg+xml'
};
const ACCOUNT = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const MOCK_BASE = 'https://mock-ownership.test/v1';
const A = 'own_a';
const B = 'own_b';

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

async function seedContext(browser, port) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
  });
  const gates = [];
  await ctx.route(MOCK_BASE + '/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    let payload = {};
    try { payload = JSON.parse(route.request().postData() || '{}'); } catch (_) {}
    const blob = JSON.stringify(payload.messages || []);
    const who = blob.includes('PERSONA_A_MARK') ? A : B;
    gates.push({
      who,
      fulfillOk: (text) => route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
        body: sse(text)
      }),
      fulfillFail: () => route.fulfill({
        status: 503,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: { message: 'mock provider failure' } })
      })
    });
  });

  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));

  await page.addInitScript(() => {
    if (localStorage.getItem('__ownership_seed_v1')) return;
    localStorage.setItem('__ownership_seed_v1', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'own_a', name: '甲角色', persona: '你是甲。PERSONA_A_MARK', createdAt: 1 },
      { id: 'own_b', name: '乙角色', persona: '你是乙。PERSONA_B_MARK', createdAt: 1 }
    ]));
    const profile = {
      id: 'ownp', name: 'own', provider: 'custom', baseUrl: 'https://mock-ownership.test/v1',
      apiKey: 'ownership-key', model: 'ownership-model', temperature: 0.7
    };
    localStorage.setItem('api_profiles_v1', JSON.stringify([profile]));
    localStorage.setItem('api_active_profile', 'ownp');
    localStorage.setItem('api_settings', JSON.stringify(profile));
    localStorage.setItem('chat_history_own_a', '[]');
    localStorage.setItem('chat_history_own_b', '[]');
  });

  await page.goto(`http://127.0.0.1:${port}/chat/v21/r21.html?id=${A}&type=role&name=A`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#messageInput', { timeout: 20000 });
  await page.waitForFunction(() => window.MaoV21Chat && typeof window.MaoV21Chat.sendText === 'function', null, { timeout: 15000 });
  return { ctx, page, gates, pageErrors };
}

async function sendViaUI(page, text) {
  await page.fill('#messageInput', text);
  await page.evaluate(() => {
    const form = document.querySelector('#messageInput')?.closest('form');
    if (form && form.requestSubmit) form.requestSubmit();
  });
}

async function waitGate(gates, who, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const g = gates.find((x) => x.who === who && !x.used);
    if (g) { g.used = true; return g; }
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('等待请求超时: ' + who);
}

async function history(page, id) {
  return page.evaluate((cid) => JSON.parse(localStorage.getItem('chat_history_' + cid) || '[]'), id);
}
function overlayActive(page) {
  return page.evaluate(() => {
    const el = document.querySelector('#overlay');
    const retry = document.querySelector('#overlay .actions button');
    return { active: !!(el && el.classList.contains('active')), retryText: retry ? retry.textContent : '' };
  });
}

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
    // 场景 1：切会话 + 迟到成功响应 + B 并发不被锁。
    {
      const { ctx, page, gates, pageErrors } = await seedContext(browser, port);
      await sendViaUI(page, 'AAA 我是 A 的消息');
      const gateA = await waitGate(gates, A);

      await page.evaluate((bid) => window.MaoV21Chat.open({ id: bid, type: 'role', name: '乙' }), B);
      const busy = await page.evaluate(() => ({
        a: window.MaoV21Chat.isBusy('own_a'),
        b: window.MaoV21Chat.isBusy('own_b'),
        current: window.MaoV21Chat.current().id
      }));
      check('A 在途时 A 忙、B 不忙且当前为 B', busy.a === true && busy.b === false && busy.current === B, JSON.stringify(busy));

      await sendViaUI(page, 'BBB 我是 B 的消息');
      const gateB = await waitGate(gates, B);
      check('A 未完成时 B 仍可发起请求（发送锁按会话隔离）', !!gateB, '');

      gateA.fulfillOk('A迟到回复_ALATE');
      await page.waitForFunction(() => {
        const h = JSON.parse(localStorage.getItem('chat_history_own_a') || '[]');
        return h.some((m) => m.role === 'assistant' && String(m.text || '').includes('ALATE'));
      }, null, { timeout: 15000 });
      await page.waitForTimeout(300);

      const histA = await history(page, A);
      const histB = await history(page, B);
      const userA = histA.find((m) => m.role === 'user');
      check('A 用户消息未被错误标记失败', userA && userA.sendFailed !== true, JSON.stringify(userA && userA.sendFailed));
      check('A 迟到回复写回 A 历史', histA.some((m) => m.role === 'assistant' && String(m.text).includes('ALATE')), '');
      check('B 历史未被 A 回复污染', !histB.some((m) => String(m.text || '').includes('ALATE')) &&
        histB.every((m) => m.role === 'user' || !String(m.text).includes('ALATE')), JSON.stringify(histB.map((m) => m.text)));
      check('当前仍停留在 B', (await page.evaluate(() => window.MaoV21Chat.current().id)) === B, '');
      const ov = await overlayActive(page);
      check('切走后 A 迟到成功不在 B 弹错误浮层/RETRY', ov.active === false && !/RETRY/i.test(ov.retryText), JSON.stringify(ov));
      check('场景1 无页面错误', pageErrors.length === 0, JSON.stringify(pageErrors.slice(0, 2)));

      gateB.fulfillOk('B正常回复_BOK');
      await page.waitForFunction(() => {
        const h = JSON.parse(localStorage.getItem('chat_history_own_b') || '[]');
        return h.some((m) => m.role === 'assistant' && String(m.text || '').includes('BOK'));
      }, null, { timeout: 15000 });
      check('B 响应正常落库', (await history(page, B)).some((m) => m.role === 'assistant'), '');
      await ctx.close();
    }

    // 场景 2：切走后 A 真实失败 -> 标记保留在 A，但 B 不弹浮层。
    {
      const { ctx, page, gates } = await seedContext(browser, port);
      await sendViaUI(page, 'AAA 会失败');
      const gateA = await waitGate(gates, A);
      await page.evaluate((bid) => window.MaoV21Chat.open({ id: bid, type: 'role', name: '乙' }), B);
      gateA.fulfillFail();
      await page.waitForFunction(() => {
        const h = JSON.parse(localStorage.getItem('chat_history_own_a') || '[]');
        const u = h.find((m) => m.role === 'user');
        return u && u.sendFailed === true;
      }, null, { timeout: 15000 });
      const ov = await overlayActive(page);
      check('切走后 A 真实失败不在当前 B 弹浮层/RETRY', ov.active === false && !/RETRY/i.test(ov.retryText), JSON.stringify(ov));
      check('B 历史未写入 A 失败回复', (await history(page, B)).length === 0, '');
      await ctx.close();
    }

    // 场景 3：生成中切换账号（meta 账号代际变化），旧成功响应不写不标错。
    {
      const { ctx, page, gates } = await seedContext(browser, port);
      await sendViaUI(page, 'AAA 账号切换');
      const gateA = await waitGate(gates, A);
      await page.evaluate(() => {
        const meta = document.querySelector('meta[name="mao-account-id"]');
        if (meta) meta.setAttribute('content', 'MAO-OTHER-ACCOUNT');
      });
      gateA.fulfillOk('不应写入的旧账号回复');
      await page.waitForTimeout(1200);
      const histA = await history(page, A);
      check('账号切换后旧响应不写入原存储', !histA.some((m) => m.role === 'assistant'), JSON.stringify(histA.map((m) => [m.role, m.sendFailed])));
      check('账号切换不把用户消息标成生成失败', histA.every((m) => m.sendFailed !== true), '');
      const ov = await overlayActive(page);
      check('账号切换不在当前页弹错误浮层/RETRY', ov.active === false && !/RETRY/i.test(ov.retryText), JSON.stringify(ov));
      await ctx.close();
    }
  } catch (e) {
    console.error('FATAL', e && e.stack || e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }

  const failed = results.filter((r) => !r.ok);
  console.log('---');
  console.log(`total: ${results.length}, pass: ${results.length - failed.length}, fail: ${failed.length}`);
  if (failed.length) process.exit(1);
}

main();
