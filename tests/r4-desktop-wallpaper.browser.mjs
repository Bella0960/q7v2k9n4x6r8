// 第四轮补充专项：小手机桌面壁纸点击空白处更换（复用 home_custom_wallpaper / MAOMAOWallpaperStore）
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
  });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(server.origin + '/index.html');
  await page.locator('#homeScreen').waitFor({ timeout: 15000 });
  const openBlank = () => page.evaluate(() => document.querySelector('.home-page').click());

  // 1. 点击桌面空白 → 浮层
  await openBlank();
  await page.locator('#r4DesktopBgOverlay').waitFor({ state: 'visible' });
  const txt = await page.locator('#r4DesktopBgOverlay').innerText();
  for (const k of ['更换背景', '恢复默认', '取消']) assert.ok(txt.includes(k), 'overlay has ' + k);

  // 2. 选图 → 预览 → 取消不落盘
  await page.evaluate(() => window.dispatchEvent(new Event('noop')));
  await page.locator('#r4DesktopBgOverlay button', { hasText: '更换背景' }).click().catch(() => {});
  // 文件选择通过 input 直接注入
  await page.evaluate(() => { var i = document.getElementById('r4DesktopBgFile'); if (i) { window.__r4Noop = 1; } });
  await page.setInputFiles('#r4DesktopBgFile', { name: 'bg.png', mimeType: 'image/png', buffer: PNG }).catch(() => {});
  // 若上一步未命中（按钮触发的系统文件框不可自动化），先将 pickPending 打开再注入
  if (!(await page.locator('#r4DesktopBgOverlay button', { hasText: '确认保存' }).isVisible())) {
    await page.locator('#r4DesktopBgOverlay button', { hasText: '更换背景' }).evaluate(b => b.dispatchEvent(new MouseEvent('click', { bubbles: false })));
    await page.setInputFiles('#r4DesktopBgFile', { name: 'bg.png', mimeType: 'image/png', buffer: PNG });
  }
  await page.waitForFunction(() => /data:image\//.test(document.getElementById('r4DesktopBgPreview').style.backgroundImage));
  await page.locator('#r4DesktopBgOverlay button', { hasText: '取消' }).click();
  await page.locator('#r4DesktopBgOverlay').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-home-wallpaper')), null);

  // 3. 选图 → 确认保存 → 生效 + 持久化
  await openBlank();
  await page.locator('#r4DesktopBgOverlay').waitFor({ state: 'visible' });
  await page.locator('#r4DesktopBgOverlay button', { hasText: '更换背景' }).evaluate(b => b.dispatchEvent(new MouseEvent('click', { bubbles: false })));
  await page.setInputFiles('#r4DesktopBgFile', { name: 'bg.png', mimeType: 'image/png', buffer: PNG });
  await page.locator('#r4DesktopBgOverlay button', { hasText: '确认保存' }).click();
  await page.locator('#r4DesktopBgOverlay').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-home-wallpaper') === 'custom');
  assert.match(await page.evaluate(() => document.documentElement.style.getPropertyValue('--desktop-bg-img')), /data:image\//);
  const saved = await page.evaluate(() => window.MAOMAOWallpaperStore.get());
  assert.match(String(saved), /^data:image\//);

  // 4. 刷新后恢复
  await page.reload();
  await page.locator('#homeScreen').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-home-wallpaper') === 'custom');

  // 5. 恢复默认
  await openBlank();
  await page.locator('#r4DesktopBgOverlay').waitFor({ state: 'visible' });
  await page.locator('#r4DesktopBgOverlay button', { hasText: '恢复默认' }).click();
  await page.locator('#r4DesktopBgOverlay').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.documentElement.getAttribute('data-home-wallpaper') !== 'custom');
  assert.equal(await page.evaluate(() => window.MAOMAOWallpaperStore.get()), '');

  // 6. 点击应用图标不触发浮层
  await page.locator('.app-tile').first().evaluate(el => el.addEventListener('click', e => e.preventDefault(), { once: true }));
  await page.locator('.app-tile').first().click();
  assert.equal(await page.locator('#r4DesktopBgOverlay').isVisible(), false);
  assert.deepEqual(errors, []);
  console.log('PASS R4 desktop wallpaper picker @ 390px');
} finally {
  await browser?.close();
  await server.close();
}
