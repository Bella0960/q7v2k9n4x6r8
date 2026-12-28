/**
 * Core-trio lazy send-path browser regression (PR #666, review R7).
 *
 * Runs against the built dist/ (the lazy split only exists there):
 *   npm run build && node tests/chat-lazy-send-path.browser.mjs
 *
 * Scenarios: immediate send before idle (send gate loads the pipeline),
 * first directory navigation before idle (force-install, outer route
 * wrapper chain runs once), lazy script abort (explicit failure, retry
 * after unblock), and a hung lazy script (10s per-script timeout rejects
 * the gate explicitly; late arrival loads once, retry then succeeds).
 * Mock provider only; no real API key, no account data.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (!fs.existsSync(path.join(ROOT, 'pwa-release.json'))) {
  console.error('dist/ missing; run npm run build first');
  process.exit(2);
}
const release = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'pwa-release.json'), 'utf8')).release;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const COMP = new Set(['.html', '.js', '.css', '.json', '.svg']);
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const rel = url.pathname === '/' ? 'index.html'
      : decodeURIComponent(url.pathname).replace(/^\//, '');
    const fp = path.join(ROOT, rel);
    if (!fp.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
    const ext = path.extname(fp).toLowerCase();
    const requested = url.searchParams.get('mao_rev');
    if (requested && /\.(?:js|css)$/.test(ext) && requested !== release) {
      res.writeHead(409).end(); return;
    }
    const data = await readFile(fp);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=600'
    };
    if (requested === release) headers['X-Mao-Release'] = release;
    let body = data;
    if (COMP.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      body = zlib.gzipSync(data, { level: 6 });
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers); res.end(body);
  } catch { res.writeHead(404).end('nf'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const MOCK_BASE = 'https://mock-maomao.test/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function seedAndMock(context) {
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith(MOCK_BASE) ||
        url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue();
    }
    return route.abort();
  });
  await context.route(MOCK_BASE + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
    }
    const body = '模拟回复OK'.match(/[\s\S]{1,6}/g)
      .map((p) => 'data: ' + JSON.stringify(
        { choices: [{ delta: { content: p } }] }) + '\n\n')
      .join('') + 'data: [DONE]\n\n';
    return route.fulfill({ status: 200, headers: {
      'Access-Control-Allow-Origin': '*',
      'Content-Type': 'text/event-stream' }, body }).catch(() => {});
  });
  const now = Date.now();
  await context.addInitScript((seed) => {
    if (localStorage.getItem('__lazy_seeded')) return;
    localStorage.setItem('__lazy_seeded', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify(seed.roles));
    localStorage.setItem('phone_groups', JSON.stringify([seed.group]));
    localStorage.setItem('myProfile', JSON.stringify({ nickname: 'test' }));
    localStorage.setItem('api_profiles_v1', JSON.stringify([seed.profile]));
    localStorage.setItem('api_active_profile', seed.profile.id);
    localStorage.setItem('api_settings', JSON.stringify(seed.profile));
    localStorage.setItem('chat_history_A', JSON.stringify(seed.historyA));
  }, {
    roles: [{ id: 'A', name: '测试角色', persona: 'A persona', pinyin: 'ceshijuese', createdAt: 1 }],
    group: { id: 'g_lazy_group', name: '测试群', groupName: '测试群', type: 'group',
      members: [{ id: 'A', name: '测试角色', type: 'character' }], settings: {} },
    profile: { id: 'gp_lazy_1', name: '测试方案', provider: 'custom',
      baseUrl: MOCK_BASE, apiKey: 'dummy-lazy-key', model: 'mock-model' },
    historyA: [
      { mid: 'u_seed_1', role: 'user', from: 'me', type: 'text', text: '你好', time: now - 6000 },
      { mid: 'a_seed_1', role: 'assistant', type: 'text', text: '旧回复', turnId: 'turn_old', bubbleIndex: 0, bubbleCount: 1, time: now - 5000 }
    ]
  });
}

const browser = await chromium.launch();
const results = [];
const check = (name, ok, detail = '') => {
  results.push([name, !!ok]);
  console.log(ok ? 'PASS' : 'FAIL', name, detail);
};
async function openChat(context) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(origin + '/chat/v21/r21.html?chat=A&name=' +
    encodeURIComponent('测试角色') + '&type=role', { waitUntil: 'commit' });
  await page.waitForSelector('#p-chat.active #chatStream .msg', { timeout: 30000 });
  return { page, errors };
}
const send = (page, text) => page.evaluate(async (t) => {
  try { return await window.MaoV21Chat.sendText(t); }
  catch (e) { return { threw: String(e && e.message || e) }; }
}, text);

// 1) Immediate send right after entry (before idle): gate loads pipeline.
{
  const context = await browser.newContext(
    { viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await seedAndMock(context);
  const { page, errors } = await openChat(context);
  const before = await page.evaluate(() => ({
    phoneApi: !!window.PhoneAPI, service: !!window.MAOMAOChatService }));
  await send(page, '立即发送测试');
  await sleep(1500);
  const state = await page.evaluate(() => ({
    phoneApi: !!window.PhoneAPI, service: !!window.MAOMAOChatService,
    reply: document.querySelector('#chatStream')?.textContent?.includes('模拟回复OK') }));
  check('immediate send gate loads pipeline', state.phoneApi && state.service,
    JSON.stringify({ before, state }));
  check('immediate send gets mock reply', state.reply, JSON.stringify(state));
  check('no pageerrors (send)', errors.length === 0, errors.join(';'));
  await context.close();
}

// 2) First directory navigation before idle: force-install renders, and
// the p0 route wrapper side effect (syncProfileHeaders writing the
// moments profile name) runs exactly once for that navigation.
{
  const context = await browser.newContext(
    { viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await seedAndMock(context);
  const { page, errors } = await openChat(context);
  await page.evaluate(() => {
    window.__momentsNameWrites = 0;
    const name = document.querySelector('#p-moments .profile-head .name');
    if (name) {
      new MutationObserver((records) => {
        window.__momentsNameWrites += records.length;
      }).observe(name, { childList: true, characterData: true, subtree: true });
    }
  });
  await page.evaluate(() => window.go('moments', true));
  await sleep(800);
  const moments = await page.evaluate(() => ({
    active: document.querySelector('#p-moments')?.classList.contains('active'),
    nameWrites: window.__momentsNameWrites,
    syncDir: typeof window.__MAO_V21_SYNC_DIRECTORY__ }));
  check('first moments navigation renders directory', moments.active,
    JSON.stringify(moments));
  check('outer route wrapper runs once on first navigation',
    moments.nameWrites === 1, JSON.stringify(moments));
  await page.evaluate(() => window.go('contacts', true));
  await sleep(800);
  const contacts = await page.evaluate(() => ({
    active: document.querySelector('#p-contacts')?.classList.contains('active'),
    rows: document.querySelectorAll('#p-contacts [data-v21-contact]').length }));
  check('contacts navigation renders rows',
    contacts.active && contacts.rows >= 1, JSON.stringify(contacts));
  check('no pageerrors (directory)', errors.length === 0, errors.join(';'));
  await context.close();
}

// 3) Lazy load abort: explicit failure, no fake success; retry works.
{
  const context = await browser.newContext(
    { viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await seedAndMock(context);
  let blockLazy = true;
  await context.route('**/phone_api.js**', async (route) => {
    if (blockLazy) await route.abort();
    else await route.continue();
  });
  const { page } = await openChat(context);
  const first = await send(page, '失败路径测试');
  await sleep(1000);
  const mid = await page.evaluate(() => ({
    phoneApi: !!window.PhoneAPI,
    reply: document.querySelector('#chatStream')?.textContent?.includes('模拟回复OK'),
    failed: window.__maoSendPathFailed || [] }));
  blockLazy = false;
  await send(page, '重试测试');
  await sleep(1500);
  const end = await page.evaluate(() => ({
    phoneApi: !!window.PhoneAPI,
    reply: document.querySelector('#chatStream')?.textContent?.includes('模拟回复OK') }));
  check('lazy abort fails explicitly, no fake success',
    !mid.phoneApi && !mid.reply, JSON.stringify({ first, mid }));
  check('retry after unblock loads and replies',
    end.phoneApi && end.reply, JSON.stringify(end));
  await context.close();
}

// 4) Hung lazy script: gate rejects at the 10s timeout instead of
// staying busy forever; the late arrival executes once (single request)
// and the next send succeeds.
{
  const context = await browser.newContext(
    { viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await seedAndMock(context);
  let releaseHang;
  const hangGate = new Promise((r) => { releaseHang = r; });
  let phoneApiRequests = 0;
  await context.route('**/phone_api.js**', async (route) => {
    phoneApiRequests += 1;
    await hangGate;
    await route.continue().catch(() => {});
  });
  const { page, errors } = await openChat(context);
  const startedAt = Date.now();
  const first = await send(page, '挂起路径测试');
  const elapsed = Date.now() - startedAt;
  const mid = await page.evaluate(() => ({
    phoneApi: !!window.PhoneAPI,
    reply: document.querySelector('#chatStream')?.textContent?.includes('模拟回复OK'),
    failed: window.__maoSendPathFailed || [] }));
  check('hung lazy script settles explicitly within timeout bound',
    elapsed < 20000 && !mid.phoneApi && !mid.reply,
    JSON.stringify({ first, elapsed, mid }));
  check('timeout failure is registered',
    mid.failed.some((n) => n.endsWith('phone_api.js')),
    JSON.stringify(mid.failed));
  releaseHang();
  await page.waitForFunction(() => !!window.PhoneAPI, null, { timeout: 15000 });
  await send(page, '迟到后重试');
  await sleep(1500);
  const end = await page.evaluate(() => ({
    phoneApi: !!window.PhoneAPI,
    reply: document.querySelector('#chatStream')?.textContent?.includes('模拟回复OK'),
    failed: window.__maoSendPathFailed || [] }));
  check('late arrival loads once and retry replies',
    end.phoneApi && end.reply && phoneApiRequests === 1,
    JSON.stringify({ end, phoneApiRequests }));
  check('late load clears failure registration',
    !end.failed.some((n) => n.endsWith('phone_api.js')),
    JSON.stringify(end.failed));
  check('no pageerrors (hang)', errors.length === 0, errors.join(';'));
  await context.close();
}

await browser.close();
server.close();
const failed = results.filter((r) => !r[1]).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
