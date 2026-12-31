/**
 * CHAT-REPLY-001 续修：多气泡真实浏览器验证（Playwright）。
 *
 * 覆盖：
 *  1. 单条 / 自动 / 连续多条三种模式的真实落库与显示差异（走真实 sendMsg 链路，API 用本地 SSE mock）。
 *  2. 每个气泡身份唯一；刷新后身份与文本不变。
 *  3. 引用 / 编辑 / 删除 / 重生成在多气泡场景下不串号、不误伤其他气泡与其他轮次。
 *  4. 逐条显示（随时间统计 DOM 行数）、逐条持久化、刷新恢复。
 *  5. 老聊天记录（单条消息内含多个气泡）仍可正常显示与单气泡操作，且不做破坏性迁移。
 *  6. 设置页三种模式在 375 / 390 / 430 的实际布局与选中态。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEST_ACCOUNT = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/api/accounts/me') {
      res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, account: TEST_ACCOUNT }));
      return;
    }
    const filePath = path.resolve(ROOT, '.' + urlPath);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      if (/^\/chat\/chat\/chat-(detail|settings)\.html$/.test(urlPath) || urlPath === '/chat/v21/r21.html') {
        const accountTags = `<meta name="mao-account-id" content="${TEST_ACCOUNT.id}">` +
          `<meta name="mao-account-role" content="${TEST_ACCOUNT.role}">` +
          '<script src="/shared/js/mao-account-scope.js"></script>';
        res.end(fs.readFileSync(filePath, 'utf8').replace(/<head[^>]*>/i, head => head + accountTags));
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    });
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done(server));
  });
}

const ROLE_A = {
  id: 'bubA',
  name: '测试角色A',
  avatar: '',
  persona: '测试用角色，回复简短自然。',
  createdAt: 1
};
function rolesWith(mode) {
  return JSON.stringify([
    Object.assign({}, ROLE_A, { replyBubbleMode: mode }),
    { id: 'bubB', name: '测试角色B', avatar: '', persona: '另一个角色。', replyBubbleMode: 'auto', createdAt: 2 },
    // 非法的显式值归一到 auto；完全缺字段的角色由聊天页走 legacy 兼容路径。
    { id: 'bubC', name: '测试角色C', avatar: '', persona: '老角色。', replyBubbleMode: 'weird', createdAt: 3 }
  ]);
}

const MOCK_BASE = 'https://mock-maomao.test/v1';
const API_SETTINGS = JSON.stringify({ apiKey: 'test-key', baseUrl: MOCK_BASE, model: 'test-model' });

// 把文本切成小段拼成 OpenAI 兼容 SSE；PhoneStream 逐行解析 data: 载荷。
function sseFor(text) {
  const pieces = String(text).match(/[\s\S]{1,6}/g) || [String(text)];
  return pieces.map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
}

async function setSeed(page, entries) {
  await page.evaluate((obj) => {
    Object.keys(obj).forEach((key) => localStorage.setItem(key, obj[key]));
  }, entries);
}

function getBubbleRows(page) {
  return page.evaluate(() => {
    return Array.from(document.querySelectorAll('#chatStream .msg[data-archive-message]')).map((row) => {
      const bubble = row.querySelector('.msg-body');
      return {
        bubbleId: row.dataset.bubbleId || '',
        mid: row.dataset.mid || '',
        bubbleIndex: row.dataset.bubbleIndex || '',
        // innerText keeps <br> line breaks that textContent drops (single mode).
        text: bubble ? bubble.innerText.trim() : ''
      };
    });
  });
}

async function waitForRows(page, expected) {
  await page.waitForFunction((count) => {
    return document.querySelectorAll('#chatStream .msg[data-archive-message]').length >= count;
  }, expected, { timeout: 20000, polling: 60 });
  // 等一次布局落定，避免刚 append 就取 rect。
  await page.waitForTimeout(120);
}

// DOM 落定条件等待：存储先落库、DOM 后重渲时，立即读 DOM 会在负载下
// 读到旧行。先等目标文本真正上屏，再做原断言（断言强度不变）。
async function waitForBubbleTexts(page, prefix, expected) {
  await page.waitForFunction(([pre, want]) => {
    const texts = Array.from(document.querySelectorAll('#chatStream .msg[data-archive-message]'))
      .filter((row) => (row.dataset.bubbleId || '').indexOf(pre) === 0)
      .map((row) => row.querySelector('.msg-body').textContent.trim());
    return JSON.stringify(texts) === JSON.stringify(want);
  }, [prefix, expected], { timeout: 20000, polling: 60 });
}

async function longPress(page, bubbleId) {
  const row = page.locator(`#chatStream .msg[data-bubble-id="${bubbleId}"]`).first();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(260);
  const box = await row.locator('.msg-body').boundingBox();
  assert.ok(box, '气泡应有可见尺寸：' + bubbleId);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.locator('#overlay.active #r12Menu').waitFor({ timeout: 10000 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}

async function clickMenuAction(page, act) {
  const labels = { quote: '引用', edit: '编辑', delete: '删除', translate: '翻译', rewrite: '重玩' };
  await page.locator('#r12Menu .add-option').filter({ hasText: labels[act] }).first().click();
  if (act === 'delete' || act === 'rewrite') {
    // R21 confirms destructive / replay actions before running them.
    await page.locator('#confirmAction').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#confirmAction').click();
  }
}

async function gotoChat(page, origin) {
  await page.goto(origin + '/chat/v21/r21.html?id=bubA&type=role', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => window.MaoV21Chat && window.MaoV21Chat.current && window.MaoV21Chat.current() &&
      window.MaoV21Chat.current().id === 'bubA' && document.getElementById('messageInput'),
    null, { timeout: 20000 });
}

async function closeErrorOverlay(page) {
  const later = page.locator('#overlay.active button').filter({ hasText: '稍后' });
  // 负载下浮层可能在 count() 之后才出现；先短等其出现再判定，避免
  // 浮层盖住后续点击造成假失败。无浮层时超时即继续，不改断言。
  await later.first().waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
  if (await later.count()) {
    await later.first().click();
    await page.locator('#overlay.active').waitFor({ state: 'detached', timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(150);
  }
}

async function readHistory(page, key) {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), key);
}

// 用 MutationObserver 记录行数变化序列：比轮询更可靠地捕获“逐条上屏”的中间态。
async function startRowWatch(page) {
  await page.evaluate(() => {
    const box = document.getElementById('chatStream');
    const rowCount = () => box.querySelectorAll('.msg[data-archive-message]').length;
    window.__bubbleRowCounts = [rowCount()];
    window.__bubbleRowObserver = new MutationObserver(() => {
      const count = rowCount();
      const list = window.__bubbleRowCounts;
      if (list[list.length - 1] !== count) list.push(count);
    });
    window.__bubbleRowObserver.observe(box, { childList: true, subtree: true });
  });
}

async function stopRowWatch(page) {
  return page.evaluate(() => {
    if (window.__bubbleRowObserver) window.__bubbleRowObserver.disconnect();
    return window.__bubbleRowCounts || [];
  });
}

// 发送一条用户消息，并在回复落库 / 逐条上屏期间记录 DOM 行数变化。
async function sendAndObserve(page, historyKey, text, expectedBubbles) {
  const before = await page.evaluate(() => document.querySelectorAll('#chatStream .msg[data-archive-message]').length);
  await startRowWatch(page);
  await page.fill('#messageInput', text);
  await page.press('#messageInput', 'Enter');

  const deadline = Date.now() + 25000;
  let finalRows = -1;
  let replyCount = 0;
  while (Date.now() < deadline) {
    const snap = await page.evaluate((key) => {
      const history = JSON.parse(localStorage.getItem(key) || '[]');
      return {
        rows: document.querySelectorAll('#chatStream .msg[data-archive-message]').length,
        reply: history.filter((m) => m && m.role === 'assistant' && m.turnId).length
      };
    }, historyKey);
    replyCount = snap.reply;
    if (replyCount >= expectedBubbles && snap.rows >= before + 1 + expectedBubbles) {
      finalRows = snap.rows;
      break;
    }
    await page.waitForTimeout(70);
  }
  assert.ok(finalRows > 0, '等待回复逐条上屏超时；已落库气泡数=' + replyCount);
  // MutationObserver 回调是异步的：等记录追上最终行数再读序列，
  // 否则负载下最后一帧可能还没记入。
  await page.waitForFunction((want) => {
    const list = window.__bubbleRowCounts || [];
    return list[list.length - 1] === want;
  }, finalRows, { timeout: 10000, polling: 60 });
  const counts = await stopRowWatch(page);
  return { before, counts, finalRows };
}

async function main() {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (err) {
    console.error('NOT RUN: Playwright 不可用 ->', err && err.message);
    process.exit(1);
  }

  let browser;
  let browserLabel;
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    browserLabel = 'msedge';
  } catch (err) {
    browser = await chromium.launch({ headless: true, executablePath:process.env.CHROMIUM_PATH||undefined });
    browserLabel = 'bundled-chromium (msedge 不可用，已回退)';
  }
  console.log('[browser]', browserLabel);

  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const results = [];
  const pageIssues = [];

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });
  await context.addInitScript((seed) => {
    Object.keys(seed).forEach((key) => {
      if (window.localStorage.getItem(key) === null) {
        window.localStorage.setItem(key, seed[key]);
      }
    });
  }, { ai_custom_characters: rolesWith('auto'), api_settings: API_SETTINGS });

  const page = await context.newPage();
  page.on('pageerror', (err) => pageIssues.push('pageerror: ' + (err && err.message)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageIssues.push('console.error: ' + msg.text());
  });

  // API mock：真实 sendMsg -> PhoneStream -> fetch，本地 SSE 回包。
  let mockReplyText = '';
  let mockTranslation = '';
  let mockStatus = 200;
  await page.route(MOCK_BASE + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS'
        }
      });
    }
    // AI 翻译走非流式调用（stream:false），回 JSON；其余对话走 SSE。
    let wantsStream = true;
    let isTranslation = false;
    try {
      const payload = JSON.parse(req.postData() || '{}');
      wantsStream = payload.stream !== false;
      // R21 manual translation streams like chat; recognise it by its
      // translation-engine system prompt instead of stream:false.
      isTranslation = Array.isArray(payload.messages) && payload.messages.some(
        (m) => m && m.role === 'system' && String(m.content || '').includes('翻译引擎'));
    } catch (err) {}
    if (!wantsStream) {
      return route.fulfill({
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ choices: [{ message: { content: mockTranslation } }] })
      });
    }
    if (mockStatus !== 200) {
      return route.fulfill({
        status: mockStatus,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: { message: 'test provider unavailable' } })
      });
    }
    return route.fulfill({
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store'
      },
      body: sseFor(isTranslation ? mockTranslation : mockReplyText)
    });
  });

  try {
    await gotoChat(page, origin);
    await setSeed(page, { chat_history_bubA: '[]' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.MaoV21Chat && window.MaoV21Chat.current() &&
      window.MaoV21Chat.current().id === 'bubA', null, { timeout: 10000 });
    mockReplyText = '哈哈你好呀！虽然我是一个人工智能，没办法跟你一起开黑打游戏，但我可以给你推荐文字游戏。';
    await page.fill('#messageInput', '今晚一起玩吗？');
    await page.press('#messageInput', 'Enter');
    await page.waitForFunction(() => {
      const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
      return history.some(m => m && m.role === 'user' && m.sendFailedReason);
    }, null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key =>
      key.startsWith('chat_stream_checkpoint_bubA:'))), false);
    await closeErrorOverlay(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.MaoV21Chat && window.MaoV21Chat.current() &&
      window.MaoV21Chat.current().id === 'bubA', null, { timeout: 10000 });
    await waitForRows(page, 1);
    assert.deepEqual((await readHistory(page, 'chat_history_bubA')).map(m => m.text), ['今晚一起玩吗？']);
    results.push('被拒收的人设偏移回复刷新后不从检查点恢复');

    for (const [status, reply, reason] of [
      [503, '', 'api-error'],
      [200, '', 'empty-reply'],
      [200, '<think>内部推理</think>', 'empty-reply']
    ]) {
      const key = 'chat_history_bubA';
      const oldReply = { role: 'assistant', text: '上一轮回复', time: 1, mid: 'old_reply' };
      await gotoChat(page, origin);
      await setSeed(page, { [key]: JSON.stringify([oldReply]) });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitForRows(page, 1);
      mockReplyText = reply;
      mockStatus = status;
      await page.fill('#messageInput', '只保存一条用户消息');
      await page.press('#messageInput', 'Enter');
      await page.waitForFunction(([k, r]) => {
        const history = JSON.parse(localStorage.getItem(k) || '[]');
        return history.some(m => m && m.role === 'user' && m.sendFailedReason === r);
      }, [key, reason], { timeout: 15000 });
      const failed = await readHistory(page, key);
      const [userMessage] = failed.filter(message => message.role === 'user');
      assert.equal(userMessage.sendFailedReason, reason);
      assert.equal(failed.filter(message => message.role === 'assistant').length, 1);

      mockStatus = 200;
      mockReplyText = '重试成功';
      const retry = page.locator('.msg-send-failed');
      const reasonLabel = reason === 'api-error' ? '请求失败' : '未收到有效回复';
      await page.waitForFunction((want) => {
        const el = document.querySelector('.msg-send-failed');
        return el && el.getAttribute('aria-label') === want;
      }, reasonLabel + '，消息已保存，点击重试', { timeout: 10000 });
      assert.equal(await retry.getAttribute('aria-label'), reasonLabel + '，消息已保存，点击重试');
      await closeErrorOverlay(page);
      await retry.click();
      // 回复先落库、失败标记后由异步提交清除：只等回复会在负载下
      // 读到 sendFailed 仍为 true（705 的 chat:bubbles 红灯即此竞态）。
      await page.waitForFunction(([storageKey, mid]) => {
        const history = JSON.parse(localStorage.getItem(storageKey) || '[]');
        const user = history.find(message => message && message.mid === mid);
        return history.some(message => message.role === 'assistant' && /^重试成功[。！!]?$/.test(message.text)) &&
          user && user.sendFailed === undefined;
      }, [key, userMessage.mid], { timeout: 20000 });
      const recovered = await readHistory(page, key);
      assert.equal(recovered.filter(message => message.role === 'user').length, 1);
      assert.equal(recovered.find(message => message.role === 'user').mid, userMessage.mid);
      assert.equal(recovered.find(message => message.mid === userMessage.mid).sendFailed, undefined);
      results.push('首次 ' + (status === 503 ? 'HTTP 失败' : reason) + '后，原气泡可重试且不重复');
    }

    const regenKey = 'chat_history_bubA';
    const regenSeed = JSON.stringify([
      { role: 'user', text: '原问题', time: 1, mid: 'kept_user' },
      { role: 'assistant', text: '原回复', time: 2, mid: 'kept_reply' }
    ]);
    await setSeed(page, { [regenKey]: regenSeed });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForRows(page, 2);
    mockReplyText = '[心声:没说出口的内容]';
    const regenResponse = page.waitForResponse(response => response.url() === MOCK_BASE + '/chat/completions');
    await longPress(page, 'kept_reply');
    await clickMenuAction(page, 'rewrite');
    await regenResponse;
    // R21 surfaces the failure in the error overlay; the exact-history
    // assertion below is the preserved safety check.
    await page.locator('#overlay.active').waitFor({ timeout: 10000 });
    await closeErrorOverlay(page);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), regenKey), regenSeed);
    results.push('重生成只返回非正文标记时，旧回复与用户消息原样保留');

    // ================= 1. 设置页三种模式 =================
    await page.goto(origin + '/chat/chat/chat-settings.html?roleId=bubA', { waitUntil: 'domcontentloaded' });
    await page.locator('#archiveSettingsIndex > summary').click();
    await page.locator('#archiveSettingsIndex .archive-settings-folder > summary').filter({hasText:'NOTIFY'}).click();
    await page.locator('#bubbleModeCard').waitFor({ state: 'visible', timeout: 20000 });

    await page.waitForFunction(() =>
      document.querySelector('#bubbleModeOptions .bubble-mode-opt.active')?.dataset.mode,
    null, { timeout: 10000 });
    const initialMode = await page.evaluate(() => {
      const active = document.querySelector('#bubbleModeOptions .bubble-mode-opt.active');
      return active ? active.dataset.mode : '';
    });
    assert.equal(initialMode, 'auto', '老角色缺字段时应默认 auto');
    assert.equal(await page.locator('#bubbleModeOptions .bubble-mode-opt').count(), 3);
    results.push('设置页显示单条 / 自动 / 连续多条三个选项，缺字段默认自动');

    await page.locator('#bubbleModeOptions .bubble-mode-opt[data-mode="multi"]').click();
    await page.waitForFunction(() => {
      const roles = JSON.parse(localStorage.getItem('ai_custom_characters') || '[]');
      const role = roles.find((r) => r && r.id === 'bubA');
      return role && role.replyBubbleMode === 'multi' &&
        /连续多条/.test(document.getElementById('bubbleModeSub')?.textContent || '');
    }, null, { timeout: 10000 });
    let roleMode = await page.evaluate(() => {
      const roles = JSON.parse(localStorage.getItem('ai_custom_characters') || '[]');
      const role = roles.find((r) => r && r.id === 'bubA');
      return role ? role.replyBubbleMode : '';
    });
    assert.equal(roleMode, 'multi', '点击连续多条应写入 replyBubbleMode');
    assert.match(await page.textContent('#bubbleModeSub'), /连续多条/);
    results.push('点击连续多条写入角色对象并更新副标题');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#archiveSettingsIndex > summary').click();
    await page.locator('#archiveSettingsIndex .archive-settings-folder > summary').filter({hasText:'NOTIFY'}).click();
    await page.locator('#bubbleModeCard').waitFor({ state: 'visible', timeout: 20000 });
    assert.equal(
      await page.evaluate(() => {
        const active = document.querySelector('#bubbleModeOptions .bubble-mode-opt.active');
        return active ? active.dataset.mode + ':' + active.getAttribute('aria-checked') : '';
      }),
      'multi:true',
      '刷新后应保持连续多条选中'
    );
    results.push('刷新后连续多条选中态保持');

    await page.locator('#bubbleModeOptions .bubble-mode-opt[data-mode="single"]').click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#archiveSettingsIndex > summary').click();
    await page.locator('#archiveSettingsIndex .archive-settings-folder > summary').filter({hasText:'NOTIFY'}).click();
    await page.locator('#bubbleModeCard').waitFor({ state: 'visible', timeout: 20000 });
    assert.match(await page.textContent('#bubbleModeSub'), /单条/);
    assert.equal(
      await page.evaluate(() => {
        const active = document.querySelector('#bubbleModeOptions .bubble-mode-opt.active');
        return active ? active.dataset.mode : '';
      }),
      'single'
    );
    results.push('单条模式写入并刷新保持');

    await page.goto(origin + '/chat/chat/chat-settings.html?roleId=bubC', { waitUntil: 'domcontentloaded' });
    await page.locator('#archiveSettingsIndex > summary').click();
    await page.locator('#archiveSettingsIndex .archive-settings-folder > summary').filter({hasText:'NOTIFY'}).click();
    await page.locator('#bubbleModeCard').waitFor({ state: 'visible', timeout: 20000 });
    assert.equal(
      await page.evaluate(() => {
        const active = document.querySelector('#bubbleModeOptions .bubble-mode-opt.active');
        return active ? active.dataset.mode : '';
      }),
      'auto',
      '非法 replyBubbleMode 应回落 auto'
    );
    results.push('非法 replyBubbleMode 回落自动（老角色兼容）');

    // ================= 2. 三模式真实生成落库 =================
    const MODE_CASES = [
      { mode: 'multi', reply: '第一句。\n第二句。\n第三句。', expected: ['第一句。', '第二句。', '第三句。'] },
      { mode: 'auto', reply: '甲段。\n\n乙段。\n\n丙段。', expected: ['甲段。', '乙段。', '丙段。'] },
      { mode: 'single', reply: '甲段。\n\n乙段。\n\n丙段。', expected: ['甲段。\n乙段。\n丙段。'] },
      { label: 'legacy', mode: undefined, reply: '老角色第一段。\n\n老角色第二段。\n\n老角色第三段。\n\n老角色第四段。\n\n老角色第五段。\n\n老角色第六段。\n\n老角色第七段。', expected: ['老角色第一段。', '老角色第二段。', '老角色第三段。', '老角色第四段。', '老角色第五段。\n老角色第六段。\n老角色第七段。'] }
    ];
    const generatedIds = {};

    for (const item of MODE_CASES) {
      const caseName = item.label || item.mode;
      await setSeed(page, {
        ai_custom_characters: rolesWith(item.mode),
        api_settings: API_SETTINGS,
        chat_history_bubA: JSON.stringify([{ role: 'user', text: '开始', time: 1000, mid: 'm_u1' }])
      });
      await gotoChat(page, origin);
      await waitForRows(page, 1);
      mockReplyText = item.reply;

      const observed = await sendAndObserve(page, 'chat_history_bubA', '请回我三句', item.expected.length);
      const history = await readHistory(page, 'chat_history_bubA');
      const turn = history.filter((m) => m && m.role === 'assistant' && m.turnId);
      assert.equal(turn.length, item.expected.length, `${caseName} 模式落库气泡数`);
      assert.deepEqual(turn.map((m) => m.text), item.expected, `${caseName} 模式正文`);
      assert.equal(new Set(turn.map((m) => m.mid)).size, turn.length, '每个气泡应有独立 mid');
      assert.equal(new Set(turn.map((m) => m.turnId)).size, 1, '同一轮应共享 turnId');
      assert.deepEqual(turn.map((m) => m.bubbleIndex), item.expected.map((_, i) => i));
      assert.deepEqual(turn.map((m) => m.bubbleCount), item.expected.map(() => item.expected.length));

      // 逐条显示：MutationObserver 记录的行数序列必须出现「尚未全部上屏」的中间态。
      assert.ok(
        observed.counts.some((n) => n > observed.before && n < observed.finalRows),
        `${caseName} 模式应逐条上屏（行数序列=${observed.counts.join(',')}）`
      );
      assert.equal(observed.counts[observed.counts.length - 1], observed.finalRows);

      const rowsBeforeReload = await getBubbleRows(page);
      const turnRows = rowsBeforeReload.filter((row) => turn.some((m) => row.bubbleId === m.mid));
      assert.equal(turnRows.length, turn.length, `${caseName} 模式 DOM 行数`);
      assert.deepEqual(turnRows.map((row) => row.text), item.expected);

      // 刷新恢复：身份与文本不变。
      await gotoChat(page, origin);
      await waitForRows(page, 1 + 1 + item.expected.length);
      const rowsAfterReload = await getBubbleRows(page);
      const turnRowsAfter = rowsAfterReload.filter((row) => turn.some((m) => row.bubbleId === m.mid));
      assert.equal(turnRowsAfter.length, turn.length, `${caseName} 模式刷新后气泡数`);
      assert.deepEqual(turnRowsAfter.map((row) => row.bubbleId), turnRows.map((row) => row.bubbleId));
      assert.deepEqual(turnRowsAfter.map((row) => row.text), item.expected);

      generatedIds[caseName] = turn.map((m) => m.mid);
      results.push(`${caseName} 模式：落库 ${turn.length} 条、逐条上屏、刷新后身份与文本不变`);
    }

    // GEN continuation: stable title, immediate typing, no fabricated user
    // message and no temporary whole-paragraph bubble.
    await setSeed(page, {
      ai_custom_characters: rolesWith('auto'),
      api_settings: API_SETTINGS,
      chat_history_bubA: JSON.stringify([{role:'user',text:'开始',time:1000,mid:'m_star_user'}])
    });
    await gotoChat(page, origin);
    await waitForRows(page,1);
    const status=page.locator('.chat-head .status');
    const gen=page.locator('.send-pair .gen');
    const titleBefore=await page.locator('#chatName').textContent();
    assert.equal(await status.textContent(),'ARCHIVE / CHAT');
    mockReplyText='今天阳光很好！\n\n我刚刚买了一杯咖啡。\n\n等会儿准备去书店。';
    // 用 MutationObserver 原子记录「行数+正在输入」序列：负载下逐条
    // 上屏可能在一帧内合并，轮询等 rows===2 会错过中间态假失败。
    await page.evaluate(() => {
      const box = document.getElementById('chatStream');
      const snap = () => [box.querySelectorAll('.msg[data-archive-message]').length,
        Boolean(document.querySelector('.status-typing'))];
      window.__genSnaps = [snap()];
      window.__genObserver = new MutationObserver(() => {
        const cur = snap(); const list = window.__genSnaps;
        const last = list[list.length - 1];
        if (!last || last[0] !== cur[0] || last[1] !== cur[1]) list.push(cur);
      });
      window.__genObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    });
    await gen.click();
    const typing = await page.waitForFunction((title)=>{
      const el=document.querySelector('.status-typing');
      if(!el || !/正在输入/.test(el.textContent)) return false;
      return {typing:true,title:document.getElementById('chatName').textContent,
        placeholderCount:document.querySelectorAll('#chatStream .loading-dots').length};
    }, titleBefore, {timeout:10000});
    assert.deepEqual(await typing.jsonValue(),{typing:true,title:titleBefore,placeholderCount:0});
    await page.waitForFunction(()=>document.querySelectorAll('#chatStream .msg[data-archive-message]').length>=2,null,{timeout:20000});
    await page.waitForFunction(()=>document.querySelectorAll('#chatStream .msg[data-archive-message]').length===4 &&
      !document.querySelector('.status-typing'),null,{timeout:25000});
    const genSnaps = await page.evaluate(() => {
      if (window.__genObserver) window.__genObserver.disconnect();
      return window.__genSnaps || [];
    });
    assert.ok(genSnaps.some(([rows, typing]) => rows >= 2 && rows < 4 && typing),
      '逐条上屏期间应保持正在输入状态（序列=' + JSON.stringify(genSnaps) + '）');
    assert.equal(await gen.isEnabled(),true);
    assert.equal(await status.textContent(),'ARCHIVE / CHAT');
    const starHistory=await readHistory(page,'chat_history_bubA');
    assert.equal(starHistory.filter(m=>m.role==='user').length,1);
    assert.deepEqual(starHistory.filter(m=>m.role==='assistant').map(m=>m.text),['今天阳光很好！','我刚刚买了一杯咖啡。','等会儿准备去书店。']);
    results.push('GEN 触发即时输入状态，角色名不变化，完整回复逐条显示，结束输入状态消失');

    // ================= 2b. 浏览器真实链路：用户发送持久化失败 =================
    // 故障注入仅针对当前角色聊天记录，不改其他本地设置，不调用正式 AI。
    for (const failure of ['quota', 'silent']) {
      await setSeed(page, {
        ai_custom_characters: rolesWith('auto'),
        api_settings: API_SETTINGS,
        chat_history_bubA: JSON.stringify([{ role: 'user', text: '旧消息必须保留', time: 1, mid: 'old_safe' }])
      });
      await gotoChat(page, origin);
      await waitForRows(page, 1);
      const before = await page.evaluate(() => localStorage.getItem('chat_history_bubA'));

      await page.evaluate((mode) => {
        const original = Storage.prototype.setItem;
        window.__chatWriteAttemptCount = 0;
        window.__restoreChatWrite = () => { Storage.prototype.setItem = original; };
        Storage.prototype.setItem = function (key, value) {
          if (String(key) === 'chat_history_bubA') {
            window.__chatWriteAttemptCount += 1;
            if (mode === 'quota') throw new DOMException('quota exceeded', 'QuotaExceededError');
            return; // Simulate a browser/storage layer that silently ignores writes.
          }
          return original.call(this, key, value);
        };
      }, failure);

      const unsavedText = '模拟写入失败，不允许发送';
      try {
        await page.locator('#messageInput').fill(unsavedText);
        await page.locator('#messageInput').press('Enter');
        await page.waitForFunction(() => window.__chatWriteAttemptCount > 0,
          null, { timeout: 10000 });
        await page.waitForTimeout(300);
        const observed = await page.evaluate(() => ({
          writeAttempts: window.__chatWriteAttemptCount,
          stored: localStorage.getItem('chat_history_bubA'),
          input: document.getElementById('messageInput').value,
          visible: Array.from(document.querySelectorAll('#chatStream .msg[data-archive-message] .msg-body'))
            .map(row => row.innerText || '').join('\n')
        }));
        assert.ok(observed.writeAttempts > 0, failure + ': actual chat save path must be intercepted');
        assert.equal(observed.stored, before, failure + ': unsaved message must not mutate old history');
        assert.equal(observed.input, unsavedText, failure + ': a failed send must keep editable input');
        assert.ok(!observed.visible.includes(unsavedText),
          failure + ': a failed send must not appear as successfully delivered');
        results.push(failure + '：真实浏览器发送被拒，旧记录不变，输入和引用安全保留');
      } finally {
        await closeErrorOverlay(page);
        await page.evaluate(() => {
          if (window.__restoreChatWrite) window.__restoreChatWrite();
          delete window.__restoreChatWrite;
        });
      }
    }

    // ================= 3. 老记录：单条消息多气泡的显示与四类操作 =================
    const legacyText = '旧气泡一\n\n旧气泡二\n\n旧气泡三';
    const legacyHistory = JSON.stringify([
      { role: 'user', text: '你好', time: 1000, mid: 'm_u_legacy' },
      { role: 'assistant', text: legacyText, time: 1001, mid: 'm_legacy' }
    ]);
    // 角色模式设为 multi：历史渲染必须保持存储文本原样，不被当前生成模式或 5 条上限重排。
    await setSeed(page, {
      ai_custom_characters: rolesWith('multi'),
      api_settings: API_SETTINGS,
      chat_history_bubA: legacyHistory
    });
    await gotoChat(page, origin);
    await waitForRows(page, 4);
    mockReplyText = '收到。';

    const legacyRows = await getBubbleRows(page);
    const legacyBubbles = legacyRows.filter((row) => row.bubbleId.indexOf('m_legacy') === 0);
    assert.deepEqual(legacyBubbles.map((row) => row.bubbleId), ['m_legacy#0', 'm_legacy#1', 'm_legacy#2']);
    assert.deepEqual(legacyBubbles.map((row) => row.text), ['旧气泡一', '旧气泡二', '旧气泡三']);
    results.push('老记录一条消息解析出 3 个独立气泡身份（mid#index），不受当前模式影响');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForRows(page, 4);
    const legacyRowsReload = await getBubbleRows(page);
    assert.deepEqual(
      legacyRowsReload.filter((row) => row.bubbleId.indexOf('m_legacy') === 0).map((row) => row.bubbleId),
      legacyBubbles.map((row) => row.bubbleId),
      '刷新后老记录气泡身份不变'
    );
    results.push('刷新后老记录气泡身份不变');

    // 3a. 引用第二个气泡：只带该气泡文本，不串到兄弟气泡。
    await longPress(page, 'm_legacy#1');
    await clickMenuAction(page, 'quote');
    await page.waitForFunction(() =>
      /旧气泡二/.test(document.getElementById('quoteDraft')?.textContent || ''),
    null, { timeout: 10000 });
    const quoteText = await page.textContent('#quoteDraft');
    assert.match(quoteText, /旧气泡二/);
    assert.doesNotMatch(quoteText, /旧气泡一|旧气泡三/);
    await page.fill('#messageInput', '收到引用');
    await page.press('#messageInput', 'Enter');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        return history.some((m) => m && m.role === 'user' && m.text === '收到引用');
      },
      { timeout: 8000 }
    );
    const quotedHistory = await readHistory(page, 'chat_history_bubA');
    const quotedUser = quotedHistory.filter((m) => m && m.role === 'user' && m.text === '收到引用').pop();
    assert.ok(quotedUser && quotedUser.quote, '引用应写入消息字段');
    assert.equal(quotedUser.quote.text, '旧气泡二', '引用只包含目标气泡文本');
    assert.equal(quotedUser.quote.mid, 'm_legacy', '引用仍指向原消息 mid');
    results.push('多气泡下引用只取目标气泡文本，兄弟气泡不串号');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.quoted-message');
        return !!el && el.textContent.indexOf('旧气泡二') !== -1;
      },
      { timeout: 8000 }
    );
    assert.doesNotMatch(await page.evaluate(() => document.querySelector('.quoted-message').textContent), /旧气泡一|旧气泡三/);
    results.push('引用内容刷新后仍正确显示');

    // 3b. 编辑第三个气泡：兄弟气泡不变，老记录仍是同一条消息。
    await longPress(page, 'm_legacy#2');
    await clickMenuAction(page, 'edit');
    await page.locator('#r12EditText').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.inputValue('#r12EditText'), '旧气泡三');
    await page.fill('#r12EditText', '旧气泡三·已编辑');
    await page.locator('#r12Commit').click();
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm_legacy');
        return !!msg && msg.text.indexOf('旧气泡三·已编辑') !== -1;
      },
      { timeout: 5000 }
    );
    const editedHistory = await readHistory(page, 'chat_history_bubA');
    const legacyMsg = editedHistory.filter((m) => m && m.mid === 'm_legacy');
    assert.equal(legacyMsg.length, 1, '老记录不做破坏性迁移：仍是一条消息');
    assert.equal(legacyMsg[0].text, '旧气泡一\n\n旧气泡二\n\n旧气泡三·已编辑');
    assert.equal(legacyMsg[0].turnId, undefined, '老记录不应被补写 turnId');
    await waitForBubbleTexts(page, 'm_legacy', ['旧气泡一', '旧气泡二', '旧气泡三·已编辑']);
    const rowsAfterEdit = await getBubbleRows(page);
    assert.deepEqual(
      rowsAfterEdit.filter((row) => row.bubbleId.indexOf('m_legacy') === 0).map((row) => row.text),
      ['旧气泡一', '旧气泡二', '旧气泡三·已编辑']
    );
    results.push('多气泡下编辑单个气泡：兄弟气泡不变，老记录仍单条存储');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForRows(page, 4);
    assert.deepEqual(
      (await getBubbleRows(page)).filter((row) => row.bubbleId.indexOf('m_legacy') === 0).map((row) => row.text),
      ['旧气泡一', '旧气泡二', '旧气泡三·已编辑'],
      '编辑结果刷新后保持'
    );
    results.push('编辑结果刷新后保持');

    // 3c. 删除第二个气泡：与整条删除同语义——段级隐藏、原文保留、
    // 可恢复；兄弟气泡保留且索引不变，刷新后仍保持。
    await longPress(page, 'm_legacy#1');
    await clickMenuAction(page, 'delete');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm_legacy');
        return !!msg && Array.isArray(msg.hiddenSegments) && msg.hiddenSegments.includes(1);
      },
      { timeout: 5000 }
    );
    const deletedMsg = (await readHistory(page, 'chat_history_bubA')).find((m) => m && m.mid === 'm_legacy');
    assert.equal(deletedMsg.text, '旧气泡一\n\n旧气泡二\n\n旧气泡三·已编辑',
      '段删除不得物理改写存储文本，原文必须完整保留');
    assert.deepEqual(deletedMsg.hiddenSegments, [1], '段删除只写 hiddenSegments 标记');
    assert.equal(deletedMsg.hiddenInV21, undefined, '部分段隐藏不触发整条隐藏');
    await waitForBubbleTexts(page, 'm_legacy', ['旧气泡一', '旧气泡三·已编辑']);
    const rowsAfterDelete = await getBubbleRows(page);
    assert.deepEqual(
      rowsAfterDelete.filter((row) => row.bubbleId.indexOf('m_legacy') === 0).map((row) => row.text),
      ['旧气泡一', '旧气泡三·已编辑'],
      '删除后兄弟气泡保留'
    );
    assert.deepEqual(
      rowsAfterDelete.filter((row) => row.bubbleId.indexOf('m_legacy') === 0).map((row) => row.bubbleId),
      ['m_legacy#0', 'm_legacy#2'],
      '隐藏段不移位兄弟气泡身份'
    );

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForBubbleTexts(page, 'm_legacy', ['旧气泡一', '旧气泡三·已编辑']);
    assert.deepEqual(
      (await getBubbleRows(page)).filter((row) => row.bubbleId.indexOf('m_legacy') === 0).map((row) => row.text),
      ['旧气泡一', '旧气泡三·已编辑'],
      '删除结果刷新后保持，兄弟气泡未被误删'
    );

    // 可恢复：清除 hiddenSegments 标记后该段原文完整回来。
    await page.evaluate(() => {
      const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
      const msg = history.find((m) => m && m.mid === 'm_legacy');
      delete msg.hiddenSegments;
      delete msg.hiddenSegmentsAt;
      localStorage.setItem('chat_history_bubA', JSON.stringify(history));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForBubbleTexts(page, 'm_legacy', ['旧气泡一', '旧气泡二', '旧气泡三·已编辑']);
    assert.deepEqual(
      (await getBubbleRows(page)).filter((row) => row.bubbleId.indexOf('m_legacy') === 0).map((row) => row.text),
      ['旧气泡一', '旧气泡二', '旧气泡三·已编辑'],
      '清除隐藏标记后段原文可恢复'
    );
    // 恢复验证后再次隐藏第二段，回到后续翻译场景的预期状态。
    await longPress(page, 'm_legacy#1');
    await clickMenuAction(page, 'delete');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm_legacy');
        return !!msg && Array.isArray(msg.hiddenSegments) && msg.hiddenSegments.includes(1) &&
          msg.text === '旧气泡一\n\n旧气泡二\n\n旧气泡三·已编辑';
      },
      { timeout: 5000 }
    );
    results.push('多气泡下删除单个气泡：段级隐藏保留原文、可恢复，兄弟气泡与索引不变');

    // 3d. 翻译第一个气泡：译文只写回目标段，兄弟气泡不受影响。
    mockTranslation = '旧气泡一译文';
    await longPress(page, 'm_legacy#0');
    await clickMenuAction(page, 'translate');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm_legacy');
        return !!msg && msg.text.indexOf('[中译:旧气泡一译文]') !== -1;
      },
      { timeout: 8000 }
    );
    const translatedHistory = await readHistory(page, 'chat_history_bubA');
    const translatedMsg = translatedHistory.filter((m) => m && m.mid === 'm_legacy');
    assert.equal(translatedMsg.length, 1, '翻译不应拆分老记录');
    // 隐藏的第二段原文仍在存储文本中（段删除是隐藏不是物理删除）。
    assert.equal(translatedMsg[0].text, '旧气泡一\n[中译:旧气泡一译文]\n\n旧气泡二\n\n旧气泡三·已编辑');
    assert.deepEqual(translatedMsg[0].hiddenSegments, [1], '翻译不清除段隐藏标记');
    const legacyTextAfterTranslate = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('#chatStream .msg[data-archive-message]'))
        .filter((row) => (row.dataset.bubbleId || '').indexOf('m_legacy') === 0)
        .map((row) => row.querySelector('.msg-body').textContent.trim());
    });
    assert.deepEqual(legacyTextAfterTranslate, ['旧气泡一', '旧气泡三·已编辑'], '翻译后正文与气泡数量不变');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForRows(page, 4);
    const legacyTranslationText = await page.evaluate(() => {
      const row = document.querySelector('#chatStream .msg[data-bubble-id="m_legacy#0"]');
      const el = row && row.querySelector('.message-translation');
      return el ? el.textContent.trim() : '';
    });
    assert.equal(legacyTranslationText, '旧气泡一译文', '刷新后译文仍只挂在目标气泡下');
    results.push('多气泡下翻译单个气泡：老记录译文只写回目标段，兄弟气泡不变');

    // 3d-2. 编辑已翻译的段：旧译文标记必须清除，不得与新原文并存。
    await longPress(page, 'm_legacy#0');
    await clickMenuAction(page, 'edit');
    await page.locator('#r12EditText').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.inputValue('#r12EditText'), '旧气泡一');
    await page.fill('#r12EditText', '旧气泡一·已编辑');
    await page.locator('#r12Commit').click();
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm_legacy');
        return !!msg && msg.text.indexOf('旧气泡一·已编辑') !== -1;
      },
      { timeout: 5000 }
    );
    const editedTranslatedMsg = (await readHistory(page, 'chat_history_bubA')).find((m) => m && m.mid === 'm_legacy');
    assert.equal(editedTranslatedMsg.text, '旧气泡一·已编辑\n\n旧气泡二\n\n旧气泡三·已编辑',
      '段编辑清除该段旧译文标记，隐藏段原文仍保留');
    assert.deepEqual(editedTranslatedMsg.hiddenSegments, [1], '段编辑不清除段隐藏标记');
    results.push('多气泡下编辑已翻译段：旧译文清除，不与新原文并存');

    // 3e. 重生成：老记录没有 turnId，只替换被点击的那条消息，不误删其他消息。
    mockReplyText = '重写后一。\n\n重写后二。';
    await longPress(page, 'm_legacy#0');
    await clickMenuAction(page, 'rewrite');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const fresh = history.filter((m) => m && m.role === 'assistant' && m.turnId);
        return fresh.length >= 2 && !history.some((m) => m && m.mid === 'm_legacy');
      },
      { timeout: 15000 }
    );
    const afterLegacyRegen = await readHistory(page, 'chat_history_bubA');
    const legacyRegenTurn = afterLegacyRegen.filter(
      (m) => m && m.role === 'assistant' && (m.text === '重写后一。' || m.text === '重写后二。')
    );
    assert.equal(legacyRegenTurn.length, 2, '老记录重生成应按当前模式落库新气泡');
    assert.deepEqual(legacyRegenTurn.map((m) => m.text), ['重写后一。', '重写后二。']);
    assert.equal(legacyRegenTurn[0].turnId, legacyRegenTurn[1].turnId, '新回复共享一轮 turnId');
    assert.ok(!afterLegacyRegen.some((m) => m && m.mid === 'm_legacy'), '被重生成的老消息应被移除');
    assert.ok(afterLegacyRegen.some((m) => m && m.mid === 'm_u_legacy'), '更早的用户消息不应被误删');
    results.push('多气泡下重生成：老记录只替换目标消息，其他消息保留');

    // ================= 3f. 历史记录 8 条：编辑/删除/翻译/重生成都不得合并或截断 =================
    const EIGHT = ['一', '二', '三', '四', '五', '六', '七', '八'];
    const eightText = EIGHT.join('\n\n');
    await setSeed(page, {
      // 缺模式字段的旧记录及其重生成保持 legacy，不改变既有 8 条气泡身份。
      ai_custom_characters: JSON.stringify([ROLE_A]),
      api_settings: API_SETTINGS,
      chat_history_bubA: JSON.stringify([
        { role: 'user', text: '八段开始', time: 3000, mid: 'm_u8' },
        { role: 'assistant', name: '测试角色A', text: eightText, time: 4000, mid: 'm8' }
      ])
    });
    await gotoChat(page, origin);
    await waitForRows(page, 9);
    const eightIds = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#chatStream .msg[data-bubble-id^="m8#"]')).map((row) => row.dataset.bubbleId)
    );
    assert.deepEqual(eightIds, EIGHT.map((_, i) => 'm8#' + i), '8 段历史应渲染为 8 个独立气泡');

    // 3f-1 编辑第 7 条：其余 7 条保持原样，不合并、不截断。
    await longPress(page, 'm8#6');
    await clickMenuAction(page, 'edit');
    await page.locator('#r12EditText').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.inputValue('#r12EditText'), '七');
    await page.fill('#r12EditText', '七·改');
    await page.locator('#r12Commit').click();
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm8');
        return !!msg && msg.text.indexOf('七·改') !== -1;
      },
      { timeout: 8000 }
    );
    const eightAfterEdit = (await readHistory(page, 'chat_history_bubA')).filter((m) => m && m.mid === 'm8');
    assert.equal(eightAfterEdit.length, 1, '编辑不应拆分老记录');
    assert.deepEqual(
      eightAfterEdit[0].text.split('\n\n'),
      ['一', '二', '三', '四', '五', '六', '七·改', '八'],
      '编辑后仍是 8 条，未合并'
    );
    results.push('历史 8 条：编辑第 7 条后仍保留 8 条，其余内容不变');

    // 3f-2 翻译第 8 条：条数仍为 8，译文只落在第 8 条。
    mockTranslation = '八译文';
    await longPress(page, 'm8#7');
    await clickMenuAction(page, 'translate');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm8');
        return !!msg && msg.text.indexOf('[中译:八译文]') !== -1;
      },
      { timeout: 8000 }
    );
    const eightAfterTranslate = (await readHistory(page, 'chat_history_bubA')).filter((m) => m && m.mid === 'm8');
    const translatedParts = eightAfterTranslate[0].text.split('\n\n');
    assert.equal(translatedParts.length, 8, '翻译后仍是 8 条');
    assert.deepEqual(translatedParts.slice(0, 7), ['一', '二', '三', '四', '五', '六', '七·改']);
    assert.match(translatedParts[7], /八\n\[中译:八译文\]/, '译文只写回第 8 条');
    results.push('历史 8 条：翻译第 8 条后仍保留 8 条，译文不扩散');

    // 3f-3 删除第 6 条：段级隐藏，存储原文仍 8 条、可恢复；可见剩 7 条，
    // 不合并、不截断、兄弟索引不移位。
    await longPress(page, 'm8#5');
    await clickMenuAction(page, 'delete');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm8');
        return !!msg && Array.isArray(msg.hiddenSegments) && msg.hiddenSegments.includes(5);
      },
      { timeout: 8000 }
    );
    const eightAfterDelete = (await readHistory(page, 'chat_history_bubA')).filter((m) => m && m.mid === 'm8');
    assert.equal(eightAfterDelete.length, 1, '删除单个气泡不应拆分老记录');
    assert.deepEqual(eightAfterDelete[0].hiddenSegments, [5]);
    const storedParts = eightAfterDelete[0].text.split('\n\n');
    assert.equal(storedParts.length, 8, '段删除保留存储原文 8 条');
    assert.deepEqual(storedParts.slice(0, 7), ['一', '二', '三', '四', '五', '六', '七·改'],
      '被删段原文仍在存储中，可恢复');
    assert.match(storedParts[7], /八\n\[中译:八译文\]/);
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('#chatStream .msg[data-bubble-id^="m8#"]')).length === 7,
    null, { timeout: 10000 });
    const rowsAfterDelete8 = await getBubbleRows(page);
    assert.deepEqual(
      rowsAfterDelete8.filter((row) => row.bubbleId.indexOf('m8') === 0).map((row) => row.bubbleId),
      ['m8#0', 'm8#1', 'm8#2', 'm8#3', 'm8#4', 'm8#6', 'm8#7'],
      '可见剩 7 条且兄弟身份不移位'
    );
    results.push('历史 8 条：删除第 6 条为段级隐藏，原文保留可恢复，可见 7 条不合并不截断');

    // 3f-4 重生成：老角色 8 段回复仍落 8 条，更早的用户消息保留。
    mockReplyText = EIGHT.map((s) => s + '。').join('\n\n');
    await longPress(page, 'm8#0');
    await clickMenuAction(page, 'rewrite');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const fresh = history.filter((m) => m && m.role === 'assistant');
        return fresh.length === 8 && !history.some((m) => m && m.mid === 'm8');
      },
      null,
      { timeout: 15000 }
    );
    const afterRegen8 = await readHistory(page, 'chat_history_bubA');
    const fresh8 = afterRegen8.filter((m) => m && m.role === 'assistant');
    assert.equal(fresh8.length, 8, '老角色 8 段重生成必须是 8 条');
    assert.deepEqual(fresh8.map((m) => m.text), EIGHT.map((s) => s + '。'));
    assert.equal(new Set(fresh8.map((m) => m.turnId)).size, 1, '同一轮共享 turnId');
    assert.ok(afterRegen8.some((m) => m && m.mid === 'm_u8'), '更早用户消息保留');
    results.push('历史 8 条：重生成后老角色仍落 8 条，未被 5 条上限合并');

    // ================= 4. 新记录：编辑 / 删除 / 重生成 =================
    const splitHistory = JSON.stringify([
      { role: 'user', text: '开始', time: 2000, mid: 'm_u2' },
      { role: 'assistant', text: '新气泡一', time: 2001, mid: 'm_n1', turnId: 'turn-new', bubbleIndex: 0, bubbleCount: 3 },
      { role: 'assistant', text: '新气泡二', time: 2002, mid: 'm_n2', turnId: 'turn-new', bubbleIndex: 1, bubbleCount: 3 },
      { role: 'assistant', text: '新气泡三', time: 2003, mid: 'm_n3', turnId: 'turn-new', bubbleIndex: 2, bubbleCount: 3 },
      { role: 'user', text: '再问', time: 2010, mid: 'm_u3' },
      { role: 'assistant', text: '第二轮回复', time: 2011, mid: 'm_n4', turnId: 'turn-two', bubbleIndex: 0, bubbleCount: 1 }
    ]);
    await setSeed(page, {
      ai_custom_characters: rolesWith('auto'),
      api_settings: API_SETTINGS,
      chat_history_bubA: splitHistory
    });
    await gotoChat(page, origin);
    await waitForRows(page, 6);
    mockReplyText = '重写一。\n\n重写二。';

    const splitRows = await getBubbleRows(page);
    assert.deepEqual(splitRows.map((row) => row.bubbleId), ['m_u2', 'm_n1', 'm_n2', 'm_n3', 'm_u3', 'm_n4']);
    results.push('新记录每个气泡一条消息、独立 mid，身份即消息身份');

    // 4a. 编辑第二个气泡。
    await longPress(page, 'm_n2');
    await clickMenuAction(page, 'edit');
    await page.locator('#r12EditText').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.inputValue('#r12EditText'), '新气泡二');
    await page.fill('#r12EditText', '新气泡二·已编辑');
    await page.locator('#r12Commit').click();
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        return history.some((m) => m && m.mid === 'm_n2' && m.text === '新气泡二·已编辑');
      },
      { timeout: 5000 }
    );
    const afterEditHistory = await readHistory(page, 'chat_history_bubA');
    assert.equal(afterEditHistory.length, 6, '编辑不应合并或拆分消息');
    assert.deepEqual(
      afterEditHistory.map((m) => m.text),
      ['开始', '新气泡一', '新气泡二·已编辑', '新气泡三', '再问', '第二轮回复']
    );
    results.push('新记录编辑单个气泡不串改其他气泡');

    // 4b. 删除第三个气泡。
    await longPress(page, 'm_n3');
    await clickMenuAction(page, 'delete');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm_n3');
        return !!msg && msg.hiddenInV21 === true &&
          !document.querySelector('#chatStream .msg[data-bubble-id="m_n3"]');
      },
      { timeout: 5000 }
    );
    const afterDeleteHistory = await readHistory(page, 'chat_history_bubA');
    // R21 delete hides the message (raw record kept for recovery); the
    // visible history must lose exactly that bubble.
    assert.deepEqual(
      afterDeleteHistory.filter((m) => !m.hiddenInV21).map((m) => m.text),
      ['开始', '新气泡一', '新气泡二·已编辑', '再问', '第二轮回复']
    );
    results.push('新记录删除单个气泡只移除该气泡，其他气泡与其他轮次保留');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForRows(page, 5);
    assert.deepEqual(
      (await getBubbleRows(page)).map((row) => row.text),
      ['开始', '新气泡一', '新气泡二·已编辑', '再问', '第二轮回复']
    );
    results.push('新记录编辑 / 删除结果刷新后保持');

    // 4d. 翻译第二个气泡：只写入该条消息的 translation，其他气泡不受影响。
    mockTranslation = '新气泡二译文';
    await longPress(page, 'm_n2');
    await clickMenuAction(page, 'translate');
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const msg = history.find((m) => m && m.mid === 'm_n2');
        return !!msg && msg.translation === '新气泡二译文';
      },
      { timeout: 8000 }
    );
    const afterTranslateHistory = await readHistory(page, 'chat_history_bubA');
    assert.deepEqual(
      afterTranslateHistory.filter((m) => !m.hiddenInV21).map((m) => m.text),
      ['开始', '新气泡一', '新气泡二·已编辑', '再问', '第二轮回复']
    );
    assert.equal(afterTranslateHistory.find((m) => m.mid === 'm_n2').translation, '新气泡二译文');
    assert.equal(afterTranslateHistory.find((m) => m.mid === 'm_n1').translation, undefined, '兄弟气泡不应被写入译文');
    await page.waitForFunction(() => {
      const row = document.querySelector('#chatStream .msg[data-bubble-id="m_n2"]');
      const el = row && row.querySelector('.message-translation');
      return el && el.textContent.trim() === '新气泡二译文';
    }, null, { timeout: 10000 });
    const freshTranslationText = await page.evaluate(() => {
      const row = document.querySelector('#chatStream .msg[data-bubble-id="m_n2"]');
      const el = row && row.querySelector('.message-translation');
      return el ? el.textContent.trim() : '';
    });
    assert.equal(freshTranslationText, '新气泡二译文', '译文应挂在目标气泡下');
    results.push('多气泡下翻译单个气泡：新记录只写目标消息，其他气泡不受影响');

    // 4e. 引用第二个气泡：引用栏只带该气泡文本，不串到兄弟气泡。
    await longPress(page, 'm_n2');
    await clickMenuAction(page, 'quote');
    await page.waitForFunction(() =>
      /新气泡二·已编辑/.test(document.getElementById('quoteDraft')?.textContent || ''),
    null, { timeout: 10000 });
    const freshQuoteText = await page.textContent('#quoteDraft');
    assert.match(freshQuoteText, /新气泡二·已编辑/);
    assert.doesNotMatch(freshQuoteText, /新气泡一|新气泡三/);
    results.push('多气泡下引用：新记录只取目标气泡文本，兄弟气泡不串号');

    // 4c. 重生成：走真实菜单 -> 改写 -> 确认重玩，整轮 turn-new 被替换，其他轮次不动。
    await longPress(page, 'm_n1');
    await clickMenuAction(page, 'rewrite');
    // R21 replay has no instruction input; whole-turn replacement is asserted below.
    await page.waitForFunction(
      () => {
        const history = JSON.parse(localStorage.getItem('chat_history_bubA') || '[]');
        const turnNew = history.filter((m) => m && m.turnId === 'turn-new');
        const newTurn = history.filter((m) => m && m.role === 'assistant' && m.turnId !== 'turn-two' && m.text === '重写一。');
        return turnNew.length === 0 && newTurn.length === 1;
      },
      { timeout: 25000 }
    );
    // 落库先于逐条上屏完成，等新气泡真正上屏后再断言 DOM。
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('#chatStream .msg .msg-body')).some((el) => el.textContent.trim() === '重写二。'),
      { timeout: 10000 }
    );
    const regenHistory = await readHistory(page, 'chat_history_bubA');
    assert.equal(regenHistory.some((m) => m && (m.mid === 'm_n1' || m.mid === 'm_n2')), false, '旧轮气泡应全部移除');
    assert.ok(regenHistory.some((m) => m && m.mid === 'm_n4'), '其他轮次不应被误删');
    assert.ok(regenHistory.some((m) => m && m.mid === 'm_u2') && regenHistory.some((m) => m && m.mid === 'm_u3'), '用户消息应保留');
    const regenTurn = regenHistory.filter(
      (m) => m && m.role === 'assistant' && (m.text === '重写一。' || m.text === '重写二。')
    );
    assert.equal(regenTurn.length, 2, 'auto 模式重生成应落库 2 条气泡');
    assert.equal(new Set(regenTurn.map((m) => m.mid)).size, 2);
    assert.equal(new Set(regenTurn.map((m) => m.turnId)).size, 1);
    assert.notEqual(regenTurn[0].turnId, 'turn-new');

    const regenRows = await getBubbleRows(page);
    assert.equal(regenRows.some((row) => row.bubbleId === 'm_n1' || row.bubbleId === 'm_n2'), false);
    assert.ok(regenRows.some((row) => row.text === '重写一。'));
    assert.ok(regenRows.some((row) => row.text === '重写二。'));
    assert.ok(regenRows.some((row) => row.text === '第二轮回复'));
    results.push('多气泡下重生成：整轮替换、其他轮次与用户消息不受影响');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('#chatStream .msg .msg-body'))
        .some((el) => el.textContent.trim() === '重写一。'),
    null, { timeout: 20000 });
    const regenHistoryReload = await readHistory(page, 'chat_history_bubA');
    assert.equal(regenHistoryReload.filter((m) => m && m.turnId === 'turn-new').length, 0);
    assert.ok(regenHistoryReload.some((m) => m && m.mid === 'm_n4'));
    assert.ok((await getBubbleRows(page)).some((row) => row.text === '重写一。'));
    results.push('重生成结果刷新后保持');

    // ================= 5. 375 / 390 / 430 三档页面验证 =================
    const widthHistory = JSON.stringify([
      { role: 'user', text: '宽度检查', time: 3000, mid: 'm_u_w' },
      { role: 'assistant', text: '宽度气泡一\n\n宽度气泡二\n\n宽度气泡三', time: 3001, mid: 'm_w' }
    ]);
    for (const width of [375, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });

      await setSeed(page, {
        ai_custom_characters: rolesWith('auto'),
        chat_history_bubA: widthHistory
      });
      await page.goto(origin + '/chat/chat/chat-settings.html?roleId=bubA', { waitUntil: 'domcontentloaded' });
      await page.locator('#archiveSettingsIndex > summary').click();
    await page.locator('#archiveSettingsIndex .archive-settings-folder > summary').filter({hasText:'NOTIFY'}).click();
    await page.locator('#bubbleModeCard').waitFor({ state: 'visible', timeout: 20000 });

      const settingsLayout = await page.evaluate(() => {
        const card = document.getElementById('bubbleModeCard');
        const opts = Array.from(document.querySelectorAll('#bubbleModeOptions .bubble-mode-opt'));
        const vw = document.documentElement.clientWidth;
        const cardRect = card.getBoundingClientRect();
        const rects = opts.map((el) => {
          const r = el.getBoundingClientRect();
          return { mode: el.dataset.mode, left: r.left, right: r.right, top: r.top, width: r.width, height: r.height };
        });
        return {
          vw,
          cardRight: cardRect.right,
          options: rects,
          sameRow: rects.every((r) => Math.abs(r.top - rects[0].top) < 2)
        };
      });
      assert.equal(settingsLayout.options.length, 3, width + 'px 设置页应有三个选项');
      assert.ok(settingsLayout.options.every((r) => r.width > 0 && r.height > 0), width + 'px 三个选项均应可见');
      assert.ok(settingsLayout.sameRow, width + 'px 三个选项应排在同一行');
      assert.ok(settingsLayout.cardRight <= settingsLayout.vw + 1, width + 'px 设置卡片不应横向溢出');
      assert.ok(Math.max(...settingsLayout.options.map((r) => r.right)) <= settingsLayout.vw + 1, width + 'px 选项不应横向溢出');

      await gotoChat(page, origin);
      await waitForRows(page, 4);
      const chatLayout = await page.evaluate(() => {
        const box = document.getElementById('chatStream');
        const vw = document.documentElement.clientWidth;
        const bubbles = Array.from(box.querySelectorAll('.msg[data-archive-message] .msg-body'));
        const bad = bubbles.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > vw + 1 || r.left < -1);
        });
        return {
          vw,
          bubbles: bubbles.length,
          bad: bad.length,
          overflowX: box.scrollWidth - box.clientWidth
        };
      });
      assert.ok(chatLayout.bubbles >= 4, width + 'px 聊天页应渲染多气泡');
      assert.equal(chatLayout.bad, 0, width + 'px 气泡不应横向溢出屏幕');
      assert.ok(chatLayout.overflowX <= 1, width + 'px 聊天区域不应横向滚动');

      results.push(`${width}px：设置页三选项同排可见、聊天 3 气泡不横向溢出`);
    }

    await page.setViewportSize({ width: 390, height: 844 });
  } catch (error) {
    for (const issue of pageIssues.slice(-12)) console.error(issue);
    throw error;
  } finally {
    await context.close();
    await browser.close();
    await new Promise((done) => server.close(done));
  }

  results.forEach((line) => console.log('PASS -', line));
  if (pageIssues.length) {
    console.log('WARN - 页面错误日志（可能与本次改动无关，未作为失败条件）：');
    pageIssues.slice(0, 12).forEach((line) => console.log('  ' + line));
  }
  console.log('ALL PASS:', results.length);
}

main().catch((err) => {
  console.error('FAIL:', err && err.stack ? err.stack : err);
  process.exit(1);
});
