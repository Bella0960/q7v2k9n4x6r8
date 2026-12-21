/* Scoped QA: final OUR SPACE v2 original + adapter, character-scoped bucket persistence
 * shared with growth app, ghost-role write refusal and corrupt chat history protection. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.env.COUPLE_GROWTH_QA_PORT || 4184);
const origin = 'http://127.0.0.1:' + port;
const cli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const proc = spawn(process.execPath, [cli, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (proc.exitCode !== null) throw new Error('Preview terminated');
    try { const r = await fetch(origin + '/couple/couple.html', { signal: AbortSignal.timeout(700) }); if (r.status === 200) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 180));
  }
  assert.equal(ready, true);
  browser = await chromium.launch(process.env.EDGE_TEST ? { channel: 'msedge' } : { headless: true, executablePath:process.env.CHROMIUM_PATH||undefined,args: ['--no-sandbox'] });
  for (const width of [375, 390, 430]) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    let stage = 'route';
    try {
      await ctx.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      await ctx.addInitScript(() => {
        if (sessionStorage.getItem('__couple_growth_seeded')) return;
        sessionStorage.setItem('__couple_growth_seeded', '1');
        localStorage.clear();
        localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'qa-A', name: '角色甲' }, { id: 'qa-B', name: '角色乙' }]));
        localStorage.setItem('phone_current_contact', 'qa-A');
      });
      const page = await ctx.newPage();
      page.on('dialog', d => d.accept());
      stage = 'couple-load';
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/couple/couple.html?id=qa-A', { waitUntil: 'load' });
      await page.waitForSelector('.poster-stage');
      stage = 'add-wish';
      await page.locator('.info-text > div:last-child').click();
      await page.locator('.add-todo').click();
      await page.locator('#newWishText').fill('跨应用计划');
      await page.locator('#saveNewWish').click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('maoer_couple_bucket_qa-A') || '[]').length === 1);
      let list = await page.evaluate(() => JSON.parse(localStorage.getItem('maoer_couple_bucket_qa-A') || '[]'));
      assert.equal(list.length, 1);
      assert.equal(list[0].text, '跨应用计划');
      assert.equal(list[0].done, false);
      assert.ok(list[0].id && list[0].created, 'bucket item keeps id/created for growth app');
      stage = 'toggle-wish';
      await page.locator('.todo-item', { hasText: '跨应用计划' }).click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('maoer_couple_bucket_qa-A') || '[]')[0]?.done === true);
      stage = 'growth-a';
      await page.goto(origin + '/growth/growth.html?id=qa-A', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.getElementById('planStat')?.textContent?.trim() === '1', { timeout: 8000 });
      assert.equal(await page.locator('#planStat').textContent(), '1', 'growth must read the same A bucket');
      stage = 'growth-a-points';
      await page.waitForFunction(() => document.getElementById('points')?.textContent?.trim() === '15', { timeout: 8000 });
      assert.equal(await page.locator('#points').textContent(), '15', 'completed bucket must add points');
      stage = 'growth-b';
      await page.goto(origin + '/growth/growth.html?id=qa-B', { waitUntil: 'domcontentloaded' });
      assert.equal(await page.locator('#planStat').textContent(), '0', 'B must not inherit A plans');
      assert.equal(await page.locator('#points').textContent(), '0');
      stage = 'ghost-role';
      const aBucketBefore = await page.evaluate(() => localStorage.getItem('maoer_couple_bucket_qa-A'));
      await page.goto(origin + '/couple/couple.html?id=ghost', { waitUntil: 'load' });
      await page.waitForSelector('.poster-stage');
      await page.locator('.info-text > div:last-child').click();
      await page.locator('.add-todo').click();
      await page.locator('#newWishText').fill('禁止落库');
      await page.locator('#saveNewWish').click();
      await page.waitForFunction(() => /未绑定有效角色/.test(document.getElementById('coupleToast')?.textContent || ''));
      assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_bucket_ghost')), null);
      assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_bucket_default')), null);
      assert.equal(await page.evaluate(() => localStorage.getItem('maoer_couple_bucket_qa-A')), aBucketBefore);
      assert.equal(await page.locator('.todo-item').count(), 0, 'ghost role must not show a fake saved wish');
      stage = 'corrupt-history';
      await page.goto(origin + '/couple/couple.html?id=qa-A', { waitUntil: 'load' });
      await page.waitForSelector('.poster-stage');
      await page.evaluate(() => {
        const profile = JSON.parse(localStorage.getItem('maoer_couple_profile_qa-A') || '{}');
        profile.nameA = '玩家'; profile.nameB = '角色乙'; profile.partnerId = 'qa-B';
        localStorage.setItem('maoer_couple_profile_qa-A', JSON.stringify(profile));
        localStorage.setItem('chat_history_qa-B', '{corrupt-chat');
      });
      await page.reload({ waitUntil: 'load' });
      await page.waitForSelector('.poster-stage');
      await page.locator('.info-text > div:last-child').click();
      await page.locator('.log-item', { hasText: '发送双人同频邀请' }).click();
      await page.waitForFunction(() => document.getElementById('inviteOverlay').classList.contains('active'));
      await page.locator('#transmitBtn').click();
      await page.waitForFunction(() => document.getElementById('inviteStatus').textContent === '邀请暂不可用，未发送');
      assert.equal(await page.locator('#transmitBtn').textContent(), '[ RETRY ]');
      assert.equal(await page.evaluate(() => localStorage.getItem('chat_history_qa-B')), '{corrupt-chat',
        'corrupt chat history must never be replaced by an empty synthetic list');
      assert.equal(await page.evaluate(() => ['openInvite', 'closeInvite', 'transmitInvite', 'toggleDrawer'].every(fn => typeof window[fn] === 'function')), true);
      assert.deepEqual(errors, [], 'real pages must not raise runtime errors');
      console.log('COUPLE_GROWTH_BROWSER_PASS ' + width);
    } catch (e) { console.log('QA_STAGE_' + stage); throw e; } finally { await ctx.close(); }
  }
} finally { if (browser) await browser.close(); proc.kill('SIGTERM'); }