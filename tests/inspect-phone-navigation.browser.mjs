/**
 * APP-INSPECT-004: 查手机真实浏览器验收
 * 覆盖：375/390/430 三视口真实触摸返回与连续进退、板块切换、
 * 刷新后返回定位与数据持久化、按钮真实响应、窄屏贴边与横向溢出。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { installLifeFixture } from './life-browser-scope.mjs';

const port = Number(process.env.INSPECT_QA_PORT || 4182);
const origin = 'http://127.0.0.1:' + port;
const url = origin + '/inspect-phone/phone.html?id=role-1';
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const server = spawn(process.execPath,
  [vite, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { stdio: 'ignore' });
let browser;
const KEY = 'inspect_story_v2:MAO-TEST0000000001:role-1';

async function unlock(page) {
  await page.locator('#lock').tap();
  await page.locator('#appLayer.open').waitFor();
  const grant = page.locator('[data-action="grant"]');
  if (await grant.count()) await grant.tap();
  const start = page.locator('[data-action="start"]');
  if (await start.count()) {
    if (await page.locator('[data-choose]:checked').count() === 0) {
      const all = page.locator('[data-action="all"]');
      if (await all.count()) await all.tap();
    }
    await start.tap();
  } else {
    const close = page.locator('[data-action="close"]');
    if (await close.count()) await close.tap();
  }
  await page.locator('#appLayer.open').waitFor({ state: 'hidden' });
}

async function prepare(page, key) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('#lock').waitFor();
  await unlock(page);
  await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key));
    const seed = data.sections.chat.contacts;
    const many = [seed.find(c => c.id === 'user')];
    if (!many[0]) throw new Error('Missing player contact');
    for (let i = 0; i < 17; i++) {
      const base = seed[i % seed.length];
      many.push(Object.assign({}, base, { id: 'test-contact-' + i, name: base.name + ' ' + i, unread: 0 }));
    }
    data.sections.chat.contacts = many;
    data.selected = ['chat'];
    localStorage.setItem(key, JSON.stringify(data));
  }, key);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#lock').waitFor();
  await unlock(page);
}

async function openChat(page) {
  await page.locator('[data-app="chat"]').tap();
  await page.locator('[data-detail="chat"]').first().waitFor();
}

try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error('Vite preview exited');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.status === 200) { ready = true; break; }
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  if (!ready) throw new Error('Vite preview not ready on ' + port);

  browser = await chromium.launch();
  for (const width of [375, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(String(e)));
    try {
      await installLifeFixture(context);
      await context.addInitScript(() => {
        localStorage.setItem('ai_custom_characters', JSON.stringify([
          { id: 'role-1', name: '小叶', description: '大学生，花钱谨慎', affection: 60 }
        ]));
      });
      await prepare(page, KEY);
      await openChat(page);

      // 列表滚至中部，真实 tap 进入第 9 条详情，再 tap 返回，滚动位置必须恢复。
      await page.evaluate(() => { document.querySelector('#appBody .nv-content').scrollTop = 300; });
      const firstTarget = page.locator('[data-detail="chat"]').nth(8);
      await firstTarget.scrollIntoViewIfNeeded();
      const firstTop = await page.evaluate(() => document.querySelector('#appBody .nv-content').scrollTop);
      assert.ok(firstTop > 0, width + 'px 视口测试前列表必须处于滚动状态');
      await firstTarget.tap();
      await page.locator('.nv-bubbles').waitFor();
      await page.locator('#appBack').tap();
      await page.locator('[data-detail="chat"]').first().waitFor();
      let restored = await page.evaluate(() => document.querySelector('#appBody .nv-content').scrollTop);
      assert.ok(Math.abs(restored - firstTop) <= 2,
        width + 'px 从详情返回列表必须恢复滚动位置：期望 ' + firstTop + '，实际 ' + restored);

      // 连续进退 2 轮，每轮都重新定位并恢复。
      for (let round = 0; round < 2; round++) {
        const target = page.locator('[data-detail="chat"]').nth(round + 2);
        await target.scrollIntoViewIfNeeded();
        const top = await page.evaluate(() => document.querySelector('#appBody .nv-content').scrollTop);
        await target.tap();
        await page.locator('.nv-bubbles').waitFor();
        await page.locator('#appBack').tap();
        await page.locator('[data-detail="chat"]').first().waitFor();
        restored = await page.evaluate(() => document.querySelector('#appBody .nv-content').scrollTop);
        assert.ok(Math.abs(restored - top) <= 2,
          width + 'px 连续进退第 ' + (round + 1) + ' 轮应恢复滚动位置：期望 ' + top + '，实际 ' + restored);
      }

      // 切换板块：先允许全部板块，再进入音乐并回到聊天，确认不是误跳/空页。
      await page.locator('#appBack').tap();
      await page.locator('[data-app="music"]').tap();
      await page.locator('[data-choose="music"]').waitFor();
      await page.locator('[data-action="all"]').tap();
      await page.locator('[data-action="start"]').tap();
      await page.locator('[data-app="music"]').tap();
      await page.waitForFunction(() => document.getElementById('appBody').textContent.includes('最近播放'));
      await page.locator('#appBack').tap();
      await page.locator('[data-app="chat"]').tap();
      await page.locator('[data-detail="chat"]').first().waitFor();

      // 刷新后重新解锁，数据仍保留；再次进出详情仍能恢复定位。
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#lock').waitFor();
      await unlock(page);
      await openChat(page);
      const persisted = await page.evaluate(key => {
        const data = JSON.parse(localStorage.getItem(key));
        return { contacts: data.sections.chat.contacts.length, selected: data.selected };
      }, KEY);
      assert.equal(persisted.contacts, 18, width + 'px 刷新后剧情联系人数量应保持');
      assert.deepEqual(persisted.selected.slice().sort(), ['album', 'browser', 'chat', 'device', 'forum', 'map', 'moments', 'music', 'notes', 'wallet'], width + 'px 刷新后已选板块应保持');
      await page.evaluate(() => { document.querySelector('#appBody .nv-content').scrollTop = 240; });
      const refreshTarget = page.locator('[data-detail="chat"]').nth(6);
      await refreshTarget.scrollIntoViewIfNeeded();
      const refreshTop = await page.evaluate(() => document.querySelector('#appBody .nv-content').scrollTop);
      await refreshTarget.tap();
      await page.locator('.nv-bubbles').waitFor();
      await page.locator('#appBack').tap();
      await page.locator('[data-detail="chat"]').first().waitFor();
      restored = await page.evaluate(() => document.querySelector('#appBody .nv-content').scrollTop);
      assert.ok(Math.abs(restored - refreshTop) <= 2,
        width + 'px 刷新后返回仍应恢复定位：期望 ' + refreshTop + '，实际 ' + restored);

      // 窄屏贴边与无横向溢出。
      const layout = await page.evaluate(() => {
        const device = document.querySelector('.device').getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
          left: device.left,
          right: innerWidth - device.right
        };
      });
      assert.equal(layout.overflow, false, width + 'px 视口不得横向溢出');
      assert.ok(layout.left <= 1 && layout.right <= 1,
        width + 'px 视口手机壳必须贴边，实际 left=' + layout.left + ' right=' + layout.right);
      assert.deepEqual(pageErrors, [], width + 'px 页面不得有未捕获异常');
    } finally {
      await context.close();
    }
  }
  console.log('INSPECT_PHONE_NAV_BROWSER_OK');
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}
