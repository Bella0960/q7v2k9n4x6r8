// 第四轮补充专项：背景图片点击更换与持久化（R21 页面内）
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const server = await startPwaBuiltServer({ root: 'dist' });
const base = server.origin + '/';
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
  await page.goto(base + 'chat/v21/r21.html?id=A');
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  if (!(await page.locator('#p-home.active').count())) await page.evaluate(() => window.changeRoute('home'));
  await page.locator('#p-home.active').waitFor({ timeout: 8000 });
  await page.locator('#homeCover').waitFor();

  // 1. 点击首页封面 → 中置浮层（更换背景 / 恢复默认 / 取消）
  await page.locator('#homeCover').click();
  await page.locator('#overlay.active').waitFor();
  const overlayText = await page.locator('#overlayContent').innerText();
  assert.match(overlayText, /更换背景/);
  assert.match(overlayText, /恢复默认/);
  assert.match(overlayText, /CANCEL/);

  // 2. 取消不改动背景
  await page.locator('#overlayContent button.close').click();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#homeCover').evaluate(e => e.style.backgroundImage), '');

  // 3. 更换背景 → 选图 → 预览 → 保存
  await page.locator('#homeCover').click();
  await page.locator('#overlay.active').waitFor();
  await page.setInputFiles('#r4BgFile', { name: 'bg.png', mimeType: 'image/png', buffer: PNG });
  await page.locator('#r4BgPreview').waitFor();
  await page.locator('#overlayContent button.primary').click();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => /data:image\//.test(document.getElementById('homeCover').style.backgroundImage));
  const stored = await page.evaluate(() => window.MAOMAOWallpaperStore.getByKey('home_cover_bg'));
  assert.match(String(stored), /^data:image\//);

  // 4. 刷新后恢复
  await page.reload();
  await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
  if (!(await page.locator('#p-home.active').count())) await page.evaluate(() => window.changeRoute('home'));
  await page.locator('#p-home.active').waitFor({ timeout: 8000 });
  await page.waitForFunction(() => /data:image\//.test(document.getElementById('homeCover').style.backgroundImage));

  // 5. 恢复默认
  await page.locator('#homeCover').click();
  await page.locator('#overlay.active').waitFor();
  await page.locator('#overlayContent .setting-row', { hasText: '恢复默认' }).click();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !/data:image\//.test(document.getElementById('homeCover').style.backgroundImage));
  assert.ok(!(await page.evaluate(() => window.MAOMAOWallpaperStore.getByKey('home_cover_bg'))), 'restore default clears stored image');
  assert.deepEqual(errors, []);
  console.log('PASS R4 background picker @ 390px');
} finally {
  await browser?.close();
  await server.close();
}