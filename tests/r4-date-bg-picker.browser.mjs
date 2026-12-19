// 第四轮补充专项：赴约独立页背景点击更换（复用 date_writing_opts.bgImage / --story-bg-image）
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '测试角色', persona: 'A persona' }]));
    localStorage.setItem('phone_current_contact', 'A');
    localStorage.setItem('myProfile', JSON.stringify({ nickname: 'test' }));
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'local-test-only', model: 'mock' }));
  });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.origin + '/chat/date/date.html?id=A');
  await page.locator('#story').waitFor({ timeout: 15000 });
  const openBlank = () => page.evaluate(() => document.getElementById('story').click());
  const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--story-bg-image').trim());
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('date_writing_opts') || '{}').bgImage || '');

  // 1. 点击背景空白区域 → 中置浮层（更换背景 / 恢复默认 / 取消）
  await openBlank();
  await page.locator('#r4DateBgOverlay').waitFor({ state: 'visible' });
  const txt = await page.locator('#r4DateBgOverlay').innerText();
  for (const k of ['更换背景', '恢复默认', '取消']) assert.ok(txt.includes(k), 'overlay has ' + k);
  assert.ok((await page.locator('#r4DateBgOverlay button').count()) === 4, '3 menu buttons + hidden confirm');

  // 2. 选图 → 预览 → 取消：不落盘
  await page.evaluate(() => { window.__r4DateBgPickPending = true; });
  await page.setInputFiles('#bgImageFile', { name: 'bg.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => /data:image\//.test(document.getElementById('r4DateBgPreview').style.backgroundImage));
  assert.equal(await stored(), '', 'cancel must not persist');
  await page.locator('#r4DateBgOverlay button', { hasText: '取消' }).click();
  await page.locator('#r4DateBgOverlay').waitFor({ state: 'hidden' });
  assert.equal(await stored(), '');
  assert.ok(!/data:image\//.test(await bg()));

  // 3. 更换背景 → 确认保存 → 生效
  await openBlank();
  await page.locator('#r4DateBgOverlay').waitFor({ state: 'visible' });
  await page.evaluate(() => { window.__r4DateBgPickPending = true; });
  await page.setInputFiles('#bgImageFile', { name: 'bg.png', mimeType: 'image/png', buffer: PNG });
  await page.locator('#r4DateBgOverlay button', { hasText: '确认保存' }).click();
  await page.locator('#r4DateBgOverlay').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => /data:image\//.test(getComputedStyle(document.documentElement).getPropertyValue('--story-bg-image')));
  assert.match(await stored(), /^data:image\//);

  // 4. 刷新后恢复
  await page.reload();
  await page.locator('#story').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => /data:image\//.test(getComputedStyle(document.documentElement).getPropertyValue('--story-bg-image')));

  // 5. 恢复默认
  await openBlank();
  await page.locator('#r4DateBgOverlay').waitFor({ state: 'visible' });
  await page.locator('#r4DateBgOverlay button', { hasText: '恢复默认' }).click();
  await page.locator('#r4DateBgOverlay').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !/data:image\//.test(getComputedStyle(document.documentElement).getPropertyValue('--story-bg-image')));
  assert.equal(await stored(), '');
  assert.deepEqual(errors, []);
  console.log('PASS R4 date bg picker @ 390px');
} finally {
  await browser?.close();
  await server.close();
}
