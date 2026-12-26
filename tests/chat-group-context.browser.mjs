/**
 * P0 增量 8：群聊统一上下文协调的真实 Chromium 和 WebKit 验证。
 *
 * 场景（真实页面真实发送链路，拦截 /chat/completions 计数）：
 *   G1 正常群聊（@林晚 → role_x 发言）：恰好 1 次请求；请求体含发言角色人设/
 *      人物关系、其私设与群共享书、群公开共同记忆；不含其他成员私设。
 *   G2 @指定成员（@陈屿 → role_y 发言）：恰好 1 次请求；上下文切换为 role_y，
 *      其私设进入、role_x 私设不得进入。
 *   G3 协调模块缺失：chat-role-context.js 加载失败 → 0 次请求 + 用户可见
 *      错误提示，禁止回退页面旧算法。
 *
 * 服务：node http 静态服务 repo 根目录（同 chat-atomic-multipage 模式），
 * 服务 chat-detail.html 和 r21.html 时注入 mao-account-id meta（super_admin 合规 ID）。
 * 发言者选择走既有机制（@提及定向），不测协调层的选择职责。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { writeFileSync } from 'node:fs';

const repo = process.env.GROUP_REPO
  ? path.resolve(process.env.GROUP_REPO)
  : path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const PORT = Number(process.env.GROUP_PORT || 8933);
const BASE = `http://127.0.0.1:${PORT}`;
const DUMP_DIR = process.env.GROUP_DUMP || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  let filePath = path.join(repo, decodeURIComponent(url.pathname));
  if (!filePath.startsWith(repo)) { res.writeHead(403); res.end(); return; }
  if (filePath.endsWith('chat-detail.html') || filePath.endsWith('/chat/v21/r21.html')) {
    const html = fs.readFileSync(filePath, 'utf8')
      .replace('<head>', '<head><meta name="mao-account-id" content="MAO-PROBEACCOUNT01">');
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

const ROLES = [
  {
    id: 'role_x', name: '林晚', worldBookIds: ['wx'],
    persona: '林晚是一名自由插画师，住在老城区，主画水彩和分镜。她讨厌别人碰她的画具。',
    tone: '温柔但嘴硬，句尾爱拖「嘛」', talkativeness: 50
  },
  {
    id: 'role_y', name: '陈屿', worldBookIds: ['wy'],
    persona: '陈屿是一名船舶维修师，在南方船坞工作，一年回来两次。',
    tone: '大嗓门，说话直接', talkativeness: 50
  }
];
const BOOKS = [
  { id: 'g_common', title: '群共享', scope: 'local', content: '群内共享设定：这个群每周三聚餐。' },
  { id: 'wx', title: 'X私设', scope: 'local', content: '林晚的私设：她的画具必须按颜色排列。' },
  { id: 'wy', title: 'Y私设', scope: 'local', content: '陈屿的私设：他只在船坞工作。' }
];
const GROUP = { id: 'g1', name: '测试群', members: [
  { id: 'role_x', name: '林晚' }, { id: 'role_y', name: '陈屿' }], avatar: '' };

const seedData = {
  ai_custom_characters: JSON.stringify(ROLES),
  phone_worldbooks: JSON.stringify(BOOKS),
  phone_groups: JSON.stringify([GROUP]),
  chat_history_g1: JSON.stringify([]),
  chat_rp_protocol_: '你是{{char}}。世界书：{{worldbook}}',
  chat_worldbooks_g1: JSON.stringify(['g_common']),
  chat_worldbooks_role_x: JSON.stringify(['wx']),
  chat_worldbooks_role_y: JSON.stringify(['wy']),
  chat_memories_g1: JSON.stringify([
    { source: 'group_manual', status: 'confirmed', content: '群聊上周三一起聚餐了', createdAt: 1 }
  ]),
  worldbook_categories: '[]',
  api_settings: JSON.stringify({ apiKey: 'sk-probe-test', baseUrl: 'https://probe.invalid/v1', model: 'probe-model' }),
  myProfile: JSON.stringify({ nickname: '阿毛', about: '普通用户' })
};

const INIT_SCOPE = `(() => {
  window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' };
  const d = ${JSON.stringify(seedData)};
  for (const [k,v] of Object.entries(d)) localStorage.setItem(k,v);
})();`;

async function runScenario(browser, name, { mention, abortAssembler }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const completions = [];
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));

  await page.route('**/*', async route => {
    const url = route.request().url();
    if (/\/chat\/completions/.test(url)) {
      completions.push(route.request().postDataJSON());
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ choices: [{ message: { content: '（群聊验证回复）好呀。' } }] })
      });
    }
    if (abortAssembler && /chat-role-context\.js/.test(url)) return route.abort();
    if (url === BASE + '/api/accounts/me') return route.fulfill({ json: { ok: true, account: { id: 'MAO-PROBEACCOUNT01', role: 'super_admin', status: 'active' } } });
    return url.startsWith(BASE + '/') ? route.continue() : route.abort();
  });

  await page.addInitScript(INIT_SCOPE);
  await page.goto(`${BASE}/chat/chat/chat-detail.html?id=g1&type=group`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#messageInput', { timeout: 20000 });
  await page.waitForTimeout(900);

  if (mention) {
    await page.fill('#messageInput', mention);
    await page.press('#messageInput', 'Enter');
    await page.waitForTimeout(7000);
  }

  const toastText = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.toast, [class*="toast"], #overlay'));
    return els.filter(e => e.getClientRects().length).map(e => e.textContent.trim()).filter(Boolean);
  });

  await ctx.close();
  return { name, completions, toastText, errors };
}

async function main() {
  await new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await (process.env.ENGINE === 'webkit' ? webkit : chromium).launch({ headless: true });
  const results = [];
  try {
    results.push(await runScenario(browser, 'G1-normal-role_x', { mention: '@林晚 今天画了什么呀？' }));
    results.push(await runScenario(browser, 'G2-mention-role_y', { mention: '@陈屿 在船坞吗？' }));
    results.push(await runScenario(browser, 'G3-assembler-missing', { mention: '@林晚 在吗', abortAssembler: true }));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }

  const findings = [];
  const check = (name, ok, detail) => {
    findings.push({ name, ok: !!ok, detail });
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  << ' + detail));
  };
  const bodyOf = r => JSON.stringify(r.completions);

  if (DUMP_DIR) {
    for (const r of results) {
      if (r.completions.length) {
        writeFileSync(path.join(DUMP_DIR, r.name + '.json'), bodyOf(r), 'utf8');
        console.log('dumped', r.name);
      }
    }
  }

  const [g1, g2, g3] = results;

  check('G1: 恰好 1 次模型请求', g1.completions.length === 1, 'count=' + g1.completions.length);
  check('G1: 发言角色 role_x 人设进入请求', bodyOf(g1).includes('自由插画师'), '');
  check('G1: 不带入另一成员人设', !bodyOf(g1).includes('船舶维修师'), '');
  check('G1: role_x 私设进入', bodyOf(g1).includes('画具必须按颜色排列'), '');
  check('G1: 群共享书进入', bodyOf(g1).includes('每周三聚餐'), '');
  check('G1: 群公开共同记忆进入', bodyOf(g1).includes('群聊上周三一起聚餐了'), '');
  check('G1: role_y 私设不得进入', !bodyOf(g1).includes('只在船坞工作'), '');
  check('G1: 页面无未捕获异常', g1.errors.length === 0, JSON.stringify(g1.errors));

  check('G2: 恰好 1 次模型请求', g2.completions.length === 1, 'count=' + g2.completions.length);
  check('G2: 发言角色 role_y 人设进入请求', bodyOf(g2).includes('船舶维修师'), '');
  check('G2: 不带入另一成员人设', !bodyOf(g2).includes('自由插画师'), '');
  check('G2: role_y 私设进入', bodyOf(g2).includes('只在船坞工作'), '');
  check('G2: role_x 私设不得进入', !bodyOf(g2).includes('画具必须按颜色排列'), '');
  check('G2: 群公开共同记忆进入', bodyOf(g2).includes('群聊上周三一起聚餐了'), '');
  check('G2: 页面无未捕获异常', g2.errors.length === 0, JSON.stringify(g2.errors));

  check('G3: 协调模块缺失 → 0 次模型请求', g3.completions.length === 0, 'count=' + g3.completions.length);
  check('G3: 用户可见上下文错误提示', g3.toastText.some(t => t.includes('上下文协调模块不可用')),
    JSON.stringify(g3.toastText));
  check('G3: 页面无未捕获异常', g3.errors.length === 0, JSON.stringify(g3.errors));

  const failed = findings.filter(f => !f.ok);
  console.log('---');
  console.log('total: ' + findings.length + ', pass: ' + (findings.length - failed.length) + ', fail: ' + failed.length);
  if (failed.length) process.exit(1);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
