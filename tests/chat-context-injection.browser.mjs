/**
 * P0-02c 长期记忆 / 上下文深度 / 历史条数 —— 以真实请求体为准的浏览器回归。
 *
 * 不检查 localStorage 里“有没有设置”，而是抓 POST /chat/completions 的最终 messages：
 *   A 默认：角色记忆进入 system；
 *   B 记忆来源关闭（深度 sources 不含 memory）：system 不含记忆；
 *   C 深度 compact×1：记忆条数被压缩到上限；
 *   D memoryCount：更早的聊天历史不进入请求，最近历史保留；
 *   同时确认近期对话原文不会被重复拼进 system（只作为 role messages 出现一次）。
 *
 * mock 服务商，不使用真实密钥。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8',
  '.mjs': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8',
  '.json': 'application/json;charset=utf-8', '.svg': 'image/svg+xml'
};
const ACCOUNT = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const MOCK_BASE = 'https://mock-context.test/v1';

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

async function runScenario(browser, serverPort, opts) {
  const origin = `http://127.0.0.1:${serverPort}`;
  const requests = [];
  const pageErrors = [];
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });
  await ctx.route(MOCK_BASE + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
    let payload = {};
    try { payload = JSON.parse(req.postData() || '{}'); } catch (_) {}
    requests.push(payload);
    await route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: sse('收到，上下文测试回复 ' + opts.id)
    });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));

  const memories = Array.from({ length: opts.memoryCount || 0 }, (_, i) => ({
    content: `MEMCTX_${opts.id}_${String(i).padStart(2, '0')} 记忆条目${i}`,
    importance: i === 0 ? 5 : 1,
    status: 'confirmed',
    createdAt: 1700000000000 + i * 1000
  }));
  const history = Array.from({ length: opts.historyCount || 0 }, (_, i) => ({
    mid: `h_${opts.id}_${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    type: 'text',
    text: `OLDHIST_${opts.id}_${String(i).padStart(2, '0')}`,
    time: 1700000000000 + i * 1000
  }));

  await page.addInitScript((seed) => {
    const flag = '__ctx_seed_' + seed.id;
    if (localStorage.getItem(flag)) return;
    localStorage.setItem(flag, '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: seed.id, name: '上下文角色', persona: '你是上下文测试角色 CTXPERSONA_' + seed.id, createdAt: 1 }]));
    localStorage.setItem('api_profiles_v1', JSON.stringify([{
      id: 'pctx', name: 'ctx', provider: 'custom', baseUrl: 'https://mock-context.test/v1',
      apiKey: 'ctx-key', model: 'ctx-model', temperature: 0.7,
      ...(seed.apiMemoryCount ? { memoryCount: seed.apiMemoryCount } : {})
    }]));
    localStorage.setItem('api_active_profile', 'pctx');
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'ctx-key', baseUrl: 'https://mock-context.test/v1', model: 'ctx-model' }));
    localStorage.setItem('chat_memories_' + seed.id, JSON.stringify(seed.memories));
    localStorage.setItem('chat_history_' + seed.id, JSON.stringify(seed.history));
    if (seed.depth) localStorage.setItem('system-terminal-role-depth-preview', JSON.stringify(seed.depth));
  }, { id: opts.id, memories, history, depth: opts.depth, apiMemoryCount: opts.apiMemoryCount });

  await page.goto(`${origin}/chat/v21/r21.html?id=${opts.id}&type=role&name=CTX`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#messageInput', { timeout: 20000 });
  await page.waitForFunction(() => typeof window.sendMsg === 'function', null, { timeout: 15000 });
  await page.fill('#messageInput', '触发一次生成');
  await page.evaluate(() => {
    const input = document.querySelector('#messageInput');
    const form = input && input.closest('form');
    if (form && form.requestSubmit) form.requestSubmit();
  });

  await page.waitForFunction((id) => {
    const h = JSON.parse(localStorage.getItem('chat_history_' + id) || '[]');
    return h.some((m) => m.role === 'assistant');
  }, opts.id, { timeout: 25000 });
  await page.waitForTimeout(400);
  await ctx.close();
  return { payload: requests[requests.length - 1] || null, requestCount: requests.length, pageErrors };
}

function systemOf(payload) {
  const sys = (payload?.messages || []).find((m) => m.role === 'system');
  return String(sys && sys.content || '');
}
function conversationText(payload) {
  return (payload?.messages || []).filter((m) => m.role !== 'system').map((m) => String(m.content || '')).join('\n');
}
function countMarkers(text, id, kind) {
  const re = new RegExp(kind + '_' + id + '_\\d+', 'g');
  return (text.match(re) || []).length;
}

async function main() {
  const server = startServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = process.env.ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--no-sandbox', '--no-proxy-server']
  });
  const findings = [];
  const check = (name, ok, detail) => { findings.push({ name, ok: !!ok }); console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : '  << ' + detail)); };

  try {
    // A 默认：记忆注入。
    const a = await runScenario(browser, port, { id: 'mem_default', memoryCount: 4 });
    const sysA = systemOf(a.payload);
    check('A 默认请求包含长期记忆段', sysA.includes('[长期记忆]') && sysA.includes('MEMCTX_mem_default_'), '');
    check('A 人设进入 system', sysA.includes('CTXPERSONA_mem_default'), '');
    check('A 页面无错误', a.pageErrors.length === 0, JSON.stringify(a.pageErrors.slice(0, 2)));

    // B 关闭记忆来源。
    const b = await runScenario(browser, port, {
      id: 'mem_off', memoryCount: 4,
      depth: { version: 1, depth: 3, mode: 'balanced', sources: ['worldbook', 'protocol'] }
    });
    const sysB = systemOf(b.payload);
    check('B 关闭 memory 来源后不注入记忆', !sysB.includes('MEMCTX_mem_off_') && !sysB.includes('[长期记忆]'), '');

    // C 深度 compact×1：15 条记忆只保留 1 条（limit=depth*1）。
    const c = await runScenario(browser, port, {
      id: 'mem_deep', memoryCount: 15,
      depth: { version: 1, depth: 1, mode: 'compact', sources: ['memory', 'worldbook'] }
    });
    const sysC = systemOf(c.payload);
    check('C 深度 compact=1 时记忆条数压缩到 1', countMarkers(sysC, 'mem_deep', 'MEMCTX') === 1,
      'count=' + countMarkers(sysC, 'mem_deep', 'MEMCTX'));

    // D 历史条数 memoryCount=3：8 条旧历史中最早的不进入，最近的进入。
    const d = await runScenario(browser, port, { id: 'hist_limit', historyCount: 8, apiMemoryCount: 3 });
    const convD = conversationText(d.payload);
    check('D 较早历史被上下文深度截断', !convD.includes('OLDHIST_hist_limit_00') && !convD.includes('OLDHIST_hist_limit_01'), '');
    check('D 最近历史保留在请求中', convD.includes('OLDHIST_hist_limit_07'), '');

    // E 历史原文不重复进入 system（只在 role messages 出现）。
    const sysD = systemOf(d.payload);
    check('E 历史原文未被重复拼进 system', !sysD.includes('OLDHIST_hist_limit_07'), 'system 不应包含对话历史原文');
  } catch (e) {
    const shot = path.join(os.tmpdir(), 'p0-context-injection-failure.png');
    console.error('FATAL', e && e.message);
    console.error('screenshot(if page available):', shot);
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
