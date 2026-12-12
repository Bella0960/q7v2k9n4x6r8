import assert from 'node:assert/strict';
/**
 * V19 5000 条历史 · 窗口化 A/B 对照
 *
 * 同一份构建、同一台机器、同一浏览器、同一数据集、同一操作脚本，只切换
 * chat-detail.html 的 `?vl` 参数：
 *   full   → vl=0 强制全量挂载（改造前行为）
 *   window → 默认窗口化（当前行为）
 *
 * 测量：首次检测到消息行、挂载 DOM、全量重渲染、输入处理 p50/p95、滚动帧 p95、
 *       >50ms 长任务、长任务总时长、JS 堆占用。
 *
 * 运行： THROTTLE=4 node perf/v19-5000-window.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 5180);
const THROTTLE = Number(process.env.THROTTLE || 4);
const N = Number(process.env.N || 5000);
const ROLE_ID = 'perf-v19';
const OUT = path.join(__dirname, 'v19-5000-window.json');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

// Same synthetic account fixture as the chat browser regression. It exists
// only in this loopback server, including the session verification response.
const account = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/api/social/e2ee/conversations') {
    const matches = req.headers['x-mao-account-context'] === account.id;
    res.writeHead(matches ? 200 : 403, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: matches, ownerAccountId: account.id, conversations: [] }));
  }
  if (p === '/api/accounts/me') {
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, account }));
  }
  if (p === '/delayed.gif') {
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' });
    return setTimeout(() => res.end(Buffer.from(TINY_IMG.split(',')[1], 'base64')), 350);
  }
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  if (p.endsWith('.html')) {
    const tags = `<meta name="mao-account-id" content="${account.id}"><meta name="mao-account-role" content="${account.role}">` +
      '<script src="/shared/js/mao-account-scope.js"></script>';
    return res.end(fs.readFileSync(file, 'utf8').replace(/<head[^>]*>/i, head => head + tags));
  }
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${PORT}`;

const SHORT = [
  '今天风特别大，走在路上头发全乱了。你那边天气还好吗？',
  '嗯，那家店我上次路过还在装修，没想到已经开了。',
  '哈哈你这也太逗了，我差点把水喷出来。',
  '那就这么定了，我提前提醒你，免得你又忘。'
];
const LONG = '其实我刚才想了很久，觉得有些话还是说清楚比较好。虽然说出来可能有点尴尬，但一直憋在心里反而更难受。你不用急着回答，我也没有逼你的意思，只是想让你知道我是怎么想的。窗外的光一点点暗下去，杯子里的水凉了，我还在犹豫要不要把最后那句话说完。';

function makeText(i) {
  if (i % 15 === 4) return LONG;
  return SHORT[i % SHORT.length];
}

const TINY_IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=';

function makeHistory(n) {
  const arr = [];
  const t0 = Date.now() - n * 60000;
  for (let i = 0; i < n; i++) {
    const base = { mid: 'v19-mid-' + i, time: t0 + i * 60000 };
    if (i % 50 === 7) {
      arr.push({ ...base, role: i % 2 ? 'assistant' : 'user', type: 'image', img: TINY_IMG, desc: '路上拍的' });
    } else if (i % 50 === 21) {
      arr.push({ ...base, role: i % 2 ? 'assistant' : 'user', type: 'voice', text: '语音转写：我先到楼下了，你慢慢来。', duration: 6 });
    } else {
      arr.push({ ...base, role: i % 2 ? 'assistant' : 'user', text: makeText(i) });
    }
  }
  return arr;
}

const history = makeHistory(N);
assert.ok(N >= 2508, 'History must include the search and image fixtures');
const target = 2504;
history[2507].img = BASE + '/delayed.gif';
history[target].text = 'V19定位样本 ' + LONG;
const report = { generatedAt: new Date().toISOString(), throttle: THROTTLE, viewport: '390x844', messages: N, runs: {} };

const browser = await chromium.launch();
report.chromium = browser.version();
for (const mode of ['full', 'window']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(({ roleId, hist }) => {
    if (localStorage.getItem('chat_history_' + roleId)) return;
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: roleId, name: '性能对照', persona: '用于 V19 5000 条历史性能对照的合成角色。', avatar: '' }
    ]));
    localStorage.setItem('phone_current_contact', roleId);
    localStorage.setItem('chat_history_' + roleId, JSON.stringify(hist));
    localStorage.setItem('myProfile', JSON.stringify({ name: '我', avatar: '', bio: '合成资料' }));
    localStorage.setItem('phone_data_v2', JSON.stringify({}));
    // 记录首次出现消息行的时刻，用于「首次检测到消息行」对比
    window.__firstRowAt = 0;
    window.__lt = [];
    try {
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) window.__lt.push(e.duration);
      }).observe({ type: 'longtask', buffered: true });
    } catch (e) { window.__lt = null; }
    const iv = setInterval(() => {
      const el = document.getElementById('chat-messages');
      if (el && el.querySelector('.msg-row')) {
        window.__firstRowAt = performance.now();
        clearInterval(iv);
      }
    }, 8);
  }, { roleId: ROLE_ID, hist: history });

  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
  page.on('requestfailed', r => errors.push(r.url()));
  const client = await ctx.newCDPSession(page);
  if (THROTTLE > 1) await client.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

  const url = `${BASE}/chat/chat/chat-detail.html?id=${ROLE_ID}` + (mode === 'full' ? '&vl=0' : '');
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const el = document.getElementById('chat-messages');
    return el && el.querySelector('.msg-row');
  }, null, { timeout: 180000 });
  const navToRowsMs = Date.now() - t0;
  await page.waitForSelector('#sumDismiss', { timeout: 10000 });
  const dismissSummary = async () => {
    const later = page.locator('#sumDismiss');
    if (await later.isVisible()) await later.click();
  };
  await dismissSummary();

  const visible = async idx => page.waitForFunction(i => {
    const row = document.querySelector('.msg-row[data-idx="' + i + '"]');
    const box = document.querySelector('#chat-messages').getBoundingClientRect();
    const r = row?.getBoundingClientRect();
    return r && r.bottom > box.top && r.top < box.bottom;
  }, idx, { timeout: 30000 });
  // Browser layout can keep moving while images acquire intrinsic size.
  // Record the initial visible message separately from explicit tail navigation.
  const firstVisible = await page.evaluate(() => {
    const list = document.querySelector('#chat-messages');
    const box = list.getBoundingClientRect();
    // Binary search avoids forcing layout of every content-visibility row.
    const rows = list.querySelectorAll('.msg-row');
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid].getBoundingClientRect().bottom <= box.top) lo = mid + 1;
      else hi = mid;
    }
    const row = rows[lo];
    return row && row.getBoundingClientRect().top < box.bottom ? Number(row.dataset.idx) : null;
  });
  assert.notEqual(firstVisible, null);
  await visible(N - 1);
  const initialTailVisible = await page.evaluate(() => {
    const el = document.querySelector('#chat-messages');
    return el.scrollHeight - el.scrollTop - el.clientHeight < 2;
  });
  assert.ok(initialTailVisible, mode + ': initial viewport must reach the latest message');
  const metrics = await page.evaluate(async () => {
    const el = document.getElementById('chat-messages');
    const out = { firstRowAt: Math.round(window.__firstRowAt) };
    out.msgRows = el.querySelectorAll('.msg-row').length;
    out.domNodes = el.getElementsByTagName('*').length;
    // Diagnostic only. Window spacers include estimated heights.
    out.modeSpecificScrollHeight = Math.round(el.scrollHeight);

    // 全量重渲染耗时（AI 回复结束后的真实开销）
    const rt = [];
    for (let i = 0; i < 3; i++) {
      const s = performance.now();
      window.renderAllMessages();
      rt.push(performance.now() - s);
    }
    rt.sort((a, b) => a - b);
    out.renderMs = +rt[1].toFixed(1);

    // 输入处理耗时（派发 input 事件 → 处理函数返回）
    const input = document.getElementById('chat-input');
    const samples = [];
    if (input) {
      for (let i = 0; i < 30; i++) {
        const s = performance.now();
        input.value = '性能对照输入 ' + i;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        samples.push(performance.now() - s);
      }
    }
    samples.sort((a, b) => a - b);
    const pick = q => samples.length ? +samples[Math.min(samples.length - 1, Math.floor(samples.length * q))].toFixed(2) : null;
    out.inputP50 = pick(0.5);
    out.inputP95 = pick(0.95);

    // 滚动帧时间：等高步进滚动，采集 rAF 间隔
    const frames = [];
    let last = performance.now();
    const max = el.scrollHeight - el.clientHeight;
    const step = Math.max(40, Math.round(max / 60));
    for (let pos = 0; pos <= max; pos += step) {
      el.scrollTop = pos;
      await new Promise(r => requestAnimationFrame(() => { const now = performance.now(); frames.push(now - last); last = now; r(); }));
    }
    frames.sort((a, b) => a - b);
    const q = (arr, p) => arr.length ? +arr[Math.min(arr.length - 1, Math.floor(arr.length * p))].toFixed(2) : null;
    out.scrollP50 = q(frames, 0.5);
    out.scrollP95 = q(frames, 0.95);
    out.scrollJanky = frames.filter(f => f > 33.4).length;
    out.scrollFrames = frames.length;
    out.mountedAfterScroll = el.querySelectorAll('.msg-row').length;

    // 长任务（>50ms 主线程阻塞，来自 buffered longtask observer）
    const lt = window.__lt;
    out.longTaskMeasured = Array.isArray(lt);
    out.longTasks = Array.isArray(lt) ? lt.length : null;
    out.longTaskMs = Array.isArray(lt) ? Math.round(lt.reduce((s, d) => s + d, 0)) : null;

    if (performance.memory) out.heapMB = +(performance.memory.usedJSHeapSize / 1048576).toFixed(1);
    out.historyLength = JSON.parse(localStorage.getItem('chat_history_' + 'perf-v19') || '[]').length;
    return out;
  });

  metrics.initialTailVisible = initialTailVisible;
  metrics.firstVisibleIndex = firstVisible;
  assert.equal(metrics.historyLength, N);
  assert.ok(metrics.firstRowAt > 0);
  assert.ok(mode === 'window' ? metrics.msgRows < N : metrics.msgRows === N);
  const list = page.locator('#chat-messages');
  await list.evaluate(el => el.scrollTo(0, 0));
  await visible(0);
  // Exercise the application's normal multi-frame tail correction.
  await page.evaluate(() => window.scrollToBottom(true));
  await visible(N - 1);
  metrics.topAndBottomVerified = true;
  if (mode === 'window') {
    // Keep the synthetic 60-jump stress test separate from a wheel gesture.
    await dismissSummary();
    const bounds = await list.boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    const start = await list.evaluate(el => el.scrollTop);
    await page.evaluate(() => {
      window.gestureFrames = [];
      let last = performance.now();
      requestAnimationFrame(function sample(now) {
        window.gestureFrames.push(now - last);
        last = now;
        if (window.gestureFrames.length < 60) requestAnimationFrame(sample);
      });
    });
    for (let step = 0; step < 20; step++) await page.mouse.wheel(0, -86);
    await page.waitForFunction(() => window.gestureFrames.length === 60);
    const frames = await page.evaluate(() => window.gestureFrames.slice(1).sort((a,b) => a-b));
    metrics.wheelP95 = +frames[Math.floor(frames.length * .95)].toFixed(1);
    metrics.wheelTravel = start - await list.evaluate(el => el.scrollTop);
    assert.ok(metrics.wheelTravel > 0);

    await page.goto(BASE + '/chat/chat/chat-search.html?roleId=' + ROLE_ID);
    await page.fill('#searchInput', 'V19定位样本');
    await page.click('.sr-card[data-idx="' + target + '"]');
    await page.waitForURL(/chat-detail[.]html/);
    await visible(target);
    const row = page.locator('.msg-row[data-idx="' + target + '"]');
    assert.match(await row.innerText(), /V19定位样本/);
    metrics.searchHit = target;
    const image = page.locator('.msg-row[data-idx="2507"] img.msg-media-img');
    await image.first().waitFor({ state: 'attached' });
    await image.first().evaluate(img => img.decode());
    assert.ok(await image.first().evaluate(img => img.naturalWidth > 0));
    metrics.delayedImageDecoded = true;
    await page.waitForTimeout(600);
    await dismissSummary();
    const anchor = await row.boundingBox();
    metrics.resize = [];
    for (const width of [375, 430, 1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(500);
      await visible(target);
      const rect = await row.boundingBox();
      const img = await image.first().boundingBox();
      assert.ok(Math.abs(rect.y - anchor.y) < 5, JSON.stringify({ width, anchor, rect }));
      assert.ok(rect.height > 0 && img.height > 0);
      metrics.resize.push({ width, top: rect.y, longHeight: rect.height, imageHeight: img.height });
    }
    // Send through the real composer; only the synthetic provider is local.
    await page.evaluate(() => localStorage.setItem('api_settings', JSON.stringify({
      apiKey: 'fixture', baseUrl: 'https://fixture.invalid/v1', model: 'test-model'
    })));
    await page.route('https://fixture.invalid/**', route => route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: '定位后回复测试。' } }] }) + '\n\ndata: [DONE]\n\n'
    }));
    await page.fill('#chat-input', '定位后发送测试');
    const sendStart = Date.now();
    await page.locator('.send-icon-btn').click();
    await page.getByText('定位后发送测试', { exact: true }).first().waitFor();
    metrics.sendToVisibleMs = Date.now() - sendStart;
    await page.waitForFunction(() => {
      const saved = JSON.parse(localStorage.getItem('chat_history_perf-v19'));
      return saved.some(m => m.text === '定位后回复测试。');
    });
    const integrity = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('chat_history_perf-v19'));
      return { original: saved.filter((m, i) => m.mid === 'v19-mid-' + i).length,
        sent: saved.filter(m => m.text === '定位后发送测试').length };
    });
    assert.deepEqual(integrity, { original: N, sent: 1 });
    await page.locator('.chat-header a[href="chat.html"]').click();
    await page.waitForURL(/\/chat[.]html/);
    await page.waitForSelector('.archive-v19-rootnav');
    metrics.sendAndReturnVerified = true;
  }
  assert.deepEqual(errors, []);
  report.runs[mode] = { navToRowsMs, ...metrics };
  await ctx.close();
}

await browser.close();
server.close();

const full = report.runs.full, win = report.runs.window;
report.delta = {
  domNodesReduced: full.domNodes ? +(100 - (win.domNodes / full.domNodes) * 100).toFixed(1) : null,
  navToRowsReductionPct: full.navToRowsMs && win.navToRowsMs ? +(100 - (win.navToRowsMs / full.navToRowsMs) * 100).toFixed(1) : null,
  renderFaster: full.renderMs && win.renderMs ? +(100 - (win.renderMs / full.renderMs) * 100).toFixed(1) : null
};
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
