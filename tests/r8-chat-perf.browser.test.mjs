import assert from 'node:assert/strict';
import http from 'node:http';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

// 长历史 + 真实分片流式：验证轻量流式渲染、状态提示与输入恢复，以及流式不闪现动作 JSON/心声。
function startSlowMock(queue, { delay = 12, size = 2 } = {}) {
  const hits = [];
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Expose-Headers': '*'
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', async () => {
      let body = {}; try { body = JSON.parse(raw || '{}'); } catch (_) {}
      const hit = { url: req.url, model: body.model, stream: body.stream };
      hits.push(hit);
      const requestAt = performance.now();
      const content = String(queue.shift() ?? '收到。');
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const parts = content.match(new RegExp('[\\s\\S]{1,' + size + '}', 'g')) || [];
      let closed = false;
      res.on('close', () => { closed = true; });
      for (const part of parts) {
        if (closed) return;
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: part } }] }) + '\n\n');
        await new Promise(r => setTimeout(r, delay));
      }
      if (!closed) {
        res.end('data: [DONE]\n\n');
        hit.mockStreamMs = Math.round(performance.now() - requestAt);
      }
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    resolve({ url: `http://127.0.0.1:${port}/v1`, hits, close: () => new Promise(r => server.close(r)) });
  }));
}

const LONG = '雪落在窗沿上，屋里很安静。'.repeat(22); // 264 字，约 1.6 秒真实分片流
const MIXED = '送你一朵白花。\n```json\n{"type":"gift","text":"白花"}\n```';
const mock = await startSlowMock([LONG, MIXED], { delay: 12, size: 2 });
const history = [];
for (let i = 0; i < 320; i++) {
  history.push({ mid: 'h' + i, role: i % 2 ? 'user' : 'assistant', type: 'text', text: i % 2 ? '第 ' + i + ' 条用户记录：今天也辛苦了。' : '第 ' + i + ' 条角色记录：窗外的灯还亮着。', time: Date.now() - (1000 - i) * 1000 });
}
history.push({ mid: 'h_last', role: 'assistant', type: 'text', text: '最后一条历史消息。', time: Date.now() });
try {
  await withChatExt({
    apiBaseUrl: mock.url,
    distRoot: process.env.DIST || 'dist',
    extraSeed: { chat_history_A: JSON.stringify(history) },
    defaultTextSnow: false,
    timeout: 12000
  }, async ({ page, send }) => {
    await page.locator('#chatStream .msg').first().waitFor();
    await page.waitForFunction(() => window.chatLoadedRange?.()?.list.length === 321 && window.chatLoadedRange().start === 293);
    assert.equal(await page.locator('#chatStream .msg').count(), 28, 'entry renders only the newest 28 of 321 retained messages');
    assert.deepEqual(await page.locator('#chatStream .msg').evaluateAll(nodes => nodes.map(node => Number(node.dataset.archiveMessage))), Array.from({length:28}, (_, i) => i + 293));
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.chat_history_A).map(m => m.mid)), history.map(m => m.mid), 'pagination must preserve every canonical message');
    await page.evaluate(() => {
      window.__perf = { renderChat: 0, renderChatMs: 0, appendRenders: 0, olderRenders: 0, fullRenders: 0, streamingUpdates: 0, longTasks: [], maxFrameMs: 0 };
      const stream = document.getElementById('chatStream');
      window.__oldNodes = [...stream.querySelectorAll('.msg')];
      window.__sendTiming = { clickedAt: 0, userBubbleAt: 0 };
      document.querySelector('#p-chat .composer button.send').addEventListener('click', () => {
        window.__sendTiming.clickedAt = performance.now();
      }, {capture: true, once: true});
      const firstBubble = new MutationObserver(() => {
        if ([...stream.querySelectorAll('.msg.me')].some(node => node.textContent.includes('讲一个很慢很慢的睡前故事'))) {
          window.__sendTiming.userBubbleAt = performance.now();
          firstBubble.disconnect();
        }
      });
      firstBubble.observe(stream, {childList: true});
      const origRender = window.renderChat;
      window.renderChat = function () {
        const t = performance.now();
        const r = origRender.apply(this, arguments);
        window.__perf.renderChat++;
        window.__perf[arguments[0]?.older === true ? 'olderRenders' : Number.isInteger(arguments[0]?.from) ? 'appendRenders' : 'fullRenders']++;
        window.__perf.renderChatMs += performance.now() - t;
        return r;
      };
      const origUpdate = window.updateStreamingBubble;
      window.updateStreamingBubble = function () {
        const t = performance.now();
        window.__perf.streamingUpdates++;
        try { return origUpdate.apply(this, arguments); }
        finally { window.__perf.localUpdateMs = (window.__perf.localUpdateMs || 0) + performance.now() - t; }
      };
      try {
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) window.__perf.longTasks.push(Math.round(e.duration));
        }).observe({ entryTypes: ['longtask'] });
      } catch (_) {}
      let last = performance.now();
      window.__perf.raf = true;
      (function tick(now) {
        if (!window.__perf.raf) return;
        window.__perf.maxFrameMs = Math.max(window.__perf.maxFrameMs, now - last);
        last = now;
        requestAnimationFrame(tick);
      })(performance.now());
    });
    const baseNodes = await page.locator('#chatStream .msg').count();
    await send('讲一个很慢很慢的睡前故事');
    await page.waitForFunction(() => window.__perf.streamingUpdates >= 2, null, { timeout: 6000 });
    // 流式期间不应重建已加载的 28 条历史；输入框可正常输入草稿且不丢
    const during = await page.evaluate(async () => {
      const renderBefore = window.__perf.renderChat;
      const t0 = performance.now();
      await new Promise(r => requestAnimationFrame(() => r()));
      const frame = performance.now() - t0;
      const input = document.getElementById('messageInput');
      input.focus();
      input.value = '正在输入的新草稿';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return { renderBefore, frame };
    });
    await page.waitForTimeout(250);
    const stillStreaming = await page.evaluate(() => ({ render: window.__perf.renderChat, updates: window.__perf.streamingUpdates, nodes: document.querySelectorAll('#chatStream .msg').length }));
    assert.ok(await page.evaluate(() => { const nodes = document.querySelectorAll('#chatStream .msg'); return window.__oldNodes.every(node => node.isConnected && [...nodes].find(current => current.dataset.archiveMessage === node.dataset.archiveMessage) === node); }),
      'sending or streaming must not replace older bubbles');
    assert.equal(stillStreaming.render, during.renderBefore, '流式期间不应调用全量 renderChat');
    assert.ok(stillStreaming.updates >= 3);
    assert.equal(stillStreaming.nodes, baseNodes + 2, '流式期间只增加用户消息与一个临时气泡，不复制历史消息');
    assert.equal(await page.locator('#messageInput').inputValue(), '正在输入的新草稿', '流式期间用户新输入不被清空');
    await page.evaluate(() => { document.getElementById('chatStream').scrollTop = 0; });
    await page.waitForFunction(() => window.chatLoadedRange().start === 275);
    assert.equal(await page.locator('#chatStream .msg:not([data-streaming="1"])').count(), 47, 'one upward page adds exactly 18 saved messages plus the user message');
    const readerAnchor = await page.evaluate(() => window.currentChatHistoryAnchor());
    assert.ok(readerAnchor?.mid, 'loading the older page leaves a real message anchor');
    await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && String(m.text || '').includes('雪落在窗沿上')), null, { timeout: 8000 });
    await page.waitForFunction(() => !window.MaoV21Chat.isBusy('A'));
    const perf = await page.evaluate(() => ({
      ...window.__perf, nodes: document.querySelectorAll('#chatStream .msg').length,
      clickToBubble: Math.round(window.__sendTiming.userBubbleAt - window.__sendTiming.clickedAt),
      oldNodesKept: (() => { const nodes = document.querySelectorAll('#chatStream .msg'); return window.__oldNodes.every(node => node.isConnected && [...nodes].find(current => current.dataset.archiveMessage === node.dataset.archiveMessage) === node); })()
    }));
    assert.ok(Number.isFinite(mock.hits[0].mockStreamMs));
    console.log('PERF', JSON.stringify({...perf, mockStreamMs: mock.hits[0].mockStreamMs, duringFrame: during.frame}));
    assert.equal(perf.fullRenders, 0, '承接发出与正式回复时不重建历史节点');
    assert.equal(perf.appendRenders, 2, '只追加用户消息和正式回复，忙碌状态独立更新');
    assert.equal(perf.olderRenders, 1, 'one deliberate upward scroll prepends one page without rebuilding');
    const rendered = await page.locator('#chatStream .msg').evaluateAll(nodes => nodes.map(node => Number(node.dataset.archiveMessage)));
    const canonicalCount = await page.evaluate(() => JSON.parse(localStorage.chat_history_A).length);
    assert.equal(perf.nodes, canonicalCount - 275, 'one DOM row per loaded canonical message, including all split reply bubbles');
    assert.deepEqual(rendered, Array.from({length:canonicalCount - 275}, (_, i)=>275+i), 'loaded absolute indices must be contiguous and unique');
    assert.ok(perf.oldNodesKept);
    const afterAnchor = await page.evaluate(() => window.currentChatHistoryAnchor());
    assert.equal(afterAnchor?.mid, readerAnchor.mid, 'reply must not pull a reader away from their earlier message');
    assert.ok(Math.abs(afterAnchor.offset - readerAnchor.offset) < 3, 'reply preserves reader position within 3 CSS pixels');
    assert.ok(perf.clickToBubble >= 0);
    assert.ok(perf.renderChat <= 6, '整个流式过程全量渲染次数应保持极低');
    assert.ok(perf.streamingUpdates >= 3);
    const added = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]').slice(321));
    assert.equal(added.filter(m => m.role === 'user' && m.text === '讲一个很慢很慢的睡前故事').length, 1, '连续流式渲染不得重复用户消息');
    assert.ok(added.some(m => m.role === 'assistant' && String(m.text || '').includes('雪落在窗沿上')));
    assert.equal(await page.locator('#chatStream .msg[data-streaming="1"]').count(), 0, '落库后不得残留言流式临时节点');
    assert.equal(await page.locator('#messageInput').inputValue(), '正在输入的新草稿', '回复完成后不应误清用户后输入的新草稿');

    await page.waitForFunction(() => !window.MaoV21Chat.isBusy('A'), null, { timeout: 4000 });
    // 混合正文 + JSON 动作：流式预览不得闪现 JSON 片段；落库后正文与礼物都出现
    await page.locator('#messageInput').fill('');
    await page.locator('#messageInput').fill('送我一份礼物吧');
    await page.evaluate(() => {
      window.__seenStream = [];
      window.__streamObs = new MutationObserver(() => {
        document.querySelectorAll('#chatStream .msg[data-streaming="1"] .msg-body').forEach(el => {
          const t = el.textContent || '';
          if (t && window.__seenStream.at(-1) !== t) window.__seenStream.push(t);
        });
      });
      window.__streamObs.observe(document.getElementById('chatStream'), { childList: true, subtree: true, characterData: true });
    });
    await page.locator('#p-chat .composer button.send').click();
    await page.waitForFunction(() => window.__seenStream.some(t => t.includes('送你一朵白花')), null, { timeout: 6000 });
    await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.type === 'gift' && m.gift && m.gift.name === '白花'), null, { timeout: 8000 });
    await page.waitForFunction(() => !window.MaoV21Chat.isBusy('A'), null, { timeout: 4000 });
    const seen = await page.evaluate(() => { window.__streamObs.disconnect(); return window.__seenStream; });
    assert.ok(seen.some(t => /送你一朵白花/.test(t)), '流式预览应显示可见正文');
    assert.equal(seen.some(t => /[{}]|"type"|```/.test(t)), false, '流式预览不得闪现动作 JSON / 代码围栏');
    await page.locator('#chatStream .ticket').filter({ hasText: 'GIFT VOUCHER' }).waitFor();
    console.log('PASS R8 long-history streaming perf & preview safety');
  });
} finally {
  await mock.close();
}
