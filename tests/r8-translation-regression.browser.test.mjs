import assert from 'node:assert/strict';
import { withChatExt } from './helpers/r8-chat-ext.mjs';

await withChatExt({ responses: ['今天我用 iPhone 和 ChatGPT 写完记录了。', 'I finished writing the record today using iPhone and ChatGPT.', 'Hello\n\nBonjour', '此刻是早上好。', '此刻是晚上好。'], defaultTextSnow: false }, async ({ page, requests, send }) => {
  await send('我今天用 iPhone 和 ChatGPT 写东西');
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant' && String(m.text || '').includes('iPhone')));
  await page.waitForTimeout(900);
  let rows = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]'));
  assert.equal(rows.filter(m => m.role === 'assistant').length, 1);
  assert.equal(rows.find(m => m.role === 'assistant').translation, undefined);
  assert.equal(requests.length, 1, 'Chinese reply with Latin brand names must not trigger translation request');
  assert.equal(await page.locator('#chatStream .r13-trans-box').count(), 0);
  assert.equal(await page.locator('.toast').filter({ hasText: '翻译失败' }).count(), 0);
  const autoAttempts = await page.evaluate(() => Object.keys(localStorage).filter(k => /auto.?trans|trans.*attempt/i.test(k)).map(k => localStorage.getItem(k)));
  assert.equal(autoAttempts.some(v => /Hello|iPhone|ChatGPT/.test(String(v))), false);

  // 中文同语言请求仍在调用 provider 前跳过；显式手动翻译允许中文转英文。
  const skipped = await page.evaluate(() => window.MaoV21Chat.translateText("今天我用 iPhone 和 ChatGPT 写完记录了。", "ZH"));
  assert.equal(skipped.skipped, true);
  assert.equal(requests.length, 1);
  assert.equal((await page.evaluate(() => window.MaoV21Chat.translationDiagnostics())).at(-1).code, "SAME_LANGUAGE");
  const idx = await page.evaluate(() => {
    const s = (typeof state !== 'undefined') ? state : window.__MAO_V21_R21_STATE__;
    const list = s.messages[s.contact];
    for (let i = list.length - 1; i >= 0; i--) if (list[i].from === 'them' || list[i].role === 'assistant') return i;
    return -1;
  });
  assert.ok(idx >= 0);
  await page.evaluate(i => window.messageAction(i, 10), idx);
  const english = 'I finished writing the record today using iPhone and ChatGPT.';
  await page.waitForFunction(t => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.translation === t), english);
  assert.equal(requests.length, 2);
  assert.ok(requests[1].body.messages[0].content.includes('English'));
  const diag = await page.evaluate(() => window.MaoV21Chat.translationDiagnostics());
  assert.equal(diag.at(-1).requested, true);
  assert.equal(diag.at(-1).target, 'EN');
  assert.equal(await page.locator('#chatStream .r13-trans-box').count(), 1);

  // 刷新后仍不补发翻译请求
  await page.reload();
  await page.locator('#p-chat.active').waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.chat_history_A || '[]').some(m => m.role === 'assistant'));
  await page.waitForTimeout(600);
  assert.equal(requests.length, 2);
  assert.equal(await page.locator('#chatStream .r13-trans-box').count(), 1);

  // 外语多气泡仍能自动翻译并各自持久化
  await send('说两句外语');
  await page.waitForFunction(() => {
    const list = JSON.parse(localStorage.chat_history_A || '[]').filter(m => m.role === 'assistant');
    return list.some(m => m.text === 'Hello' && m.translation) && list.some(m => m.text === 'Bonjour' && m.translation);
  }, null, { timeout: 15000 });
  rows = await page.evaluate(() => JSON.parse(localStorage.chat_history_A || '[]').filter(m => m.role === 'assistant'));
  assert.equal(rows.find(m => m.text === 'Hello').translation, '此刻是早上好。');
  assert.equal(rows.find(m => m.text === 'Bonjour').translation, '此刻是晚上好。');
  assert.equal(requests.length, 5);
  assert.equal(requests.slice(3).every(r => /翻译引擎/.test(r.raw)), true);
});
