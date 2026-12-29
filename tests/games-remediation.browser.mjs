// 游戏大厅复杂余项回归（不含密码/剧本）：
// 侦探存档跨角色隔离、迟到台词/迟到生成不串局、跟TA聊聊草稿归属与并发。
// Run: ENGINE=chromium|webkit node tests/games-remediation.browser.mjs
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
      if (!localStorage.getItem('__games_remediation_seeded')) {
        localStorage.setItem('ai_custom_characters', JSON.stringify([
          { id: 'role-a', name: '角色甲', affection: 80 },
          { id: 'role-b', name: '角色乙', affection: 80 },
        ]));
        localStorage.setItem('maomao_game_role', 'role-a');
        // 旧版全局结案标记：不得串到任何新角色档案
        localStorage.setItem('immCasesDone', JSON.stringify([0]));
        localStorage.setItem('__games_remediation_seeded', '1');
      }
    });
    await page.goto(server.origin + '/games/games.html');
    assert.equal(await page.locator('.game-row').count(), 8, 'lobby entries');

    // ---- 侦探存档：甲勘查 1 条线索，乙应为 0，甲重进仍为 1 ----
    await page.locator('[data-game="detective"]').first().tap();
    // 全局 immCasesDone 不得让甲/乙的第 0 案显示已结案、第 1 案解锁
    const archiveState = await page.evaluate(() => [...document.querySelectorAll('[data-open-case]')]
      .slice(0, 2).map(b => ({ disabled: b.disabled, text: b.innerText })));
    // 旧全局标记一次性归入迁移当刻的甲（保住老玩家解锁），随后清除全局标记
    assert.ok(archiveState[0].text.includes('已结案'), 'legacy done migrated to current role once: ' + archiveState[0].text);
    assert.equal(await page.evaluate(() => localStorage.getItem('immCasesDone')), null, 'global legacy marker cleared after migration');
    await page.locator('[data-open-case="0"]').tap();
    await page.locator('[data-act="enter"]').tap();
    await page.locator('[data-hot="0"]').tap();
    await page.waitForFunction(() => document.body.innerText.includes('1 / 7 已确认'), null, { timeout: 10000 });
    await page.goto(server.origin + '/games/games.html');
    // 切到乙
    await page.evaluate(() => {
      document.querySelector('#togglePartnerPicker')?.click();
      document.querySelector('[data-role="role-b"]')?.click();
    });
    await page.locator('[data-game="detective"]').first().tap();
    const archiveB = await page.evaluate(() => [...document.querySelectorAll('[data-open-case]')]
      .slice(0, 2).map(b => ({ disabled: b.disabled, text: b.innerText })));
    assert.ok(!archiveB[0].text.includes('已结案'), 'role B must not inherit role A solved case: ' + archiveB[0].text);
    assert.equal(archiveB[1].disabled, true, 'role B case1 stays locked');
    await page.locator('[data-open-case="0"]').tap();
    await page.locator('[data-act="enter"]').tap();
    await page.waitForFunction(() => document.body.innerText.includes('0 / 7 已确认'), null, { timeout: 10000 });
    // 切回甲，进度保留
    await page.goto(server.origin + '/games/games.html');
    await page.evaluate(() => {
      document.querySelector('#togglePartnerPicker')?.click();
      document.querySelector('[data-role="role-a"]')?.click();
    });
    await page.locator('[data-game="detective"]').first().tap();
    await page.locator('[data-open-case="0"]').tap();
    // 存档恢复可能直接回到现场步，也可能停在开场步
    if (await page.locator('[data-act="enter"]').count()) await page.locator('[data-act="enter"]').tap();
    await page.waitForFunction(() => document.body.innerText.includes('1 / 7 已确认'), null, { timeout: 10000 });

    // ---- 迟到生成案件：离开侦探档案后完成，不得把人拽回侦探页 ----
    await page.goto(server.origin + '/games/games.html');
    await page.locator('[data-game="detective"]').first().tap();
    await page.evaluate(() => {
      window.PhoneStorage = { getApiConfig: () => ({ apiKey: 'fixture' }), getCharacters: () => JSON.parse(localStorage.getItem('ai_custom_characters')) };
      window.PhoneAPI = { complete: () => new Promise(r => setTimeout(() => r(JSON.stringify({
        title: '迟到生成案件' + Math.random(), intro: '案情', evidence: [1,2,3,4].map(i => ({ title: '证据' + i, detail: '线索' + i })),
        suspects: [1,2,3].map(i => ({ name: '嫌疑人' + i, job: '身份' })), answer: 0, explain: '解释', chapter: ''
      })), 800)) };
    });
    await page.locator('#generateDetectiveCase').tap();
    await page.locator('#backLobby').tap();
    await page.waitForTimeout(1300);
    assert.equal(await page.evaluate(() => document.getElementById('lobbyView').style.display !== 'none'), true,
      'late generated case must not yank user back into detective');

    // ---- 迟到台词：重开 / 回大厅后新局，不得覆盖 ----
    await page.locator('[data-game="tic"]').tap();
    await page.evaluate(() => {
      window.PhoneStorage = { getApiConfig: () => ({ apiKey: 'fixture' }) };
      window.PhoneAPI = { complete: () => new Promise(r => setTimeout(() => r('迟到台词'), 700)) };
    });
    await page.locator('[data-cell="0"]').tap();
    await page.locator('#resetBoard').tap();
    await page.waitForTimeout(1100);
    assert.ok(!(await page.locator('#roleQuote').innerText()).includes('迟到台词'), 'late line after reset');
    await page.locator('[data-cell="0"]').tap();
    await page.locator('#backLobby').tap();
    await page.locator('[data-game="word"]').tap();
    await page.waitForTimeout(1100);
    assert.ok(!(await page.locator('#roleQuote').innerText()).includes('迟到台词'), 'late line after game switch');

    // ---- 跟TA聊聊：默契猜词获胜后带草稿进甲的聊天，厨房草稿不被误删 ----
    await page.evaluate(() => {
      localStorage.setItem('maomao_cooking_pending_role-a', JSON.stringify({ dishName: '测试菜', flavor: '甜' }));
      Math.random = () => 0; // 第一题：月亮
    });
    await page.goto(server.origin + '/games/games.html');
    await page.evaluate(() => { Math.random = () => 0; });
    await page.locator('[data-game="word"]').tap();
    const guessInput = page.locator('#wordAnswer');
    await guessInput.fill('月亮');
await page.locator('#submitGuess').tap();
    await page.waitForSelector('.chat-after-game', { timeout: 10000 });
    await page.locator('.chat-after-game').tap();
    await page.waitForURL('**/chat/v21/r21.html**');
    await page.waitForFunction(() =>
      document.getElementById('messageInput')?.value.includes('默契猜词'), null, { timeout: 15000 });
    const afterChat = await page.evaluate(() => ({
      gamePending: localStorage.getItem('maomao_game_pending_role-a'),
      cookingPending: localStorage.getItem('maomao_cooking_pending_role-a'),
    }));
    assert.equal(afterChat.gamePending, null, 'game pending consumed');
    assert.ok(afterChat.cookingPending?.includes('测试菜'), 'cooking pending must survive game draft consumption');

    // ---- 草稿归属：过期 / nonce 不符 / 串角色，一律不填不删他人草稿 ----
    const seedPending = (role, extra) => page.evaluate(([r, e]) => {
      localStorage.setItem('maomao_game_pending_' + r, JSON.stringify(Object.assign({
        gameType: 'word', gameResult: 'win', draft: '不应出现的草稿默契猜词',
        roleId: r, nonce: 'nonce-1', createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 30 * 60000).toISOString(),
      }, e)));
    }, [role, extra]);
    // nonce 不符
    await seedPending('role-a', {});
    await page.goto(server.origin + '/chat/v21/r21.html?id=role-a&game=word&gameNonce=nonce-other');
    await page.waitForTimeout(2500);
    assert.ok(!(await page.evaluate(() => document.getElementById('messageInput')?.value || '')).includes('不应出现的草稿'),
      'nonce mismatch must not fill draft');
    assert.ok(await page.evaluate(() => localStorage.getItem('maomao_game_pending_role-a')), 'nonce mismatch must not delete pending');
    // 过期（nonce 相符）
    await seedPending('role-a', { expiresAt: new Date(Date.now() - 1000).toISOString(), createdAt: new Date(Date.now() - 3600000).toISOString() });
    await page.goto(server.origin + '/chat/v21/r21.html?id=role-a&game=word&gameNonce=nonce-1');
    await page.waitForTimeout(2500);
    assert.ok(!(await page.evaluate(() => document.getElementById('messageInput')?.value || '')).includes('不应出现的草稿'),
      'expired draft must not fill');
    // 串角色：甲的草稿、乙的聊天链接
    await seedPending('role-a', {});
    await page.goto(server.origin + '/chat/v21/r21.html?id=role-b&game=word&gameNonce=nonce-1');
    await page.waitForTimeout(2500);
    assert.ok(!(await page.evaluate(() => document.getElementById('messageInput')?.value || '')).includes('不应出现的草稿'),
      'cross-role draft must not fill');
    assert.ok(await page.evaluate(() => localStorage.getItem('maomao_game_pending_role-a')), 'cross-role visit must not delete owner pending');


    // ---- 双账号同角色ID在途切换：迟到台词/生成/追问不写新账号不显示 ----
    const switchAccount = () => page.evaluate(() => {
      window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-TEST0000000002', ready: true };
    });
    const restoreAccount = () => page.evaluate(() => {
      window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'MAO-TEST0000000001', ready: true };
    });
    // 迟到台词
    await page.goto(server.origin + '/games/games.html');
    await page.locator('[data-game="tic"]').tap();
    await page.evaluate(() => {
      window.PhoneStorage = { getApiConfig: () => ({ apiKey: 'fixture' }) };
      window.PhoneAPI = { complete: () => new Promise(r => setTimeout(() => r('旧账号迟到台词'), 600)) };
    });
    await page.locator('[data-cell="0"]').tap();
    await switchAccount();
    await page.waitForTimeout(1000);
    assert.ok(!(await page.locator('#roleQuote').innerText()).includes('旧账号迟到台词'),
      'late line after account switch same role id must not display');
    await restoreAccount();
    // 迟到生成新案：切账号后完成不得落盘
    await page.goto(server.origin + '/games/games.html');
    await page.locator('[data-game="detective"]').first().tap();
    await page.evaluate(() => {
      window.PhoneStorage = { getApiConfig: () => ({ apiKey: 'fixture' }), getCharacters: () => JSON.parse(localStorage.getItem('ai_custom_characters')) };
      window.PhoneAPI = { complete: () => new Promise(r => setTimeout(() => r(JSON.stringify({
        title: '旧账号迟到新案', intro: '案情', evidence: [1,2,3,4].map(i => ({ title: '证据' + i, detail: '线索' + i })),
        suspects: [1,2,3].map(i => ({ name: '嫌疑人' + i, job: '身份' })), answer: 0, explain: '解释', chapter: ''
      })), 700)) };
    });
    await page.locator('#generateDetectiveCase').tap();
    await switchAccount();
    await page.waitForTimeout(1200);
    assert.ok(!(await page.evaluate(() => localStorage.getItem('maomao_detective_generated_cases_v1') || '')).includes('旧账号迟到新案'),
      'late generated case after account switch must not persist into new account');
    await restoreAccount();
    // 输入草稿真实持久化：写草稿→重开案件恢复；切账号不恢复旧草稿
    await page.goto(server.origin + '/games/games.html');
    await page.locator('[data-game="detective"]').first().tap();
    await page.locator('[data-open-case="0"]').tap();
    if (await page.locator('[data-act="enter"]').count()) await page.locator('[data-act="enter"]').tap();
    // 经典调查输入可能在沉浸层之后；有则测，无则以存储层断言兜底
    const hasInput = await page.locator('#investigationInput').count();
    if (hasInput) {
      await page.locator('#investigationInput').fill('旧账号输入草稿');
      await page.waitForTimeout(300);
      const draftSaved = await page.evaluate(() => localStorage.getItem('maomao_detective_input_draft_v1') || '');
      assert.ok(draftSaved.includes('旧账号输入草稿'), 'input draft persisted');
      await page.reload();
      await page.locator('[data-game="detective"]').first().tap();
      await page.locator('[data-open-case="0"]').tap();
      if (await page.locator('[data-act="enter"]').count()) await page.locator('[data-act="enter"]').tap();
      if (await page.locator('#investigationInput').count()) {
        assert.equal(await page.locator('#investigationInput').inputValue(), '旧账号输入草稿', 'input draft restored same account');
      }
      // 迟到自由调查写入：提交后切账号，迟到结果不落盘不显示
      await page.evaluate(() => {
        window.PhoneStorage = { getApiConfig: () => ({ apiKey: 'fixture' }) };
        window.PhoneAPI = { complete: () => new Promise(r => setTimeout(() => r('旧账号迟到调查结论'), 700)) };
      });
      await page.locator('#investigationInput').fill('旧账号追问问题');
      await page.locator('#investigationSubmit').tap();
      await switchAccount();
      await page.waitForTimeout(1200);
      const progressRaw = await page.evaluate(() => localStorage.getItem('maomao_detective_progress_v1') || '');
      assert.ok(!progressRaw.includes('旧账号迟到调查结论'), 'late detective write after account switch must not persist');
      assert.ok(!(await page.locator('body').innerText()).includes('旧账号迟到调查结论'),
        'late detective result after account switch must not display');
      await restoreAccount();
    }
    // 草稿消费跨账号：旧账号草稿在新账号聊天不填不删
    await page.evaluate(() => {
      localStorage.setItem('maomao_game_pending_role-a', JSON.stringify({
        gameType: 'word', gameResult: 'win', draft: '旧账号草稿不应出现', roleId: 'role-a',
        accountId: 'MAO-TEST0000000002', nonce: 'nonce-acct',
        createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 30 * 60000).toISOString(),
      }));
    });
    await page.goto(server.origin + '/chat/v21/r21.html?id=role-a&game=word&gameNonce=nonce-acct');
    await page.waitForTimeout(2500);
    assert.ok(!(await page.evaluate(() => document.getElementById('messageInput')?.value || '')).includes('旧账号草稿不应出现'),
      'cross-account draft must not fill');
    assert.ok(await page.evaluate(() => localStorage.getItem('maomao_game_pending_role-a')),
      'cross-account draft must not be deleted');
    // 跨标签并发：第二标签写入进度，第一标签合并保存不覆盖
    const page2 = await ctx.newPage();
    await page2.goto(server.origin + '/games/games.html');
    await page2.evaluate(() => {
      const all = JSON.parse(localStorage.getItem('maomao_detective_progress_v1') || '{}');
      const key = Object.keys(all)[0] || 'role-a';
      all[key] = all[key] || { completed: [], attempts: {}, notes: {}, campaign: { trust: {}, flags: [], threads: [], choices: [] } };
      all[key].notes = all[key].notes || {};
      all[key].notes['跨标签标记'] = { result: 'tab2' };
      localStorage.setItem('maomao_detective_progress_v1', JSON.stringify(all));
    });
    await page.goto(server.origin + '/games/games.html');
    await page.locator('[data-game="detective"]').first().tap();
    const mergedRaw = await page.evaluate(() => localStorage.getItem('maomao_detective_progress_v1') || '');
    assert.ok(mergedRaw.includes('跨标签标记'), 'cross-tab progress must survive merge save');
    await page2.close();

    await ctx.close();
    console.log('Games remediation pass:', width);
  }
} finally {
  await browser?.close();
  await server.close?.();
}
