// 第六轮 P0-03：赴约页普通点击背景不再弹出壁纸选择器；保留原侧栏背景入口和正式持久化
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
  const bg = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--story-bg-image').trim());
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('date_writing_opts') || '{}').bgImage || '');

  // 1. 连续点击赴约背景空白/背景区域，不得弹出任何更换壁纸界面
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => {
      const story = document.getElementById('story');
      story.click();
      const pageEl = document.querySelector('.page.sys-root');
      if (pageEl) pageEl.click();
      const sceneBg = document.getElementById('sceneBg');
      if (sceneBg) sceneBg.click();
    });
  }
  assert.equal(await page.locator('#r4DateBgOverlay').count(), 0, 'R4 背景点击浮层必须移除');
  assert.equal(await page.evaluate(() => !!document.querySelector('#r4DateBgPreview')), false);
  assert.equal(await stored(), '');

  // 2. 原侧栏背景入口仍可更换并直接持久化
  await page.evaluate(() => window.__dateSetDrawer(true));
  await page.locator('#drawer.drawer-open, .drawer-open').first().waitFor({ timeout: 5000 });
  await page.locator('#bgImageFile').setInputFiles({ name: 'bg.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => /data:image\//.test(JSON.parse(localStorage.getItem('date_writing_opts') || '{}').bgImage || ''));
  await page.waitForFunction(() => /data:image\//.test(getComputedStyle(document.documentElement).getPropertyValue('--story-bg-image')));
  assert.match(await stored(), /^data:image\//);

  // 3. 刷新后恢复
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#story').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => /data:image\//.test(getComputedStyle(document.documentElement).getPropertyValue('--story-bg-image')));

  // 4. 原侧栏恢复默认仍可用
  await page.evaluate(() => {
    window.__dateSetDrawer(true);
    const bg = document.getElementById('drawerBackground');
    const img = document.getElementById('bgImageGroup');
    if (bg) bg.open = true;
    if (img) img.open = true;
  });
  await page.evaluate(() => document.getElementById('bgClearBtn').click());
  await page.waitForFunction(() => !/data:image\//.test(getComputedStyle(document.documentElement).getPropertyValue('--story-bg-image')));
  assert.equal(await stored(), '');
  assert.deepEqual(errors, []);
  console.log('PASS R6 date background no click popup + original drawer entry');
} finally {
  await browser?.close();
  await server.close();
}
