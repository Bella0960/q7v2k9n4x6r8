/**
 * P0 增量 10 任务 01：赴约（date）统一上下文协调的真实 Chromium 验证。
 *
 * 场景：date 页输入行动并发送 → requestReply → buildSavedSourceEnvelope →
 * PhoneAPI.complete（非流式）。拦截 /chat/completions 抓最终请求体。
 *   D1 正常赴约：恰好 1 次请求；请求体含角色人设、协议、世界书挂载内容。
 *   D2 协调模块缺失：context-assembler.js 加载失败 → 0 次请求 + 用户可见停止。
 *
 * 环境：node http 服务 repo 根目录（GROUP_REPO 可指向基线构建目录做等价对照）；
 * 注入 super_admin 合规账号 meta 与作用域。GROUP_DUMP 目录存在时导出请求体。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const repo = process.env.GROUP_REPO
  ? path.resolve(process.env.GROUP_REPO)
  : path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const PORT = Number(process.env.GROUP_PORT || 8936);
const BASE = `http://127.0.0.1:${PORT}`;
const DUMP_DIR = process.env.GROUP_DUMP || '';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

const ROLE = {
  id: 'role_x', name: '林晚', worldBookIds: ['wx'],
  persona: '林晚是一名自由插画师，住在老城区，主画水彩和分镜。',
  tone: '温柔但嘴硬'
};
const seedData = {
  ai_custom_characters: JSON.stringify([ROLE]),
  phone_worldbooks: JSON.stringify([
    { id: 'wx', title: 'X私设', scope: 'local', content: '林晚的私设：她的画具必须按颜色排列。' }
  ]),
  chat_worldbooks_role_x: JSON.stringify(['wx']),
  chat_history_role_x: JSON.stringify([]),
  chat_memories_role_x: JSON.stringify([]),
  chat_rp_protocol_: '你是{{char}}。世界书：{{worldbook}}',
  api_settings: JSON.stringify({ apiKey: 'sk-probe', baseUrl: 'https://probe.invalid/v1', model: 'probe-model' }),
  myProfile: JSON.stringify({ nickname: '阿毛' })
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  let filePath = path.join(repo, decodeURIComponent(url.pathname));
  if (!filePath.startsWith(repo)) { res.writeHead(403); res.end(); return; }
  if (filePath.endsWith('date.html')) {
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

async function runScenario(browser, name, { abortAssembler }) {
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
        body: JSON.stringify({ choices: [{ message: { content: '她放下画笔，抬头看了你一眼。' } }] })
      });
    }
    if (abortAssembler && /context-assembler\.js/.test(url)) return route.abort();
    return route.continue();
  });
  await page.addInitScript(`(() => {
    window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' };
    const d = ${JSON.stringify(seedData)};
    for (const [k,v] of Object.entries(d)) {
      if (k.indexOf('chat_history_') === 0 && localStorage.getItem(k) !== null) continue;
      localStorage.setItem(k,v);
    }
  })();`);
  await page.goto(`${BASE}/chat/date/date.html?id=role_x`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#dateInput', { timeout: 20000 });
  await page.waitForTimeout(900);

  await page.fill('#dateInput', '我们去看展览吧');
  await page.click('#dateSend');
  // The send handler builds context asynchronously. Capture the actual visible
  // error before the 2.4 s dismissal, then keep observing for late requests.
  if (abortAssembler) {
    await page.locator('#dateToast.show').waitFor({state: 'visible', timeout: 6000});
  }
  const toastText = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.toast, [class*="toast"], #dateToast'));
    return els.map(e => e.textContent.trim()).filter(Boolean);
  }).catch(() => []);
  await page.waitForTimeout(6000);
  await ctx.close();
  return { name, completions, toastText, errors };
}

async function main() {
  await new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    results.push(await runScenario(browser, 'D1-normal', {}));
    results.push(await runScenario(browser, 'D2-assembler-missing', { abortAssembler: true }));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }

  const findings = [];
  const check = (name, ok, detail) => {
    findings.push({ name, ok: !!ok, detail });
    console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  << ' + detail));
  };

  if (DUMP_DIR) {
    for (const r of results) {
      if (r.completions.length) {
        writeFileSync(path.join(DUMP_DIR, r.name + '.json'),
          JSON.stringify(r.completions), 'utf8');
        console.log('dumped', r.name);
      }
    }
  }

  const [d1, d2] = results;
  const body1 = JSON.stringify(d1.completions[0] || {});

  check('D1: 恰好 1 次模型请求', d1.completions.length === 1, 'count=' + d1.completions.length);
  check('D1: 角色人设进入请求', body1.includes('自由插画师'), '');
  check('D1: 世界书挂载内容进入请求', body1.includes('画具必须按颜色排列'), '');
  check('D1: 协议模板进入请求', body1.includes('你是林晚'), '');
  check('D1: 页面无未捕获异常', d1.errors.length === 0, JSON.stringify(d1.errors));

  check('D2: 协调模块缺失 → 0 次请求', d2.completions.length === 0, 'count=' + d2.completions.length);
  check('D2: 用户可见失败闭口 toast', d2.toastText.some(t => t.includes('上下文协调模块不可用') || t.includes('未完整加载')),
    JSON.stringify(d2.toastText));
  check('D2: 页面无未捕获异常', d2.errors.length === 0, JSON.stringify(d2.errors));

  const failed = findings.filter(f => !f.ok);
  console.log('---');
  console.log('total: ' + findings.length + ', pass: ' + (findings.length - failed.length) + ', fail: ' + failed.length);
  if (failed.length) process.exit(1);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });
