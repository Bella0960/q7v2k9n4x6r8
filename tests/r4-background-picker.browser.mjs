// 第六轮 P0-01：聊天首页封面使用原稿简洁背景选择浮层（BACKGROUND / SELECT 01–03）+ 正式持久化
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
  await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#homeCover').waitFor({ timeout: 15000 });

  // 1. 点击首页封面 → 原稿简洁浮层（BACKGROUND / SELECT 01–03 / 三张预设 / 选择本地图片 / CLOSE）
  await page.locator('.homebanner').click();
  await page.locator('#overlay.active').waitFor();
  const overlayText = await page.locator('#overlayContent').innerText();
  assert.match(overlayText, /BACKGROUND/);
  assert.match(overlayText, /SELECT 01–03/);
  assert.match(overlayText, /选择本地图片/);
  assert.match(overlayText, /CLOSE/);
  assert.equal(await page.locator('#overlayContent .cover-opt').count(), 3);
  for (const bad of ['SELECT ARCHIVE IMAGE', '更换背景', '恢复默认', 'r4BgPreview', 'r4BgGrid', 'SAVE']) {
    assert.equal(overlayText.includes(bad), false, '简洁选择器不应出现 ' + bad);
  }
  assert.equal(await page.locator('#overlayContent #r4BgFile').count(), 0);

  // 2. 关闭不修改当前封面 / 不落盘
  const beforeClose = await page.locator('#homeCover').evaluate(e => e.style.backgroundImage);
  await page.locator('#overlayContent button.close').click();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => localStorage.getItem('chat_list_cover_v1')), null);
  assert.equal(await page.locator('#homeCover').evaluate(e => e.style.backgroundImage), beforeClose);

  // 3. 选择预设 → 立即更新并持久化到正式 chat_list_cover_v1
  await page.locator('.homebanner').click();
  await page.locator('#overlay.active').waitFor();
  await page.locator('#overlayContent .cover-opt[data-k="forest"]').click();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => localStorage.getItem('chat_list_cover_v1')), 'forest');
  assert.match(await page.locator('#homeCover').evaluate(e => e.style.backgroundImage), /--forest/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#homeCover').waitFor({ timeout: 15000 });
  assert.match(await page.locator('#homeCover').evaluate(e => e.style.backgroundImage), /--forest/);

  // 4. 选择本地图片 → 保存 → 刷新保持
  await page.locator('.homebanner').click();
  await page.locator('#overlay.active').waitFor();
  await page.setInputFiles('#coverFile', { name: 'bg.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => /data:image\//.test(document.getElementById('homeCover').style.backgroundImage));
  const saved = await page.evaluate(() => localStorage.getItem('chat_list_cover_v1') || '');
  assert.match(saved, /^data:image\//);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#homeCover').waitFor({ timeout: 15000 });
  await page.waitForFunction((prefix) => (document.getElementById('homeCover').style.backgroundImage || '').includes(prefix), saved.slice(0, 80));

  // 5. 只有首页顶部封面区域触发入口：点击首页非封面区域不弹出选择器
  const box = await page.locator('#conversationList').boundingBox();
  if (box) await page.mouse.click(box.x + 8, box.y + Math.min(30, box.height - 4));
  await page.waitForTimeout(120);
  assert.equal(await page.locator('#overlay.active').count(), 0, '非封面区域不得触发背景选择器');
  assert.deepEqual(errors, []);
  console.log('PASS R6 home simple cover picker @ 390px');
} finally {
  await browser?.close();
  await server.close();
}
