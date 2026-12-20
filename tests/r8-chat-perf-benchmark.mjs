import http from 'node:http';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

// 运行：node tests/r8-chat-perf-benchmark.mjs [distRoot] [label]
const distRoot = process.argv[2] || 'dist';
const label = process.argv[3] || 'current';
function startSlowMock(content, { delay = 12, size = 2 } = {}) {
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin || '*';
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const parts = String(content).match(new RegExp('[\\s\\S]{1,' + size + '}', 'g')) || [];
      let closed = false; res.on('close', () => { closed = true; });
      (async () => {
        for (const part of parts) {
          if (closed) return;
          res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: part } }] }) + '\n\n');
          await new Promise(r => setTimeout(r, delay));
        }
        if (!closed) res.end('data: [DONE]\n\n');
      })();
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise(r => server.close(r)) })));
}
const LONG = '雪落在窗沿上，屋里很安静。'.repeat(22);
const mock = await startSlowMock(LONG);
const history = [];
for (let i = 0; i < 320; i++) history.push({ mid: 'h' + i, role: i % 2 ? 'user' : 'assistant', type: 'text', text: i % 2 ? '第 ' + i + ' 条用户记录：今天也辛苦了。' : '第 ' + i + ' 条角色记录：窗外的灯还亮着。', time: Date.now() - (1000 - i) * 1000 });
history.push({ mid: 'h_last', role: 'assistant', type: 'text', text: '最后一条历史消息。', time: Date.now() });
try {
  await withChatExt({ distRoot, apiBaseUrl: mock.url, extraSeed: { chat_history_A: JSON.stringify(history) }, defaultTextSnow: false, timeout: 15000 }, async ({ page, send }) => {
    await page.locator('#chatStream .msg').first().waitFor();
    await page.evaluate(() => {
      window.__perf = { renderChat: 0, renderChatMs: 0, streamingUpdates: 0, longTasks: [] };
      const origRender = window.renderChat;
      window.renderChat = function () {
        const t = performance.now();
        const r = origRender.apply(this, arguments);
        window.__perf.renderChat++; window.__perf.renderChatMs += performance.now() - t;
        return r;
      };
      if (window.updateStreamingBubble) {
        const origUpdate = window.updateStreamingBubble;
        window.updateStreamingBubble = function () { window.__perf.streamingUpdates++; return origUpdate.apply(this, arguments); };
      }
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__perf.longTasks.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] }); } catch (_) {}
    });
    await send('讲一个很慢很慢的睡前故事');
    await page.waitForTimeout(750);
    const during = await page.evaluate(async () => {
      const t0 = performance.now();
      await new Promise(r => requestAnimationFrame(() => r()));
      const frameMs = performance.now() - t0;
      const input = document.getElementById('messageInput'); input.focus(); input.value = '草稿'; input.dispatchEvent(new Event('input', { bubbles: true }));
      return { renderChat: window.__perf.renderChat, renderChatMs: +window.__perf.renderChatMs.toFixed(1), streamingUpdates: window.__perf.streamingUpdates, nodes: document.querySelectorAll('#chatStream .msg').length, frameMs: +frameMs.toFixed(1), longTasks: window.__perf.longTasks.slice() };
    });
    await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && String(m.text || '').includes('雪落在窗沿上')), null, { timeout: 10000 });
    await page.waitForFunction(() => !window.MaoV21Chat.isBusy('A'), null, { timeout: 4000 });
    const total = await page.evaluate(() => ({ renderChat: window.__perf.renderChat, renderChatMs: +window.__perf.renderChatMs.toFixed(1), streamingUpdates: window.__perf.streamingUpdates, longTasks: window.__perf.longTasks.slice() }));
    console.log(JSON.stringify({ label, distRoot, during, total }));
  });
} finally { await mock.close(); }
