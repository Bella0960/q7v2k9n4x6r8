/**
 * P0 增量 9 任务 01：账号双上下文实时浏览器探针（清偿遗留验收缺口）。
 *
 * 场景（真实页面真实发送链路，拦截 /chat/completions 计数与延迟）：
 *   S1 账号 A 发送：恰好 1 次请求，请求体只含 A 账号的角色/世界书/记忆上下文。
 *   S2 账号 B 发送：B 上下文进入，A 账号独有内容不得出现（双上下文隔离）。
 *   S3 流中切换账号：响应延迟期间使账号作用域失效 → 迟到响应不得落盘
 *      （聊天历史不得写入跨账号 AI 回复）。
 *   S4 刷新恢复：A 会话刷新后历史消息完整保留（用户+AI 两条）。
 *
 * 服务：node http 静态服务 repo 根目录；chat-detail.html 和 r21.html 按 ?acc=A|B 注入
 * 对应账号 meta（super_admin 合规 ID 模式）。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const repo = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const PORT = Number(process.env.ACC_PORT || 8935);
const BASE = `http://127.0.0.1:${PORT}`;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

const ACCOUNTS = {
  A: { id: 'MAO-AAAAAAAAAAAA', roleId: 'role_a' },
  B: { id: 'MAO-BBBBBBBBBBBB', roleId: 'role_b' }
};

const ROLE_A = {
  id: 'role_a', name: 'A甲', worldBookIds: ['wa'],
  persona: 'accountA独特设定：A甲是一名自由插画师，主画水彩。',
  tone: '温柔但嘴硬'
};
const ROLE_B = {
  id: 'role_b', name: 'B乙', worldBookIds: ['wb'],
  persona: 'accountB独特设定：B乙是一名船舶维修师，常驻船坞。',
  tone: '大嗓门'
};

function seedFor(accountKey) {
  const role = accountKey === 'A' ? ROLE_A : ROLE_B;
  const wbId = accountKey === 'A' ? 'wa' : 'wb';
  const wbContent = accountKey === 'A' ? 'A甲私设：画具按颜色排列。' : 'B乙私设：只在船坞工作。';
  const memory = accountKey === 'A' ? 'A甲的私人记忆：上周去旧书店。' : 'B乙的私人记忆：上周修过一艘帆船。';
  return {
    ai_custom_characters: JSON.stringify([role]),
    phone_worldbooks: JSON.stringify([{ id: wbId, title: wbId, scope: 'local', content: wbContent }]),
    chat_worldbooks: undefined,
    ['chat_worldbooks_' + role.id]: JSON.stringify([wbId]),
    ['chat_history_' + role.id]: JSON.stringify([]),
    ['chat_memories_' + role.id]: JSON.stringify([
      { source: 'manual', status: 'fixed', content: memory, createdAt: 1 }
    ]),
    api_settings: JSON.stringify({ apiKey: 'sk-probe', baseUrl: 'https://probe.invalid/v1', model: 'probe-model' }),
    myProfile: JSON.stringify({ nickname: '阿毛' })
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  let filePath = path.join(repo, decodeURIComponent(url.pathname));
  if (!filePath.startsWith(repo)) { res.writeHead(403); res.end(); return; }
  if (filePath.endsWith('chat-detail.html') || filePath.endsWith('/chat/v21/r21.html')) {
    const accKey = (url.searchParams.get('acc') || 'A').toUpperCase();
    const account = ACCOUNTS[accKey] || ACCOUNTS.A;
    const html = fs.readFileSync(filePath, 'utf8')
      .replace('<head>', '<head><meta name="mao-account-id" content="' + account.id + '">');
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(html);
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
});

async function openPage(browser, accountKey, seeds, responseGate) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const completions = [];
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (/\/chat\/completions/.test(url)) {
      completions.push({ body: route.request().postDataJSON() });
      // Hold the response until the account scope changes, independent of credential transport.
      if (responseGate) await responseGate;
      return route.fulfill({
        status: 200, contentType: 'text/event-stream',
        body: 'data: {"choices":[{"delta":{"content":"（探针回复）知道啦。"}}]}\n\n' +
          'data: {"choices":[{"delta":{"content":"这一句不应落盘。"}}]}\n\n' +
          'data: [DONE]\n\n'
      });
    }
    if (url === BASE + '/api/accounts/me') {
      return route.fulfill({ json: { ok: true, account: { id: account.id, role: 'super_admin', status: 'active' } } });
    }
    return url.startsWith(BASE + '/') ? route.continue() : route.abort();
  });
  const account = ACCOUNTS[accountKey];
  await page.addInitScript(`(() => {
    window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: '${account.id}', role: 'super_admin' };
    const d = ${JSON.stringify(seeds)};
    for (const [k,v] of Object.entries(d)) {
      if (v === undefined) continue;
      // 历史键幂等种子：刷新时不得重置已落盘的会话记录。
      if (k.indexOf('chat_history_') === 0 && localStorage.getItem(k) !== null) continue;
      localStorage.setItem(k,v);
    }
  })();`);
  await page.goto(`${BASE}/chat/chat/chat-detail.html?id=${account.roleId}&type=role&acc=${accountKey}`,
    { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#messageInput', { timeout: 20000 });
  await page.waitForTimeout(900);
  return { ctx, page, completions, errors };
}

async function send(page) {
  await page.fill('#messageInput', '你好呀');
  await page.click('#p-chat .composer-row .send[type="submit"]');
  await page.waitForTimeout(7000);
}

async function readHistory(page, roleId) {
  return page.evaluate(id => {
    try { return JSON.parse(localStorage.getItem('chat_history_' + id) || '[]'); }
    catch (_) { return null; }
  }, roleId);
}

async function main() {
  await new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await (process.env.ENGINE === 'webkit' ? webkit : chromium).launch({ headless: true });
  const findings = [];
  const check = (name, ok, detail) => {
    findings.push({ name, ok: !!ok, detail });
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  << ' + detail));
  };
  try {
    // S1 账号 A 发送
    const a = await openPage(browser, 'A', seedFor('A'));
    await send(a.page);
    const bodyA = JSON.stringify(a.completions[0] && a.completions[0].body || {});
    check('S1: 恰好 1 次模型请求', a.completions.length === 1, 'count=' + a.completions.length);
    check('S1: A 账号角色人设进入请求', bodyA.includes('accountA独特设定'), '');
    check('S1: A 账号世界书进入请求', bodyA.includes('A甲私设'), '');
    check('S1: A 账号记忆进入请求', bodyA.includes('A甲的私人记忆'), '');
    check('S1: 页面无未捕获异常', a.errors.length === 0, JSON.stringify(a.errors));

    // S4 刷新恢复（A 会话）
    await a.page.reload({ waitUntil: 'domcontentloaded' });
    await a.page.waitForSelector('#messageInput', { timeout: 20000 });
    await a.page.waitForTimeout(800);
    const historyA = await readHistory(a.page, 'role_a');
    check('S4: 刷新后历史保留用户消息', Array.isArray(historyA) && historyA.some(m => m &&
      m.role === 'user' && m.text === '你好呀' && !m.sendFailed),
      JSON.stringify((historyA || []).map(m => m && [m.role, String(m.text || '').slice(0, 12)]).slice(0, 4)));
    check('S4: 刷新后历史保留 AI 回复', Array.isArray(historyA) && historyA.some(m => m &&
      (m.role === 'assistant' || m.role === 'received') && String(m.text || '').includes('探针回复')),
      JSON.stringify((historyA || []).map(m => m && [m.role, String(m.text || '').slice(0, 12)]).slice(0, 4)));
    await a.ctx.close();

    // S2 账号 B 发送（同浏览器独立上下文）
    const b = await openPage(browser, 'B', seedFor('B'));
    await send(b.page);
    const bodyB = JSON.stringify(b.completions[0] && b.completions[0].body || {});
    check('S2: 恰好 1 次模型请求', b.completions.length === 1, 'count=' + b.completions.length);
    check('S2: B 账号角色人设进入请求', bodyB.includes('accountB独特设定'), '');
    check('S2: B 账号世界书进入请求', bodyB.includes('B乙私设'), '');
    check('S2: B 账号记忆进入请求', bodyB.includes('B乙的私人记忆'), '');
    check('S2: A 账号独有内容不得进入 B 请求', !bodyB.includes('accountA独特设定') &&
      !bodyB.includes('A甲私设') && !bodyB.includes('A甲的私人记忆'), '');
    check('S2: 页面无未捕获异常', b.errors.length === 0, JSON.stringify(b.errors));
    await b.ctx.close();

    // S3 流中切换账号：延迟响应 + 作用域失效 → 迟到回复不得落盘
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const late = await openPage(browser, 'A', seedFor('A'), gate);
    await late.page.fill('#messageInput', '你好呀');
    const request = late.page.waitForRequest('**/chat/completions*', {timeout:15000});
    try {
      await late.page.click('#p-chat .composer-row .send[type="submit"]');
      await request;
      await late.page.evaluate(() => {
        window.__MAO_ACCOUNT_SCOPE__ = { ready: false, accountId: 'MAO-AAAAAAAAAAAA', role: 'super_admin' };
      });
    } finally {
      release();
    }
    await late.page.waitForTimeout(8000);
    const historyLate = await readHistory(late.page, 'role_a');
    assert.equal(late.completions.length, 1);
    assert.ok(Array.isArray(historyLate) && historyLate.some(m => m?.role === 'user' && m.text === '你好呀'));
    const lateCommitted = historyLate.some(m => m &&
      (m.role === 'assistant' || m.role === 'received') && /探针回复|不应落盘/.test(String(m.text || '')));
    check('S3: 作用域失效后迟到回复不得落盘', !lateCommitted,
      JSON.stringify((historyLate || []).map(m => m && [m.role, String(m.text || '').slice(0, 12)]).slice(0, 5)));
    await late.ctx.close();
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }

  const failed = findings.filter(f => !f.ok);
  console.log('---');
  console.log('total: ' + findings.length + ', pass: ' + (findings.length - failed.length) + ', fail: ' + failed.length);
  if (failed.length) process.exit(1);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
