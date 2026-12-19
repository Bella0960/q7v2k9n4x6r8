// 第五轮性能对比基准：页面进入、聊天列表渲染、300 条历史渲染与长滚动、贴纸图片加载、R3 浮层连续开关与资源增长。
// 用法：node perf/r5-bench.mjs --root ../dist --out /tmp/r5-after.json
import fs from 'node:fs';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; };
const root = arg('--root', 'dist');
const out = arg('--out', '');
const MOCK = 'https://mock-maomao.test/v1';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function median(xs) { const a = xs.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; }
const server = await startPwaBuiltServer({ root });
let browser;
const result = { root, env: { chromium: process.env.CHROMIUM_PATH || 'bundled', viewport: '390x844', throttle: 'none', time: new Date().toISOString() } };
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await context.route('**/api/accounts/me', r => r.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  await context.route(MOCK + '/**', r => r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' }, body: 'data: [DONE]\n\n' }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 160)));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');

  const seedBase = async () => {
    await page.goto(server.origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.evaluate(({ png }) => {
      const roles = [];
      for (let i = 0; i < 40; i++) roles.push({ id: 'r' + i, name: '角色' + i, persona: 'p', createdAt: i + 1 });
      const hist = [];
      for (let i = 0; i < 300; i++) {
        if (i % 15 === 0) hist.push({ mid: 'm' + i, role: 'assistant', type: 'sticker', photo: png, text: '[表情]', time: Date.now() - (300 - i) * 1000 });
        else hist.push({ mid: 'm' + i, role: i % 2 ? 'assistant' : 'user', from: i % 2 ? undefined : 'me', type: 'text', text: '第 ' + i + ' 条历史消息', time: Date.now() - (300 - i) * 1000 });
      }
      localStorage.setItem('myProfile', JSON.stringify({ nickname: '性能测试', avatar: '' }));
      localStorage.setItem('ai_custom_characters', JSON.stringify(roles));
      localStorage.setItem('phone_current_contact', 'r0');
      localStorage.setItem('chat_history_r0', JSON.stringify(hist));
      localStorage.setItem('api_profiles_v1', JSON.stringify([
        { id: 'p1', name: '主方案', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'k1', model: 'm1', maxTokens: 1024 },
        { id: 'p2', name: '备用方案', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'k2', model: 'm2', maxTokens: 2048 }
      ]));
      localStorage.setItem('api_active_profile', 'p1');
      localStorage.setItem('api_settings', JSON.stringify({ id: 'p1', name: '主方案', baseUrl: 'https://mock-maomao.test/v1', apiKey: 'k1', model: 'm1' }));
    }, { png: PNG });
  };
  await seedBase();

  // 1. 页面进入时间 ×3 中位数
  async function measureEnter(url, ready) {
    const samples = [];
    for (let i = 0; i < 3; i++) {
      const t0 = Date.now();
      await page.goto(server.origin + url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(ready, null, { timeout: 15000 });
      samples.push(Date.now() - t0);
    }
    return { samplesMs: samples, medianMs: median(samples) };
  }
  result.enterHomeMs = await measureEnter('/chat/v21/home.html', () => !!document.querySelector('#p-home.active, #p-chat.active'));
  result.enterChatMs = await measureEnter('/chat/v21/r21.html?id=r0&type=role', () => {
    const pc = document.querySelector('#p-chat.active');
    return !!pc && document.querySelectorAll('#chatStream [data-archive-message]').length >= 100;
  });
  result.enterDateMs = await measureEnter('/chat/date/date.html?id=r0&from=chat', () => !!document.getElementById('dateForm'));

  // 2. 聊天列表渲染（40 个角色）
  await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!document.querySelector('#p-home.active, #p-chat.active'));
  const tList = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('#conversationList .conversation').length >= 30, null, { timeout: 10000 }).catch(() => {});
  result.chatListRenderMs = Date.now() - tList;
  result.chatListCount = await page.locator('#conversationList .conversation').count();

  // 3. 300 条历史：渲染节点数、贴纸图片加载、长列表滚动帧间隔
  await page.goto(server.origin + '/chat/v21/r21.html?id=r0&type=role', { waitUntil: 'domcontentloaded' });
  const tHist = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('#chatStream [data-archive-message]').length >= 100, null, { timeout: 15000 });
  result.longHistoryReadyMs = Date.now() - tHist;
  result.historyMsgCount = await page.locator('#chatStream [data-archive-message]').count();
  result.domNodesAfterChat = await page.evaluate(() => document.querySelectorAll('*').length);
  const tSticker = Date.now();
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('#chatStream img.sticker-image')];
    return imgs.length > 0 && imgs.every(img => img.complete && img.naturalWidth > 0);
  }, null, { timeout: 8000 }).catch(() => {});
  result.stickerLoadMs = Date.now() - tSticker;
  result.stickerCount = await page.locator('#chatStream img.sticker-image').count();
  result.longScroll = await page.evaluate(async () => {
    const scroller = document.getElementById('chatStream') || document.querySelector('.chat-scroll') || document.scrollingElement;
    const start = scroller.scrollTop; const deltas = []; let last = performance.now(); let steps = 0;
    for (let i = 0; i < 60; i++) {
      await new Promise(r => requestAnimationFrame(t => {
        const now = performance.now(); deltas.push(now - last); last = now;
        scroller.scrollTop = Math.max(0, start - i * 120); steps++;
        r();
      }));
    }
    const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    return { steps, avgFrameMs: Number(avg.toFixed(2)), maxFrameMs: Number(Math.max(...deltas).toFixed(2)), framesOver34ms: deltas.filter(x => x > 34).length };
  });

  // 4. R3 页面进入 + 浮层连续开关 20 次 + 资源增长
  await page.goto(server.origin + '/settings/settings.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  const tR3 = Date.now();
  await page.locator('.lp-item[data-idx="1"]').tap();
  await page.waitForSelector('[data-v9-page="02"]', { timeout: 8000 });
  await page.waitForTimeout(700);
  result.enterR3Ms = Date.now() - tR3;
  const host = page.locator('[data-v9-page="02"]');
  const snapMetric = async () => {
    const m = await cdp.send('Performance.getMetrics');
    const map = Object.fromEntries(m.metrics.map(x => [x.name, x.value]));
    return { jsHeapMB: +(map.JSHeapUsedSize / 1048576).toFixed(2), nodes: map.Nodes, documents: map.Documents, listeners: map.JSEventListeners };
  };
  await page.waitForTimeout(300);
  const before = await snapMetric();
  const tCycles = Date.now();
  for (let i = 0; i < 20; i++) {
    await host.evaluate(el => el.shadowRoot.getElementById('providerTrigger').click());
    await page.waitForTimeout(18);
    await host.evaluate(el => el.shadowRoot.getElementById('holoClose').click());
    await page.waitForTimeout(18);
  }
  result.holo20CyclesMs = Date.now() - tCycles;
  await page.waitForTimeout(700);
  const after = await snapMetric();
  result.resourceGrowth = {
    before, after,
    deltaHeapMB: +(after.jsHeapMB - before.jsHeapMB).toFixed(2),
    deltaNodes: after.nodes - before.nodes,
    deltaDocuments: after.documents - before.documents,
    deltaListeners: after.listeners - before.listeners
  };
  result.holoFinalState = await host.evaluate(el => {
    const r = el.shadowRoot; const h = r.getElementById('holo'); const t = r.getElementById('providerTrigger').getBoundingClientRect(); const hb = h.getBoundingClientRect();
    const phone = document.getElementById('phone');
    return { className: h.className, inlineStyle: h.getAttribute('style'), trigger: [t.x, t.y, t.width, t.height], holo: [hb.x, hb.y, hb.width, hb.height], phoneScroll: [phone.scrollTop, phone.scrollLeft] };
  });
  result.pageErrors = errors;
  console.log(JSON.stringify(result, null, 2));
  if (out) fs.writeFileSync(out, JSON.stringify(result, null, 2));
} finally {
  await browser?.close();
  await server.close();
}
