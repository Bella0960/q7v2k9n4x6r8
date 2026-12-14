/* 第五阶段 · 聊天发送与持久化实测（04）
 *
 * 在 chat-detail.html 输入一条消息 → 发送 → 读气泡 → 刷新 → 再读
 * 只验证本地链路（无云端后端），用于证明设置改动没有破坏聊天主路径。
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4179';
const OUT = path.resolve('visual-proof/_inc16-proof');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message || e)));

await page.goto(`${BASE}/chat/chat/chat-detail.html`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);

const structure = await page.evaluate(() => {
  const editable = document.querySelector('[contenteditable="true"], textarea, input[type="text"]');
  const sendBtn = [...document.querySelectorAll('button, [role="button"]')]
    .find((b) => /send|发送/i.test((b.innerText || '') + (b.getAttribute('aria-label') || '')));
  return {
    editableTag: editable ? editable.tagName : null,
    editableId: editable ? (editable.id || '') : '',
    sendText: sendBtn ? (sendBtn.innerText || '').trim() : null,
    bubbleCount: document.querySelectorAll('[class*="bubble"], [class*="message"], .msg').length,
  };
});

const TEXT = '第五阶段核验消息 ' + Date.now().toString().slice(-5);
let sent = false;
let sentVia = '';

if (structure.editableTag) {
  const sel = structure.editableId ? '#' + structure.editableId
    : (structure.editableTag === 'TEXTAREA' ? 'textarea' : '[contenteditable="true"], input[type="text"]');
  const box = page.locator(sel).first();
  await box.click();
  if (structure.editableTag === 'DIV' || structure.editableTag === 'P') {
    await box.type(TEXT, { delay: 12 });
  } else {
    await box.fill(TEXT);
  }
  // 优先点发送按钮，其次回车
  const clicked = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button, [role="button"]')]
      .find((b) => /send|发送/i.test((b.innerText || '') + (b.getAttribute('aria-label') || '')));
    if (!btn) return false;
    btn.click();
    return true;
  });
  if (!clicked) await box.press('Enter');
  sentVia = clicked ? 'button' : 'enter';
  await page.waitForTimeout(1200);
  sent = await page.evaluate((t) => document.body.innerText.includes(t), TEXT);
}

const afterSend = await page.evaluate(() => ({
  bubbles: document.querySelectorAll('[class*="bubble"], [class*="message"], .msg').length,
  storageKeys: Object.keys(localStorage).filter((k) => /chat|message|history/i.test(k)).slice(0, 8),
  indexedDb: typeof indexedDB !== 'undefined',
}));

await page.screenshot({ path: path.join(OUT, 'chat-sent.png') });

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1600);
const persisted = await page.evaluate((t) => document.body.innerText.includes(t), TEXT);
await page.screenshot({ path: path.join(OUT, 'chat-after-reload.png') });

await browser.close();

const report = {
  checkedAt: new Date().toISOString(),
  structure,
  text: TEXT,
  sentVia,
  sent,
  afterSend,
  persisted,
  pageErrors: errors,
  verdict: sent && persisted && errors.length === 0 ? 'PASS' : (sent ? 'PARTIAL' : 'NOT VERIFIED'),
};
fs.writeFileSync(path.join(OUT, 'chat-send-report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report, null, 2));