// 第四轮：红包领取状态持久化（opened 写回 chat_history，刷新后保持，重复点击不重复入账）
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    if (localStorage.getItem('__r4_packet_seeded')) return;
    localStorage.setItem('__r4_packet_seeded', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '测试角色', persona: 'A persona' }]));
    localStorage.setItem('phone_current_contact', 'A');
    localStorage.setItem('myProfile', JSON.stringify({ nickname: 'test' }));
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'local-test-only', model: 'mock' }));
    localStorage.setItem('chat_history_A', JSON.stringify([
      { mid: 'mid_packet_1', role: 'assistant', type: 'packet', amount: 12.5, opened: false, packetStatus: '待领取', text: '大吉大利', time: Date.now() - 5000 }
    ]));
  });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.origin + '/chat/v21/r21.html?id=A');
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  await page.evaluate(() => {
    try { window.MaoV21Chat.open({ id: 'A', name: '测试角色', type: 'role' }); window.MaoV21Chat.refresh(); } catch (_) {}
    try { window.openChat('测试角色', 'role', 'A'); } catch (_) {}
    try { if (!document.querySelector('#p-chat.active')) window.changeRoute('chat'); } catch (_) {}
  });
  await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
  await page.locator('#chatStream .packet').first().waitFor({ timeout: 8000 });
  assert.equal(await page.locator('#chatStream .packet.opened').count(), 0);
  await page.locator('#chatStream .packet').first().click();
  await page.waitForFunction(() => {
    const list = JSON.parse(localStorage.getItem('chat_history_A') || '[]');
    return list.some(m => m && m.mid === 'mid_packet_1' && m.opened === true);
  }, null, { timeout: 8000 });
  const raw1 = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]'));
  assert.equal(raw1.filter(m => m && m.type === 'sys' && /领取/.test(m.text || '')).length, 1, 'one sys note');
  // 重复点击不重复领取/入账
  await page.evaluate(() => { const p = document.querySelector('#chatStream .packet'); if (p) p.click(); });
  await page.waitForTimeout(900);
  const raw2 = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]'));
  assert.equal(raw2.filter(m => m && m.type === 'sys' && /领取/.test(m.text || '')).length, 1, 'repeat click no double claim');
  // 刷新恢复
  await page.reload();
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  await page.evaluate(() => {
    try { window.MaoV21Chat.open({ id: 'A', name: '测试角色', type: 'role' }); window.MaoV21Chat.refresh(); } catch (_) {}
    try { window.openChat('测试角色', 'role', 'A'); } catch (_) {}
    try { if (!document.querySelector('#p-chat.active')) window.changeRoute('chat'); } catch (_) {}
  });
  await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
  await page.waitForFunction(() => document.querySelectorAll('#chatStream .packet.opened').length === 1, null, { timeout: 8000 });
  assert.deepEqual(errors, []);
  console.log('PASS R4 packet opened persistence @ 390px');
} finally {
  await browser?.close();
  await server.close();
}
