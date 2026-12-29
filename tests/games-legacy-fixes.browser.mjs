// 游戏大厅遗留缺陷回归（去重后）：井字棋重开迟到台词、侦探社重进不重置。
// 密码位数与自制剧本跳转归另一独立候选，不在本批；
// 跟TA聊聊草稿归属见 games-remediation.browser.mjs。
// Run: ENGINE=chromium|webkit node tests/games-legacy-fixes.browser.mjs
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
import { installLifeFixture } from './life-browser-scope.mjs';

const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
const server = await startPwaBuiltServer();
let browser;
try {
  browser = await engine.launch();
  for (const width of [390, 820]) {
    const ctx = await browser.newContext({
      viewport: { width, height: width > 500 ? 1180 : 844 },
      isMobile: true, hasTouch: true, serviceWorkers: 'block',
    });
    await installLifeFixture(ctx);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('ai_custom_characters',
        JSON.stringify([{ id: 'game-role', name: '测试角色', affection: 80 }]));
      // 确定性洗牌：secret 恒为 0123 / 01234
      Math.random = () => 0.999999;
    });
    await page.goto(server.origin + '/games/games.html');
    assert.equal(await page.locator('.game-row').count(), 8, 'lobby entries');

    // 井字棋：迟到 AI 台词不得覆盖重开后的新局台词
    await page.locator('[data-game="tic"]').tap();
    await page.evaluate(() => {
      window.PhoneStorage = { getApiConfig: () => ({ apiKey: 'fixture' }) };
      window.PhoneAPI = { complete: () => new Promise(r => setTimeout(() => r('迟到台词'), 700)) };
    });
    await page.locator('[data-cell="0"]').tap();
    await page.locator('#resetBoard').tap();
    await page.waitForTimeout(1100);
    const quote = await page.locator('#roleQuote').innerText();
    assert.ok(!quote.includes('迟到台词'), 'late line must not overwrite new round: ' + quote);

    // 侦探社：勘查一条线索后退出重进，线索不重置
    await page.goto(server.origin + '/games/games.html');
    await page.locator('[data-game="detective"]').first().tap();
    await page.locator('[data-open-case="0"]').tap();
    await page.locator('[data-act="enter"]').tap();
    await page.locator('[data-hot="0"]').tap();
    await page.waitForFunction(() =>
      document.body.innerText.includes('1 / 7 已确认'), null, { timeout: 10000 });
    await page.goto(server.origin + '/games/games.html');
    await page.locator('[data-game="detective"]').first().tap();
    await page.locator('[data-open-case="0"]').tap();
    await page.waitForFunction(() =>
      document.body.innerText.includes('1 / 7 已确认'), null, { timeout: 10000 });

    await ctx.close();
    console.log('Games legacy fixes pass:', width);
  }
} finally {
  await browser?.close();
  await server.close?.();
}
