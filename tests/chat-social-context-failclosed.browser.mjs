/**
 * P0 增量 6：主角色社会上下文委托失败闭口的真实 Chromium 验证。
 *
 * 三场景（真实页面真实发送链路，拦截 /chat/completions 计数）：
 *   A 正向：域模块正常 → 恰好 1 次模型请求，最终请求体含人物关系网络段。
 *   B 模块缺失：chat-role-context.js 加载失败 → 0 次请求 + 用户可见失败闭口
 *     （「角色生活资料读取失败，本轮已停止」），禁止页面内回退自建算法。
 *   C 模块异常：buildCharacterSocialPrompt 运行时抛错 → 0 次请求 + 同样失败闭口。
 *
 * 现行入口为 R21（chat/v21/r21.html）：runtime buildSystemPrompt 委托
 * buildCharacterSocialPrompt 构建社会上下文，模块缺失/抛错失败闭口
 * （ROLE_CONTEXT_UNAVAILABLE → 可见错误浮层 + 本轮停止）；B2 中止
 * phone_context.js（现行上下文/请求校验模块）同样失败闭口。A 需要完整
 * 发送链路，由服务端注入 mao-account-id meta + __MAO_ACCOUNT_SCOPE__ 打通。
 *
 * 服务：node http 静态服务 repo 根目录（与 chat-atomic-multipage.browser.mjs
 * 同一模式，CI 在 build 前即可运行），服务 r21.html 时注入账号 meta。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const repo = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const PORT = Number(process.env.SOCIAL_PORT || 8932);
const BASE = `http://127.0.0.1:${PORT}`;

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

const ROLE = {
  id: 'role_x', name: '林晚',
  persona: '林晚是一名自由插画师，住在老城区。她喜欢水彩和分镜，性格安静但熟了之后话很多。她讨厌别人碰她的画具。',
  tone: '温柔但嘴硬，句尾爱拖「嘛」',
  npcCharacters: [{
    name: '陈屿', relation: '表哥', category: 'family', awareness: 'known',
    profession: '船舶维修师', personality: '憨厚', background: '在南方工作，一年回来两次',
    relationNotes: '每年回家带一箱芒果', connections: '认识猫咖老板', speechStyle: '大嗓门',
    currentStatus: '在修一艘旧船'
  }],
  lifeLine: '本月在准备市图书馆的插画投稿，截稿日 12 月 28 日；周末固定去旧书店帮忙整理书架。',
  lifeEvents: [
    { title: '投稿截稿', date: '2026-12-28', status: 'planned', people: '编辑苏姐', detail: '需要补三张内页。', createdAt: 5 },
    { title: '搬家', date: '2026-11-20', status: 'done', people: '陈屿', detail: '', createdAt: 2 }
  ],
  worldBookIds: []
};

const seedData = {
  ai_custom_characters: JSON.stringify([ROLE]),
  chat_history_role_x: JSON.stringify([]),
  chat_memories_role_x: JSON.stringify([]),
  api_settings: JSON.stringify({ apiKey: 'sk-probe-test', baseUrl: 'https://probe.invalid/v1', model: 'probe-model' }),
  myProfile: JSON.stringify({ nickname: '阿毛', about: '普通用户' })
};

const INIT_SCOPE = `(() => {
  window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' };
  const d = ${JSON.stringify(seedData)};
  for (const [k,v] of Object.entries(d)) localStorage.setItem(k,v);
})();`;

async function runScenario(browser, name, { abortModule, abortAssembler, corruptModule }) {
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
        body: JSON.stringify({ choices: [{ message: { content: '（验证回复）知道啦。' } }] })
      });
    }
    if (abortModule && /chat-role-context\.js/.test(url)) return route.abort();
    if (abortAssembler && /phone_context\.js/.test(url)) return route.abort();
    return route.continue();
  });

  await page.addInitScript(INIT_SCOPE);
  await page.goto(`${BASE}/chat/v21/r21.html?id=role_x&type=role`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#messageInput', { timeout: 20000 });
  await page.waitForTimeout(800);

  if (corruptModule) {
    // MAOMAOChatRoleContext 是 Object.freeze 的：属性级 monkey-patch 会静默失效。
    // 用整体对象替换模拟「模块函数运行时异常」，并验证替换确实生效。
    const applied = await page.evaluate(() => {
      if (!window.MAOMAOChatRoleContext) return false;
      window.MAOMAOChatRoleContext = {
        ...window.MAOMAOChatRoleContext,
        buildCharacterSocialPrompt: () => { throw new Error('probe-injected-module-throw'); }
      };
      try {
        window.MAOMAOChatRoleContext.buildCharacterSocialPrompt({ tone: 'x' });
        return false;
      } catch (error) {
        return String(error && error.message) === 'probe-injected-module-throw';
      }
    });
    if (!applied) throw new Error('module corrupt injection did not take effect');
  }

  await page.fill('#messageInput', '今天画了什么呀？');
  await page.press('#messageInput', 'Enter');

  // 等待发送链路到达委托点并稳定（成功出请求或失败闭口出 toast）。
  await page.waitForTimeout(6000);

  const toastText = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.toast, [class*="toast"], #overlay'));
    return els.map(e => e.textContent.trim()).filter(Boolean);
  });

  const moduleState = await page.evaluate(() => ({
    hasModule: !!window.MAOMAOChatRoleContext,
    hasSocialFn: !!(window.MAOMAOChatRoleContext &&
      typeof window.MAOMAOChatRoleContext.buildCharacterSocialPrompt === 'function'),
    hasAssembler: !!(window.PhoneContext &&
      typeof window.PhoneContext.buildPhoneRoleContext === 'function')
  }));

  await ctx.close();
  return { name, completions, toastText, moduleState, errors };
}

async function main() {
  await new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    results.push(await runScenario(browser, 'A-normal', {}));
    results.push(await runScenario(browser, 'B-module-missing', { abortModule: true }));
    results.push(await runScenario(browser, 'B2-assembler-missing', { abortAssembler: true }));
    results.push(await runScenario(browser, 'C-module-throw', { corruptModule: true }));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }

  const findings = [];
  const check = (name, ok, detail) => {
    findings.push({ name, ok: !!ok, detail });
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  << ' + detail));
  };

  const [a, b, b2, c] = results;

  check('A: 模块正常加载', a.moduleState.hasModule && a.moduleState.hasSocialFn, JSON.stringify(a.moduleState));
  check('A: 恰好 1 次模型请求', a.completions.length === 1, 'count=' + a.completions.length);
  check('A: 最终请求体含人物关系网络', (JSON.stringify(a.completions) || '').includes('【主角色的人物关系网络】'),
    'sections=' + (a.completions[0] ? Object.keys(a.completions[0]).join(',') : 'none'));
  check('A: 最终请求体含生活线与生活事件', (JSON.stringify(a.completions) || '').includes('【主角色近期生活事件】') &&
    (JSON.stringify(a.completions) || '').includes('【主角色生活状态与长期安排】'), '');
  check('A: 页面无未捕获异常', a.errors.length === 0, JSON.stringify(a.errors));

  check('B: 模块确实未加载', !b.moduleState.hasModule, JSON.stringify(b.moduleState));
  check('B: 0 次模型请求（失败闭口，不发送）', b.completions.length === 0, 'count=' + b.completions.length);
  // 失败闭口族 toast：聊天域模块缺失/异常时，协调层 roleState/relationships
  // 段谁先捕获取决于段序（roleState 在前），但都必须用户可见并停止本轮。
  const failClosedToastSeen = list => list.some(t =>
    t.includes('角色状态读取失败') || t.includes('角色生活资料读取失败') || t.includes('上下文协调'));
  check('B: 用户可见失败闭口 toast', failClosedToastSeen(b.toastText), JSON.stringify(b.toastText));
  check('B: 页面无未捕获异常（异常被调用处消化）', b.errors.length === 0, JSON.stringify(b.errors));

  check('C: 模块在位且函数仍为函数', c.moduleState.hasModule && c.moduleState.hasSocialFn, JSON.stringify(c.moduleState));
  check('C: 0 次模型请求（模块异常即停）', c.completions.length === 0, 'count=' + c.completions.length);
  check('C: 用户可见失败闭口 toast', failClosedToastSeen(c.toastText), JSON.stringify(c.toastText));
  check('C: 页面无未捕获异常', c.errors.length === 0, JSON.stringify(c.errors));

  check('B2: 协调模块确实未加载', !b2.moduleState.hasAssembler, JSON.stringify(b2.moduleState));
  check('B2: 0 次模型请求（协调缺失即停）', b2.completions.length === 0, 'count=' + b2.completions.length);
  check('B2: 用户可见失败闭口 toast', b2.toastText.some(t =>
    t.includes('上下文协调模块不可用') || t.includes('聊天请求校验模块未加载')),
    JSON.stringify(b2.toastText));
  check('B2: 页面无未捕获异常', b2.errors.length === 0, JSON.stringify(b2.errors));

  const failed = findings.filter(f => !f.ok);
  console.log('---');
  console.log('total: ' + findings.length + ', pass: ' + (findings.length - failed.length) + ', fail: ' + failed.length);
  if (failed.length) process.exit(1);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
