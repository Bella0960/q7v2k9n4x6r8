// 游戏大厅遗留缺陷回归：密码4/5位判定、自制剧本第二幕跳转、
// 井字棋重开迟到台词、跟TA聊聊带本局话题进聊天输入框。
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

    // 密码 4 位 / 5 位完整提交并获胜
    await page.locator('[data-game="code"]').tap();
    for (const [len, secret] of [[4, '0123'], [5, '01234']]) {
      await page.locator('[data-code-len="' + len + '"]').tap();
      await page.locator('#codeInput').fill(secret);
      await page.locator('#submitCode').tap();
      const feedback = await page.locator('#codeFeedback').innerText();
      assert.match(feedback, /破解成功/, len + '位密码应可完整提交获胜: ' + feedback);
      // 跟TA聊聊草稿带本局游戏名
      const draft = await page.evaluate(() => {
        document.querySelector('.chat-after-game')?.click();
        return null;
      });
      await page.waitForURL('**/chat/v21/r21.html**');
      await page.waitForFunction(() =>
        document.getElementById('messageInput')?.value.includes('密码游戏'), null, { timeout: 15000 });
      assert.equal(await page.evaluate(() =>
        localStorage.getItem('maomao_game_pending_game-role')), null, 'pending consumed');
      await page.goto(server.origin + '/games/games.html');
      await page.locator('[data-game="code"]').tap();
    }

    // 井字棋：迟到 AI 台词不得覆盖重开后的新局台词
    await page.locator('#backLobby').tap();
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

    // 自制剧本：第一幕选项可跳第二幕，保存后 next 指向第二幕
    const story = await ctx.newPage();
    story.on('dialog', d => d.accept());
    await story.goto(server.origin + '/games/story-create.html');
    const targets = await story.evaluate(() =>
      [...document.querySelectorAll('#choices1 .chNext option')].map(o => o.value));
    assert.deepEqual(targets, ['1', '2'], 'scene1 choice must offer scene2');
    await story.locator('#f_title').fill('测试剧本');
    await story.evaluate(() => {
      document.querySelector('#choices1 .chText').value = '走进第二幕';
      document.querySelector('#choices1 .chNext').value = '2';
    });
    await story.evaluate(() => saveBook());
    await story.waitForURL('**/games/story.html');
    const saved = await story.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('maomao_story_custom') || '{}');
      const book = Object.values(all).find(b => b.meta.title === '测试剧本');
      return book?.scenes?.myScene1?.choices?.[0]?.next;
    });
    assert.equal(saved, 'myScene2', 'choice must jump to scene 2');
    await ctx.close();
    console.log('Games legacy fixes pass:', width);
  }
} finally {
  await browser?.close();
  await server.close?.();
}
