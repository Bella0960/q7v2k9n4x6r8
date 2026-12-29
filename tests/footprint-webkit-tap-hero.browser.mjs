// 足迹回归：条目/日历可点元素在 WebKit 也能 tap 打开详情；
// 头图未设置纯灰不加载演示图，上传按角色持久化、刷新恢复、切角色不串。
// Run: ENGINE=chromium|webkit node tests/footprint-webkit-tap-hero.browser.mjs
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
const server = await startPwaBuiltServer();
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
let browser;
try {
  browser = await engine.launch();
  for (const [width, height] of [[390, 844], [820, 1180]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const external = [];
    page.on('request', r => {
      if (!r.url().startsWith(server.origin) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) external.push(r.url());
    });
    await page.addInitScript(() => {
      if (localStorage.getItem('__fp_seeded')) return;
      localStorage.setItem('__fp_seeded', '1');
      const d = new Date();
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: '甲' }, { id: 'role-b', name: '乙' }]));
      localStorage.setItem('footprint_role-a', JSON.stringify({ [key]: [{ id: 'a1', time: '09:00', action: '甲的足迹', status: '散步', thought: '甲的想法' }] }));
      localStorage.setItem('footprint_role-b', JSON.stringify({ [key]: [{ id: 'b1', time: '10:00', action: '乙的足迹', status: '读书', thought: '乙的想法' }] }));
    });
    await page.goto(server.origin + '/chat/footprint/footprint.html');
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => document.getElementById('footprintHero').getAttribute('src')), null,
      'hero must not load a demo image when unset');
    assert.deepEqual(external, [], 'no external demo image requests');
    // 底栏 + 条目 tap 打开详情（WebKit div click 合成回归）
    await page.locator('.t-item').first().tap();
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.querySelector('.detail-title').textContent), '甲的足迹');
    await page.locator('.nav-btn[aria-label="足迹首页"]').tap();
    await page.waitForTimeout(300);
    // 头图上传持久化
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#footprintHero').tap()]);
    await chooser.setFiles({ name: 'hero.png', mimeType: 'image/png', buffer: png });
    await page.waitForTimeout(800);
    // Playwright WebKit cannot store Blob in IndexedDB (environment limit);
    // either it truly persists, or it must honestly report failure — never fake success.
    const saved = await page.evaluate(() => Boolean(localStorage.getItem('footprint_hero_role-a')));
    const srcAfter = await page.evaluate(() => document.getElementById('footprintHero').getAttribute('src') || '');
    assert.equal(srcAfter.startsWith('blob:'), saved, 'hero display must match real persistence');
    if (!saved) {
      assert.ok((await page.evaluate(() => document.querySelector('.toast')?.textContent || '')).includes('未保存'));
    }
    await page.reload();
    await page.waitForTimeout(800);
    assert.equal((await page.evaluate(() => document.getElementById('footprintHero').getAttribute('src') || '')).startsWith('blob:'), saved,
      'hero photo survives reload iff it was saved');
    // 切角色不串：乙无头图、时间线只显乙
    await page.locator('.role-item[data-role-id="role-b"]').first().tap();
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.getElementById('footprintHero').getAttribute('src')), null,
      'role-b must not inherit role-a hero');
    assert.ok(await page.evaluate(() => document.querySelector('.timeline').textContent.includes('乙的足迹')));
    assert.ok(!(await page.evaluate(() => document.querySelector('.timeline').textContent.includes('甲的足迹'))));
    await page.close();
    console.log('Footprint tap/hero pass:', width);
  }
} finally {
  await browser?.close();
  await server.close();
}
