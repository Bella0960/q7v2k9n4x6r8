/**
 * R50-B1 聊天主链端到端联测（真实 Chromium，单聊链路一次串起）：
 *  S1 发送 → 流式分段 → 原子落库 → 刷新稳定（mid 唯一、无重复气泡）。
 *  S2 首轮流中断（EOF 无 [DONE]）：不伪装成功——保留已收到内容 + system_error 提示，
 *     用户消息不残留失败标记（有部分内容时）；输入收敛可再次操作。
 *  S3 失败后重试恢复：重生成成功 → 整轮替换一次、无重复、mid 唯一。
 *  S4 迟到响应防护（页面级）：流进行中刷新 = 客户端中止 → 用户消息保留、
 *     无幽灵助手消息；刷新后可立即重新发送成功（无锁残留）。
 *
 * 深层中止/迟到数据丢弃契约由 phone-request.round22（单元）与
 * chat-atomic-multipage（浏览器级账号隔离 + 中断检查点恢复）覆盖；
 * 本文件验证真实页面把发送入口、流式终态、原子写入、失败恢复、去重串成一条链。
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

const ROLE = { id: 'e2echain', name: '链路测试角色', avatar: '', persona: '测试角色。', replyBubbleMode: 'auto', createdAt: 1 };
const MOCK_BASE = 'https://mock-e2echain.test/v1';
const API_SETTINGS = JSON.stringify({ apiKey: 'test-key', baseUrl: MOCK_BASE, model: 'test-model' });

function sseChunks(texts, opts) {
  const delay = (opts && opts.delay) || 0;
  const frames = texts.map((t) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: t } }] }) + '\n\n');
  const done = (opts && opts.noDone) ? '' : 'data: [DONE]\n\n';
  if (!delay) return frames.join('') + done;
  // 慢速滴流：每帧间隔 delay 毫秒，用 ReadableStream 载荷表达
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      let i = 0;
      const push = () => {
        if (i < frames.length) {
          controller.enqueue(encoder.encode(frames[i]));
          i += 1;
          setTimeout(push, delay);
        } else if (done) {
          controller.enqueue(encoder.encode(done));
          controller.close();
        } else {
          controller.close();
        }
      };
      push();
    }
  });
  return body;
}

const server = await startServer();
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await (await import('playwright')).chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const pageIssues = [];
page.on('pageerror', (err) => pageIssues.push('pageerror: ' + (err && err.message)));

// 可控 mock：full=正常分段流；partialEOF=两段后无 [DONE] 截断；slow=慢速滴流（noDone 可选）
let mode = 'full';
await page.route(MOCK_BASE + '/**', async (route) => {
  const req = route.request();
  if (req.method() === 'OPTIONS') {
    return route.fulfill({
      status: 204,
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
    });
  }
  if (req.url().indexOf('/chat/completions') !== -1) {
    if (mode === 'partialEOF') {
      return route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
        body: sseChunks(['部分内容甲。', '部分内容乙。'], { noDone: true })
      });
    }
    if (mode === 'slow') {
      return route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
        body: sseChunks(['慢流', '后续', '片段'], { delay: 250 })
      });
    }
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
      body: sseChunks(['回复甲段。\n\n', '回复乙段。'])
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
  return page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_e2echain') || '[]'));
}

async function sendText(text) {
  await page.fill('#chat-input', text);
  await page.press('#chat-input', 'Enter');
}

async function waitIdle() {
  // 发送完成后输入框应已清空（空输入时发送按钮按设计处于 disabled，不作为收敛条件）。
  await page.waitForFunction(() => {
    const input = document.querySelector('#chat-input');
    return input && input.value === '';
  }, null, { timeout: 15000, polling: 100 });
  await page.waitForTimeout(300);
}

async function waitAssistantCount(min) {
  await page.waitForFunction((minN) => {
    const history = JSON.parse(localStorage.getItem('chat_history_e2echain') || '[]');
    const assistants = history.filter((m) => m && m.role === 'assistant');
    if (assistants.length < minN) return false;
    const lastMid = assistants[assistants.length - 1].mid;
    return !!document.querySelector('#chat-messages .msg-row[data-mid="' + lastMid + '"]');
  }, min, { timeout: 15000, polling: 80 });
  await page.waitForTimeout(200);
}

async function waitTurnReplaced() {
  // 失败轮重生成：部分内容气泡被移除，新一轮完整回复追加（含多气泡）。
  await page.waitForFunction(() => {
    const history = JSON.parse(localStorage.getItem('chat_history_e2echain') || '[]');
    const assistants = history.filter((m) => m && m.role === 'assistant');
    const last = assistants[assistants.length - 1];
    if (!last || !last.text || last.text !== '回复乙段。') return false;
    if (history.some((m) => m && m.text && String(m.text).indexOf('部分内容') !== -1)) return false;
    return !!document.querySelector('#chat-messages .msg-row[data-mid="' + last.mid + '"]');
  }, null, { timeout: 15000, polling: 80 });
  await page.waitForTimeout(200);
}

function assertMidsUnique(history, label) {
  const mids = history.map((m) => m && m.mid).filter(Boolean);
  assert.equal(new Set(mids).size, mids.length, label + '：mid 必须全部唯一');
}

async function longPressRewrite(textHint) {
  // system_error 提示行同样带 data-mid；必须按内容定位到目标消息行。
  const row = textHint
    ? page.locator('#chat-messages .msg-row[data-mid]', { hasText: textHint }).last()
    : page.locator('#chat-messages .msg-row[data-mid]').last();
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
  await page.locator('#regenOverlay').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('#regenConfirm').click();
}

try {
  await page.goto(origin + '/chat/chat/chat-detail.html?id=e2echain', { waitUntil: 'domcontentloaded' });
  await page.locator('#chat-input').waitFor({ state: 'visible', timeout: 10000 });
  await seed();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#chat-input').waitFor({ state: 'visible', timeout: 10000 });

  // ============ S1：发送 → 流式 → 原子落库 → 刷新稳定 ============
  mode = 'full';
  await sendText('链路验证一');
  await waitAssistantCount(2); // 2 气泡（回复甲段。/回复乙段。）
  await waitIdle();

  const h1 = await readHistory();
  assert.equal(h1.filter((m) => m && m.role === 'user' && m.text === '链路验证一').length, 1, 'S1：用户消息恰好一条');
  assert.equal(h1.filter((m) => m && m.role === 'assistant').length, 2, 'S1：助手消息两条（多气泡合同）');
  assert.ok(h1.every((m) => m && m.role !== 'system_error'), 'S1：正常链路不得有失败提示残留');
  assertMidsUnique(h1, 'S1');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#chat-input').waitFor({ state: 'visible', timeout: 10000 });
  const h1r = await readHistory();
  assert.deepEqual(h1r.map((m) => m && [m.role, m.text, m.mid]), h1.map((m) => m && [m.role, m.text, m.mid]), 'S1：刷新后历史逐条一致（无重复恢复、无丢失）');
  results.push('S1 发送→流式→原子落库→刷新稳定：消息一致、mid 唯一、无失败残留');

  // ============ S2：首轮流中断（EOF 无 [DONE]）不伪装成功 ============
  mode = 'partialEOF';
  await sendText('链路验证二');
  // 收敛：流以失败终态结束，输入恢复可用
  await waitIdle();
  await page.waitForTimeout(500);

  const h2 = await readHistory();
  const user2 = h2.filter((m) => m && m.role === 'user' && m.text === '链路验证二');
  assert.equal(user2.length, 1, 'S2：用户消息恰好一条');
  assert.ok(!user2[0].sendFailed, 'S2：已有部分内容时不把用户消息标记为发送失败（保命语义）');
  const partial = h2.filter((m) => m && m.role === 'assistant');
  assert.ok(partial.some((m) => m && m.text && m.text.indexOf('部分内容甲') !== -1), 'S2：已收到的部分内容必须保留，实际：' + partial.map((m) => m && m.text).join('|'));
  assert.ok(h2.some((m) => m && m.role === 'system_error' && m.isError), 'S2：必须有可见失败提示（system_error），不得伪装成功');
  assertMidsUnique(h2, 'S2');
  const domRows2 = await page.locator('#chat-messages .msg-row').count();
  assert.ok(domRows2 >= h2.length, 'S2：DOM 行数不得少于持久化历史（无界面成功但未落库的幽灵消息，DOM=' + domRows2 + ' 历史=' + h2.length + '）');
  results.push('S2 首轮流中断：部分内容保留 + system_error 可见提示、不伪装成功、mid 唯一');

  // ============ S3：失败后重试恢复，整轮替换一次 ============
  mode = 'full';
  const assistantBefore3 = (await readHistory()).filter((m) => m && m.role === 'assistant');
  await longPressRewrite('部分内容甲');
  await waitTurnReplaced();
  await waitIdle();
  await page.waitForTimeout(400);

  const h3 = await readHistory();
  const assistant3 = h3.filter((m) => m && m.role === 'assistant');
  // S2 失败轮留下 1 条部分内容消息；重生成移除它并追加 2 条新气泡。
  assert.equal(assistant3.length, assistantBefore3.length + 1, 'S3：部分内容被移除、新轮恰好追加（多气泡），实际 ' + assistant3.length);
  const newOnes = assistant3.slice(-2);
  assert.ok(newOnes.every((m) => m && m.text && (m.text === '回复甲段。' || m.text === '回复乙段。')), 'S3：新回复来自新请求，旧部分内容被替换：' + newOnes.map((m) => m && m.text).join('|'));
  assert.ok(!h3.some((m) => m && m.role === 'system_error'), 'S3：孤儿失败提示随整轮替换一并清除（R50 修复）');
  assert.ok(!h3.some((m) => m && m.text && String(m.text).indexOf('部分内容') !== -1), 'S3：旧部分内容不得残留');
  assert.equal(h3.filter((m) => m && m.role === 'user').length, 2, 'S3：两轮用户消息各一条，无复制');
  assert.ok(!h3.some((m) => m && m.role === 'user' && m.sendFailed), 'S3：重试成功不得残留 sendFailed 标记');
  assertMidsUnique(h3, 'S3');
  results.push('S3 失败后重试恢复：部分内容与新轮替换一次、孤儿失败提示清除、无重复无残留');

  // ============ S4：流进行中刷新 = 客户端中止，无幽灵消息，可立即重发 ============
  mode = 'slow';
  await sendText('链路验证四');
  await page.waitForTimeout(500); // 慢流进行中
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#chat-input').waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(600); // 等待旧上下文完全死亡、新页面渲染完成

  const h4 = await readHistory();
  const user4 = h4.filter((m) => m && m.role === 'user' && m.text === '链路验证四');
  assert.equal(user4.length, 1, 'S4：中止前用户消息保留且恰好一条');
  const ghost = h4.filter((m) => m && m.role === 'assistant' && m.text && m.text.indexOf('慢流') !== -1);
  assert.equal(ghost.length, 0, 'S4：被中止请求不得留下幽灵助手消息：' + ghost.map((m) => m && m.text).join('|'));
  assertMidsUnique(h4, 'S4');

  // 刷新后立即可重新发送（无发送锁残留），且旧请求无法迟到来覆盖
  mode = 'full';
  await sendText('链路验证四重发');
  await waitAssistantCount(h4.filter((m) => m && m.role === 'assistant').length + 2);
  await waitIdle();
  const h4b = await readHistory();
  assert.ok(h4b.some((m) => m && m.role === 'user' && m.text === '链路验证四重发'), 'S4：刷新后可立即重发');
  assert.equal(h4b.filter((m) => m && m.role === 'user').length, 4, 'S4：四轮用户消息各一条，无复制');
  assert.ok(!h4b.some((m) => m && m.text && m.text.indexOf('慢流') !== -1), 'S4：旧请求内容不得在重发后迟到来袭');
  assertMidsUnique(h4b, 'S4');
  results.push('S4 迟到响应防护：中止无幽灵消息、刷新后立即可重发、旧内容无迟到覆盖');

  assert.deepEqual(pageIssues, [], '页面不得出现未捕获异常：' + pageIssues.join(' | '));
  console.log('ALL PASS: ' + results.length);
  results.forEach((r) => console.log('PASS - ' + r));
  process.exitCode = 0;
} catch (err) {
  console.log('FAIL: ' + (err && err.message));
  try { console.log('history: ' + JSON.stringify(await readHistory(), null, 1).slice(0, 2000)); } catch (e) {}
  console.log('pageIssues: ' + pageIssues.join(' | '));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
