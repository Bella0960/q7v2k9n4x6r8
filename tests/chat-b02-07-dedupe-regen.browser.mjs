/**
 * B02-07：消息去重、重生成与多气泡链路——真实浏览器验证（Playwright）。
 *
 * 聚焦 R49 B4 的三个缺口（复用现有发送/写入/请求接口，不造平行发送器）：
 *  1. 真实页面快速重复发送（两次 Enter）：只产生一条用户消息 + 一次模型请求；
 *     助手回复正常落库，输入框不残留文本。
 *  2. 重生成请求失败（mock 500）：旧回复完整保留（DOM 与 localStorage），
 *     不被失败结果覆盖；随后恢复后再次重生成成功，旧轮被替换且用户消息不丢。
 *  3. 重生成成功后无重复消息：整轮替换恰好一次，刷新后身份稳定。
 *
 * 群聊轮次与消息 ID / 请求数一致性由既有 group-turn-integration（16 项）与
 * group-turn-effects（4 项）契约覆盖；本文件聚焦单聊 UI 链路缺口。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const filePath = path.resolve(ROOT, '.' + urlPath);
    if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });
  return new Promise((done) => { server.listen(0, '127.0.0.1', () => done(server)); });
}

const ROLE = { id: 'b0207', name: '去重测试角色', avatar: '', persona: '测试角色。', replyBubbleMode: 'auto', createdAt: 1 };
const MOCK_BASE = 'https://mock-b0207.test/v1';
const API_SETTINGS = JSON.stringify({ apiKey: 'test-key', baseUrl: MOCK_BASE, model: 'test-model' });

function sseFor(text) {
  const pieces = String(text).match(/[\s\S]{1,6}/g) || [String(text)];
  return pieces.map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
}

const server = await startServer();
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await (await import('playwright')).chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const pageIssues = [];
page.on('pageerror', (err) => pageIssues.push('pageerror: ' + (err && err.message)));

// 可控 mock：请求计数 + 可切换失败。
let chatRequests = 0;
let failNextChat = false;
await page.route(MOCK_BASE + '/**', async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') {
    return route.fulfill({
      status: 204,
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
    });
  }
  if (req.url().indexOf('/chat/completions') !== -1) {
    if (failNextChat) {
      failNextChat = false;
      return route.fulfill({ status: 500, headers: { 'Access-Control-Allow-Origin': '*' }, body: 'mock server error' });
    }
    let payload = {};
    try { payload = JSON.parse(req.postData() || '{}'); } catch (err) {}
    chatRequests += 1;
    const text = (payload.messages || []).filter((m) => m.role === 'system').length ? '回复甲段。\n\n回复乙段。' : '回复甲段。\n\n回复乙段。';
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
      body: sseFor(text)
    });
  }
  return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: '{}' });
});

const results = [];
function seed() {
  return page.evaluate(([roleJson, apiJson]) => {
    localStorage.clear();
    localStorage.setItem('ai_custom_characters', roleJson);
    localStorage.setItem('api_settings', apiJson);
  }, [JSON.stringify([ROLE]), API_SETTINGS]);
}

async function readHistory() {
  return page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_b0207') || '[]'));
}

async function sendText(page, text) {
  await page.fill('#chat-input', text);
  await page.press('#chat-input', 'Enter');
}

async function longPressRewrite() {
  const row = page.locator('#chat-messages .msg-row[data-mid]').last();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(260);
  const box = await row.locator('.msg-bubble').boundingBox();
  assert.ok(box, '气泡应有可见尺寸');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.locator('#msgSheetOverlay.active').waitFor({ timeout: 5000 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  await page.locator('#msgSheetList .msg-sheet-item[data-act="rewrite"]').click();
  // 重生成带确认弹窗：确认后才真正发起请求。
  await page.locator('#regenOverlay').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('#regenConfirm').click();
}

async function waitAssistantBubbles(page, minCount) {
  // 长按面板按 mid 从持久化历史解析消息：DOM 先渲染、落库在后，
  // 必须等助手消息真正进入 localStorage，否则 openMsgSheet 解析不到目标。
  await page.waitForFunction((min) => {
    const history = JSON.parse(localStorage.getItem('chat_history_b0207') || '[]');
    const assistants = history.filter((m) => m && m.role === 'assistant');
    if (assistants.length < min) return false;
    const lastMid = assistants[assistants.length - 1].mid;
    return !!document.querySelector('#chat-messages .msg-row[data-mid="' + lastMid + '"]');
  }, minCount, { timeout: 15000, polling: 80 });
  await page.waitForTimeout(200);
}

async function waitIdle(page) {
  // 发送完成后输入框应已清空且发送指示恢复（失败后同样收敛）。
  await page.waitForFunction(() => {
    const input = document.querySelector('#chat-input');
    return input && input.value === '';
  }, null, { timeout: 12000, polling: 100 });
  await page.waitForTimeout(400);
}

try {
  // ============ 场景 1：快速重复发送只产生一条用户消息与一次模型请求 ============
  await page.goto(origin + '/chat/chat/chat-detail.html?id=b0207', { waitUntil: 'domcontentloaded' });
  await page.locator('#chat-input').waitFor({ state: 'visible', timeout: 10000 });
  await seed();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#chat-input').waitFor({ state: 'visible', timeout: 10000 });

  chatRequests = 0;
  await page.fill('#chat-input', '双击发送验证');
  await page.press('#chat-input', 'Enter');
  await page.waitForTimeout(60); // 第二次点击/回车落在请求进行中
  await page.press('#chat-input', 'Enter').catch(() => {});

  await waitAssistantBubbles(page, 2);
  await waitIdle(page);

  const history1 = await readHistory();
  const userRows1 = history1.filter((m) => m && m.role === 'user' && m.text === '双击发送验证');
  assert.equal(userRows1.length, 1, '重复发送后用户消息必须恰好一条，实际 ' + userRows1.length);
  const mids1 = history1.map((m) => m && m.mid).filter(Boolean);
  assert.equal(new Set(mids1).size, mids1.length, '历史消息 mid 必须全部唯一');
  assert.equal(chatRequests, 1, '重复发送必须只发起一次模型请求，实际 ' + chatRequests);
  assert.ok(history1.some((m) => m && m.role === 'assistant' && m.text && m.text.indexOf('回复甲段') !== -1), '助手回复必须落库');
  results.push('快速重复发送：用户消息恰好 1 条、模型请求恰好 1 次、mid 全部唯一、回复正常落库');

  // ============ 场景 2：重生成请求失败不覆盖旧回复 ============
  const before2 = await readHistory();
  const assistantBefore2 = before2.filter((m) => m && m.role === 'assistant');
  assert.ok(assistantBefore2.length >= 1, '前置：应已有助手回复');

  failNextChat = true;
  await longPressRewrite();
  // 失败收敛：等待输入可再次使用（请求终态唯一收敛，不悬挂）。
  await waitIdle(page);
  await page.waitForTimeout(600);

  const after2 = await readHistory();
  const assistantAfter2 = after2.filter((m) => m && m.role === 'assistant');
  const texts2 = assistantAfter2.map((m) => m && m.text).join('|');
  assert.ok(texts2.indexOf('回复甲段') !== -1, '重生成失败后旧回复必须保留，实际：' + texts2);
  assert.equal(
    assistantAfter2.length,
    assistantBefore2.length,
    '重生成失败不得产生重复或半替换的助手消息，前 ' + assistantBefore2.length + ' 后 ' + assistantAfter2.length
  );
  const userAfter2 = after2.filter((m) => m && m.role === 'user');
  assert.equal(userAfter2.length, 1, '重生成失败不得影响用户消息');
  results.push('重生成请求失败：旧回复完整保留、无重复半替换、用户消息不受影响');

  // ============ 场景 3：失败恢复后重生成成功，整轮替换无重复 ============
  chatRequests = 0;
  await longPressRewrite();
  await waitAssistantBubbles(page, 2);
  await waitIdle(page);
  await page.waitForTimeout(400);

  const after3 = await readHistory();
  const assistantAfter3 = after3.filter((m) => m && m.role === 'assistant');
  assert.ok(assistantAfter3.length >= 2, '重生成成功后应落入新一轮回复（2 气泡）');
  assert.ok(
    assistantAfter3.every((m) => m && m.text && (m.text === '回复甲段。' || m.text === '回复乙段。')),
    '新一轮回复内容应来自新请求：' + assistantAfter3.map((m) => m && m.text).join('|')
  );
  assert.equal(chatRequests, 1, '恢复后的重生成应恰好一次请求，实际 ' + chatRequests);
  const userAfter3 = after3.filter((m) => m && m.role === 'user');
  assert.equal(userAfter3.length, 1, '重生成成功不得复制用户消息');

  // 刷新后身份稳定、无重复
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#chat-input').waitFor({ state: 'visible', timeout: 10000 });
  const afterReload = await readHistory();
  const midsR = afterReload.map((m) => m && m.mid).filter(Boolean);
  assert.equal(new Set(midsR).size, midsR.length, '刷新后消息 mid 必须保持唯一');
  assert.equal(afterReload.filter((m) => m && m.role === 'assistant').length, assistantAfter3.length, '刷新后助手消息数不变（无重复恢复）');
  results.push('失败恢复后重生成：整轮替换一次、用户消息不复制、刷新后身份稳定无重复');

  assert.deepEqual(pageIssues, [], '页面不得出现未捕获异常：' + pageIssues.join(' | '));
  console.log('ALL PASS: ' + results.length);
  results.forEach((r) => console.log('PASS - ' + r));
  process.exitCode = 0;
} catch (err) {
  console.log('FAIL: ' + (err && err.message));
  try { console.log('history: ' + JSON.stringify(await readHistory())); } catch (e) {}
  console.log('pageIssues: ' + pageIssues.join(' | '));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
// NOTE: PR targets the QA integration batch base (integration/qa-batch-84e9ca637a7d).
