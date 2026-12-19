// 第五轮第八批：R21 原稿 #p-wallpaper 背景选择器（wp-grid / wallpaper-preview）正式存储与角色隔离回归
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await context.route('**/api/accounts/me', r => r.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  await context.addInitScript(() => {
    if (localStorage.getItem('__r5_wp_seed')) return;
    localStorage.setItem('__r5_wp_seed', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '角色A', persona: 'A' }, { id: 'B', name: '角色B', persona: 'B' }]));
    localStorage.setItem('myProfile', JSON.stringify({ nickname: '本人' }));
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'k', model: 'm' }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  async function openChat(id) {
    await page.goto(server.origin + `/chat/v21/r21.html?id=${id}&type=role`, { waitUntil: 'domcontentloaded' });
    await page.locator('#p-home.active, #p-chat.active').first().waitFor({ timeout: 15000 });
    const active = await page.locator('#p-chat.active').count();
    if (!active) {
      await page.evaluate((cid) => { try { window.openChat(cid); } catch (_) {} }, id);
      await page.locator('#p-chat.active').waitFor({ timeout: 8000 });
    }
    await page.waitForTimeout(400);
  }
  async function openWallpaperPage() {
    await page.evaluate(() => window.go('chatSettings'));
    await page.locator('#p-chatSettings.active').waitFor({ timeout: 5000 });
    await page.evaluate(() => document.querySelector('#p-chatSettings button[onclick*="wallpaper"]')?.click());
    await page.locator('#p-wallpaper.active').waitFor({ timeout: 5000 });
    await page.waitForTimeout(350);
  }
  async function saveWallpaperPage() {
    await page.locator('#p-wallpaper button', { hasText: '[ SAVE ]' }).tap();
    await page.waitForFunction(() => !document.querySelector('#p-wallpaper')?.classList.contains('active'), null, { timeout: 5000 });
    await page.waitForTimeout(400);
  }
  async function readStored(id) {
    return page.evaluate(async (cid) => {
      const key = 'chat_bg_' + cid;
      if (typeof window.v21R4LoadBgValue === 'function') return (await window.v21R4LoadBgValue(key)) || '';
      return localStorage.getItem('r4bg_' + key) || '';
    }, id);
  }
  const bg = () => page.evaluate(() => document.getElementById('p-chat').style.backgroundImage || '');

  await openChat('A');
  await openWallpaperPage();
  assert.equal(await page.locator('#p-wallpaper #wpGrid .photo').count(), 3, '原稿三张默认背景缩略图');
  assert.equal(await page.locator('#p-wallpaper #wpGrid .plus-tile').count(), 1, '原稿本地图片入口');
  assert.equal(await page.locator('#p-wallpaper #wpGrid #r3WallpaperNone').count(), 1, '原稿恢复默认入口');
  assert.equal(await page.locator('#p-wallpaper .wallpaper-preview').count(), 1, '原稿 wallpaper-preview 预览');
  await page.locator('#p-wallpaper #wpGrid .photo').nth(1).tap();
  assert.match(await page.locator('#wpPreview .mono').innerText(), /02/);
  assert.equal(await page.locator('#p-wallpaper #wpGrid .photo.selected').count(), 1);
  await saveWallpaperPage();
  assert.match(await readStored('A'), /r21-forest\.jpg$/);
  assert.match(await bg(), /r21-forest\.jpg/);
  const toastText = (await page.locator('.toast').allInnerTexts()).join(' ');
  assert.equal(/样机/.test(toastText), false, '正式路径不得出现样机提示');

  // 刷新后原稿页面选中态与聊天背景恢复
  await openChat('A');
  assert.match(await bg(), /r21-forest\.jpg/);
  await openWallpaperPage();
  assert.equal(await page.locator('#p-wallpaper #wpGrid .photo').nth(1).evaluate(el => el.classList.contains('selected')), true, '刷新后预设选中态恢复');
  assert.match(await page.locator('#wpPreview .mono').innerText(), /02/);

  // 本地图片入口（plus-tile）预览、保存、刷新恢复
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#p-wallpaper #wpGrid .plus-tile').tap()
  ]);
  await chooser.setFiles({ name: 'wallpaper.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => (document.getElementById('wpPreview')?.style.backgroundImage || '').includes('blob:'), null, { timeout: 5000 });
  assert.match(await page.locator('#wpPreview .mono').innerText(), /04/);
  assert.equal(await page.locator('#p-wallpaper #wpGrid .plus-tile').evaluate(el => el.classList.contains('selected')), true);
  await saveWallpaperPage();
  assert.match(await readStored('A'), /^data:image\//);
  assert.match(await bg(), /url\("data:image\//);
  await openChat('A');
  assert.match(await bg(), /url\("data:image\//);
  await openWallpaperPage();
  assert.equal(await page.locator('#p-wallpaper #wpGrid .plus-tile').evaluate(el => el.classList.contains('selected')), true, '刷新后本地图片态恢复');
  assert.match(await page.locator('#wpPreview .mono').innerText(), /04/);

  // 角色隔离：B 不继承 A 的背景
  await openChat('B');
  assert.equal((await bg()).includes('data:image'), false, '角色B不得串用角色A背景');
  assert.equal(await readStored('B'), '');
  await openWallpaperPage();
  assert.equal(await page.locator('#p-wallpaper #wpGrid #r3WallpaperNone').evaluate(el => el.classList.contains('selected')), true, '无背景时恢复默认项选中');
  await page.locator('#p-wallpaper [data-back], #p-wallpaper .nav button').first().tap();
  await page.waitForTimeout(300);

  // A 恢复默认背景
  await openChat('A');
  await openWallpaperPage();
  await page.locator('#p-wallpaper #r3WallpaperNone').tap();
  await saveWallpaperPage();
  assert.equal(await readStored('A'), '');
  assert.equal(await bg(), '');
  await openChat('A');
  assert.equal(await bg(), '', '恢复默认后刷新仍为默认背景');
  // 原稿通过点击普通预设保存后再次恢复默认，不残留旧背景
  await openWallpaperPage();
  await page.locator('#p-wallpaper #wpGrid .photo').nth(0).tap();
  await saveWallpaperPage();
  assert.match(await bg(), /r21-snow\.jpg/);
  await openWallpaperPage();
  await page.locator('#p-wallpaper #r3WallpaperNone').tap();
  await saveWallpaperPage();
  assert.equal(await bg(), '');
  assert.deepEqual(errors, []);
  console.log('PASS R5 background wallpaper formal store/isolation');
} finally {
  await browser?.close();
  await server.close();
}
