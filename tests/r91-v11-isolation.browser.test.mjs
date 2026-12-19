/**
 * Current R34/R21 built-route isolation regression with real touchscreen input
 * and service-worker cold/warm navigation.
 *
 * Verifies:
 *  - an empty cold first visit shows a clean R34 home (no retired V11/V19 DOM);
 *  - a controlled warm visit renders only the two synthetic roles/messages;
 *  - native touch swiping keeps at most one action tray open, touch cancel
 *    closes it, and a released mouse drag cannot leave a stuck row;
 *  - every legacy route enters its own signed R21 page/detail without mixing
 *    role data or mounting a second visual runtime;
 *  - the static settings, beauty and theme-store surfaces keep their own owner.
 *
 * No real account data or model calls are used; only synthetic roles/messages.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';
import { mkdir } from 'node:fs/promises';

test('R34/R21 built routes, real touchscreen swipe/cancel and service worker cold/warm isolation', { timeout: 150000 }, async t => {
  const fixture = await startPwaBuiltServer();
  t.after(() => fixture.close());
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  });
  t.after(() => browser.close());
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    serviceWorkers: 'allow', reducedMotion: 'reduce'
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await ctx.route('**/*', route => route.request().url().startsWith(fixture.origin + '/') ? route.continue() : route.abort());
  const home = '/chat/chat/chat.html';
  const retired = '.r91-home-profile,.floating-music-card,#avatarBridge,#profileModal,#musicTitle,#userHandle,' +
    '.archive-v19-rootnav,.r91-chat-row,.floating-nav,.bottom-nav,.chat-bottom-bar,.chat-theme-header,.wechat-home-header';
  const shots = process.env.R91_SCREENSHOTS;
  if (shots) await mkdir(shots, { recursive: true });

  async function homeState(rows) {
    await page.waitForURL(url => url.pathname.endsWith('/chat/v21/home.html'), { timeout: 30000 });
    await page.locator('.rootnav').waitFor({ state: 'visible' });
    assert.equal(await page.locator(retired).count(), 0, 'R34 home must not mount retired V11/V19 DOM');
    const nav = await page.evaluate(() => {
      const el = document.querySelector('.rootnav');
      const buttons = [...el.querySelectorAll('button')];
      return {
        texts: buttons.map(b => b.textContent.trim()),
        active: buttons.filter(b => b.classList.contains('active')).map(b => b.textContent.trim()),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        legacyLinks: document.querySelectorAll('link[data-r91-chat-ui-css]').length
      };
    });
    assert.deepEqual(nav.texts, ['CHATS', 'CONTACTS', 'MOMENTS', 'ME', '[ SEARCH ]', '[ ADD ]']);
    assert.deepEqual(nav.active, ['CHATS']);
    assert.equal(nav.overflow, false, 'home must not overflow horizontally');
    assert.equal(nav.legacyLinks, 0, 'retired chat-ui stylesheet must not be injected');
    if (rows !== undefined) {
      await page.waitForFunction(n => document.querySelectorAll('#conversationList .archive-swipe').length === n, rows);
    }
  }
  async function noOverflow(label) {
    const state = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth
    }));
    assert.ok(state.scrollWidth <= state.innerWidth + 1, `${label} overflow: ${JSON.stringify(state)}`);
  }

  // First visit with completely empty local data and no existing controller.
  await page.goto(fixture.origin + home);
  await homeState(0);
  const coldControlled = await page.evaluate(() => Boolean(navigator.serviceWorker?.controller));
  assert.equal(coldControlled, false, 'cold first visit should not start controlled before registration completes');
  if (shots) await page.screenshot({ path: shots + '/r34-empty-cold.png' });

  await page.evaluate(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'isolation-a', name: '测试甲', persona: '合成角色', createdAt: 1 },
      { id: 'isolation-b', name: '测试乙', persona: '合成角色', createdAt: 2 }
    ]));
    localStorage.setItem('chat_history_isolation-a', JSON.stringify([
      { role: 'assistant', type: 'text', text: '甲专属消息', time: Date.now(), mid: 'isolation-a' }
    ]));
    localStorage.setItem('chat_history_isolation-b', JSON.stringify([
      { role: 'assistant', type: 'text', text: '乙专属消息', time: Date.now(), mid: 'isolation-b' }
    ]));
  });
  await page.goto(fixture.origin + '/index.html');
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, { timeout: 45000 });
  await page.goto(fixture.origin + home);
  await homeState(2);
  const warmText = await page.locator('#conversationList').innerText();
  assert.match(warmText, /测试甲/);
  assert.match(warmText, /甲专属消息/);
  assert.match(warmText, /测试乙/);
  assert.match(warmText, /乙专属消息/);
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'active worker must control warm navigation');
  const release = await page.evaluate(() => document.querySelector('meta[name="mao-build-release"]')?.content);
  assert.equal(release, fixture.release, 'warm shell must come from the same built release');
  if (shots) await page.screenshot({ path: shots + '/r34-multi-warm.png' });

  const cdp = await ctx.newCDPSession(page);
  const row = id => page.locator(`.archive-swipe[data-conversation="${id}"]`);
  async function point(id) {
    const target = row(id).locator('.conversation');
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    assert.ok(box && box.width > 0, `${id} row must be rendered`);
    return { x: Math.round(box.x + box.width * .8), y: Math.round(box.y + box.height * .5) };
  }
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ ...point, id: 1 }] : [] });
  async function swipe(id, { cancel = false } = {}) {
    const p = await point(id);
    await touch('touchStart', p);
    for (let i = 1; i <= 6; i++) await touch('touchMove', { x: p.x - i * 24, y: p.y });
    await touch(cancel ? 'touchCancel' : 'touchEnd');
    await page.waitForTimeout(250);
  }
  const opened = () => page.locator('#conversationList .archive-swipe.swiped').evaluateAll(rows => rows.map(r => r.dataset.conversation));
  await swipe('isolation-a');
  assert.deepEqual(await opened(), ['isolation-a'], 'real touch swipe opens exactly that row');
  await swipe('isolation-b');
  assert.deepEqual(await opened(), ['isolation-b'], 'swiping another row must close the previous row');
  await swipe('isolation-a', { cancel: true });
  assert.deepEqual(await opened(), [], 'cancelling a swipe on a closed row must open nothing and close the previous row');
  assert.equal(await page.locator('.swipe-clip > .conversation[style*="translateX"]').count(), 0, 'cancelled row must clear inline transform');

  // A real mouse drag released above the list must also finalize; no DOM events
  // are manufactured by the test and no drag class/transform may remain stuck.
  const p = await point('isolation-a');
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x - 150, p.y, { steps: 6 });
  await page.mouse.move(p.x - 150, 12, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  assert.ok((await opened()).length <= 1, 'release above the list must finalize without leaving multiple rows open');
  assert.equal(await page.locator('.conversation[style*="translateX"], .r91-dragging').count(), 0, 'gesture styles must be cleared');
  await page.reload({ waitUntil: 'load' });
  await homeState(2);
  assert.deepEqual(await opened(), [], 'reload must not persist an open swipe row');

  // Legacy routes must enter only their own signed R21 page/static surface.
  async function expectR21(path, { pageParam, pageId, detail = false }) {
    await page.goto(fixture.origin + path, { waitUntil: 'load' });
    await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html'), { timeout: 30000 });
    if (detail) {
      await page.waitForURL(url => url.searchParams.get('id') === 'isolation-a');
    } else {
      await page.waitForURL(url => url.searchParams.get('page') === pageParam, { timeout: 30000 }).catch(() => {});
      assert.equal(new URL(page.url()).searchParams.get('page'), pageParam, `${path} must target page=${pageParam}`);
    }
    await page.locator(`#${pageId}.active`).waitFor({ state: 'visible' });
    assert.equal(await page.locator('.page.active').count(), 1, `${path} must mount one active page`);
    if (detail) {
      assert.equal(await page.locator('.page.active .rootnav').count(), 0, 'chat detail owns its compact top bar instead of the root nav');
      assert.equal(await page.locator('#p-chat #chatName').count(), 1, 'chat detail must own the R21 chat identity header');
    } else {
      assert.equal(await page.locator('.page.active .rootnav').count(), 1, `${path} must own one R21 rootnav`);
    }
    assert.equal(await page.locator(retired).count(), 0, `${path} must not mount retired V11/V19 DOM`);
    await noOverflow(path);
  }
  await expectR21('/chat/contacts/contacts.html', { pageParam: 'contacts', pageId: 'p-contacts' });
  assert.ok(await page.locator('#p-contacts .contact').count() >= 1, 'contacts page has directory entries');
  assert.equal(await page.locator('#p-contacts #conversationList').count(), 0, 'contacts page must not share the chat list container');

  await expectR21('/chat/moments/moments.html', { pageParam: 'moments', pageId: 'p-moments' });
  assert.equal(await page.locator('#p-moments #postList').count(), 1, 'moments page owns its timeline mount');
  assert.equal(await page.locator('#p-moments #conversationList').count(), 0);

  // a0234620 起 profile/profile.html 恢复为独立维护版 ME，不再强制跳转 R21；
  // R21 ME 面板仍随包发布，直接进入以保留其挂载/隔离断言。
  await expectR21('/chat/v21/r21.html?page=me', { pageParam: 'me', pageId: 'p-me' });
  assert.equal(await page.locator('#p-me .me-hero').count(), 1, 'R21 ME page mounts its hero');

  await page.goto(fixture.origin + '/profile/profile.html', { waitUntil: 'load' });
  await page.waitForURL(url => url.pathname.endsWith('/profile/profile.html'));
  assert.equal(await page.locator('#profileAvatar').count(), 1,
    'restored standalone archive ME renders its edit-profile entry');

  await expectR21('/chat/chat/chat-detail.html?id=isolation-a', { pageParam: null, pageId: 'p-chat', detail: true });
  assert.equal(await page.locator('#chatName').innerText(), '测试甲');
  const chatText = await page.locator('#chatStream').innerText();
  assert.match(chatText, /甲专属消息/);
  assert.doesNotMatch(chatText, /乙专属消息/, 'detail must not read another role history');
  assert.equal(await page.locator('#p-home.active').count(), 0, 'chat detail must not resurrect the home list');
  const persisted = await page.evaluate(() => ({
    a: JSON.parse(localStorage.getItem('chat_history_isolation-a') || '[]').length,
    b: JSON.parse(localStorage.getItem('chat_history_isolation-b') || '[]').length,
    roles: JSON.parse(localStorage.getItem('ai_custom_characters') || '[]').length
  }));
  assert.deepEqual(persisted, { a: 1, b: 1, roles: 2 }, 'route navigation must not drop or mix synthetic role data');

  // Static chat settings still owns its signed V19 settings view (no R34 enhancer takeover).
  await page.goto(fixture.origin + '/chat/chat/chat-settings.html?roleId=isolation-a', { waitUntil: 'load' });
  await page.locator('body.r91-v11-settings').waitFor();
  assert.equal(await page.locator('.cs-title').first().evaluate(el => getComputedStyle(el).fontSize), '9px',
    'settings keeps its signed typography');
  assert.equal(await page.locator('#archiveSettingsIndex').count(), 1);
  assert.equal(await page.locator('.page.active .rootnav').count(), 0, 'static settings must not mount the R21 shell');
  assert.equal(await page.evaluate(() => !!window.__MAOMAO_R91_CHAT_UI__), false);

  // Theme editor/store keep shared ChatBeauty ownership and never receive the R21 enhancer.
  for (const path of ['/beauty/beauty.html', '/theme-store/theme-store.html']) {
    await page.goto(fixture.origin + path);
    await page.waitForFunction(() => !!window.ChatBeauty);
    assert.equal(await page.locator('script[src*="r91-chat-ui.js"]').count(), 0, path + ' must not inject the retired enhancer');
    assert.equal(await page.locator('link[data-r91-chat-ui-css]').count(), 0);
    assert.equal(await page.evaluate(() => !!window.__MAOMAO_R91_CHAT_UI__), false);
  }

  await page.goto(fixture.origin + home);
  await homeState(2);
  assert.deepEqual(await opened(), [], 'home return must start with every row closed');
  assert.deepEqual(errors, [], 'no page errors across the isolated routes');
  await ctx.close();
});