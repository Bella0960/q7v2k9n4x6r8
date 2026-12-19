/**
 * P0-02b 赴约真实生成 / 字数生效 / 持久化恢复 / 角色隔离（mock 服务商）。
 *
 * 复用 date 页真实路径：#dateInput + #dateSend -> requestReply ->
 * ContextAssembler -> PhoneStream -> 落库 chat_history_<id>（mode=date）。
 * 不使用真实密钥；激活方案与镜像故意不同，验证优先读取 api_active_profile。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.DATE_P0_PORT || 8941);
const BASE = `http://127.0.0.1:${PORT}`;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml'
};
const ACCOUNT = 'MAO-PROBEACCOUNT01';
const MOCK_HOST = 'https://date-active.example/v1';

const ROLE_X = {
  id: 'date_x', name: '林晚', persona: '林晚是水彩插画师，DATE_X_PERSONA_MARK。',
  memory: '她记得和你约在老地方的咖啡馆，DATE_X_MEMORY_MARK。'
};
const ROLE_Y = {
  id: 'date_y', name: '沈昼', persona: '沈昼是夜班医生，DATE_Y_PERSONA_MARK。',
  memory: '他记得一台没做完的手术，DATE_Y_MEMORY_MARK。'
};

function sse(text) {
  return String(text).match(/[\s\S]{1,8}/g)
    .map((p) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
}

function seedFor(roleId) {
  return {
    ai_custom_characters: JSON.stringify([ROLE_X, ROLE_Y]),
    // 镜像故意是另一套失效配置；激活方案必须胜出。
    api_settings: JSON.stringify({
      apiKey: 'mirror-should-not-win', baseUrl: 'https://mirror.invalid/v1', model: 'mirror-model'
    }),
    api_profiles_v1: JSON.stringify([{
      id: 'active-date', name: '赴约激活方案', provider: 'custom',
      baseUrl: MOCK_HOST, apiKey: 'active-date-key', model: 'date-active-model',
      temperature: 0.8, maxTokens: 2048
    }]),
    api_active_profile: 'active-date',
    myProfile: JSON.stringify({ nickname: '阿毛' }),
    ['chat_history_' + ROLE_X.id]: JSON.stringify([]),
    ['chat_history_' + ROLE_Y.id]: JSON.stringify([]),
    ['chat_memories_' + ROLE_X.id]: JSON.stringify([]),
    ['chat_memories_' + ROLE_Y.id]: JSON.stringify([])
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  if (url.pathname === '/api/accounts/me') {
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    return res.end(JSON.stringify({ ok: true, account: { id: ACCOUNT, role: 'super_admin' } }));
  }
  const filePath = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (filePath.endsWith('date.html')) {
    const html = fs.readFileSync(filePath, 'utf8')
      .replace('<head>', `<head><meta name="mao-account-id" content="${ACCOUNT}">`);
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
    return res.end(html);
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

async function openDate(browser, roleId) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const requests = [];
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  await page.route('**/chat/completions', async (route) => {
    const req = route.request();
    let payload = {};
    try { payload = JSON.parse(req.postData() || '{}'); } catch (_) {}
    const system = JSON.stringify(payload.messages || []);
    requests.push({
      url: req.url(),
      authorization: req.headers()['authorization'] || '',
      model: payload.model,
      system
    });
    const who = system.includes('DATE_Y_') ? 'Y' : 'X';
    await route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: sse(who === 'Y' ? '沈昼低声应了一句。DATE_Y_REPLY' : '林晚抬起头。DATE_X_REPLY')
    });
  });
  await page.addInitScript((seed) => {
    // 每次文档（含 reload）都同步账号作用域；种子只在首次写入，避免刷新清空历史。
    window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' };
    if (localStorage.getItem('__date_p0_seed_v1')) return;
    localStorage.setItem('__date_p0_seed_v1', '1');
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, seedFor(roleId));
  await page.goto(`${BASE}/chat/date/date.html?id=${roleId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#dateInput', { timeout: 20000 });
  await page.waitForTimeout(700);
  return { ctx, page, requests, errors };
}

async function main() {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: ['--no-sandbox', '--no-proxy-server']
    });
  } catch (e) {
    console.error('NOT RUN:', e.message);
    process.exit(1);
  }

  const findings = [];
  const check = (name, ok, detail) => {
    findings.push({ name, ok: !!ok });
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  << ' + detail));
  };

  try {
    // ---- 角色 X：短篇档位 + 激活方案 + 记忆/人设 + 落库 ----
    const x = await openDate(browser, ROLE_X.id);

    // 点击“短篇”快捷档位（抽屉 details 可能收起，用 DOM click 走同一事件委托）。
    await x.page.evaluate(() => {
      const btn = document.querySelector('#lengthChoices [data-length="200"]');
      if (btn) btn.click();
    });
    const savedWordBase = await x.page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('date_writing_opts') || '{}').wordBase; } catch (_) { return null; }
    });
    check('短篇档位写入 wordBase=200 并持久化', savedWordBase === 200, 'wordBase=' + savedWordBase);

    await x.page.fill('#dateInput', '我们去看展览吧');
    await x.page.click('#dateSend');

    await x.page.waitForFunction((gid) => {
      const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      return h.some((m) => m.role === 'assistant' && String(m.text || '').includes('DATE_X_REPLY'));
    }, ROLE_X.id, { timeout: 25000 });

    check('恰好 1 次赴约模型请求', x.requests.length === 1, 'count=' + x.requests.length);
    const req = x.requests[0] || {};
    check('使用激活方案密钥（非镜像）', /Bearer active-date-key/.test(req.authorization || ''), req.authorization);
    check('使用激活方案模型', req.model === 'date-active-model', req.model);
    check('请求发往激活方案地址', (req.url || '').includes('date-active.example'), req.url);
    check('短篇字数区间进入请求（160–240 字）', (req.system || '').includes('160–240'), '未找到字数区间');
    check('角色人设进入请求', (req.system || '').includes('DATE_X_PERSONA_MARK'), '');
    check('角色长期记忆进入请求', (req.system || '').includes('DATE_X_MEMORY_MARK'), '');

    const stored = await x.page.evaluate((gid) =>
      JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'), ROLE_X.id);
    const ai = stored.filter((m) => m.role === 'assistant').pop();
    check('赴约回复落库且标记 mode=date', !!ai && ai.mode === 'date' && String(ai.text).includes('DATE_X_REPLY'),
      JSON.stringify(ai && { mode: ai.mode, text: String(ai.text).slice(0, 40) }));

    // 刷新恢复。
    await x.page.reload({ waitUntil: 'domcontentloaded' });
    await x.page.waitForSelector('#dateInput', { timeout: 20000 });
    await x.page.waitForFunction(() => (document.body.innerText || '').includes('DATE_X_REPLY'), null, { timeout: 15000 });
    check('刷新后赴约正文恢复', true);
    check('X 场景无未捕获页面错误', x.errors.length === 0, JSON.stringify(x.errors.slice(0, 3)));
    await x.ctx.close();

    // ---- 角色 Y：独立人设/记忆/历史，不串 X ----
    const y = await openDate(browser, ROLE_Y.id);
    await y.page.fill('#dateInput', '今晚夜班忙吗');
    await y.page.click('#dateSend');
    await y.page.waitForFunction((gid) => {
      const h = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      return h.some((m) => m.role === 'assistant' && String(m.text || '').includes('DATE_Y_REPLY'));
    }, ROLE_Y.id, { timeout: 25000 });
    const ysys = y.requests[0]?.system || '';
    check('Y 请求使用 Y 人设', ysys.includes('DATE_Y_PERSONA_MARK'), '');
    check('Y 请求使用 Y 记忆', ysys.includes('DATE_Y_MEMORY_MARK'), '');
    check('Y 请求不串入 X 人设/记忆', !ysys.includes('DATE_X_PERSONA_MARK') && !ysys.includes('DATE_X_MEMORY_MARK'), '');
    const yHistory = await y.page.evaluate((gid) =>
      JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]'), ROLE_Y.id);
    check('Y 历史独立且不含 X 回复', yHistory.every((m) => !String(m.text || '').includes('DATE_X_REPLY')), '');
    check('Y 场景无未捕获页面错误', y.errors.length === 0, JSON.stringify(y.errors.slice(0, 3)));
    await y.ctx.close();
  } catch (e) {
    console.error('FATAL', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }

  const failed = findings.filter((f) => !f.ok);
  console.log('---');
  console.log(`total: ${findings.length}, pass: ${findings.length - failed.length}, fail: ${failed.length}`);
  if (failed.length) process.exit(1);
}

main();
