/**
 * DELIVERY-037 (current R34/R21 contract) real-browser regression for the phone
 * navigation sequence: one active swipe row -> root tabs/routed pages -> home
 * return -> detail identity -> settings -> wallet permission.
 *
 * The signed R34 home and R21 shell are the only formal surfaces exercised.
 * No real account data or model calls are used; only synthetic roles/messages.
 *
 * Run after npm run build:
 *   node --test tests/r91-delivery-037-phone-navigation.browser.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { chromium } from 'playwright';

const PORT = Number(process.env.R91_037_QA_PORT || 34437);
const origin = process.env.R91_037_QA_ORIGIN || `http://127.0.0.1:${PORT}`;
const ownsServer = !process.env.R91_037_QA_ORIGIN;
let server;
let browser;

test('DELIVERY-037 keeps R34 home swipe/navigation, R21 routes and wallet controls stable', { timeout: 120000 }, async (t) => {
  if (ownsServer) {
    server = spawn(process.execPath, [
      'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1',
      '--port', String(PORT), '--strictPort'
    ], { cwd: process.cwd(), stdio: 'ignore' });
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) assert.fail('vite preview exited early; run npm run build first');
      try { if ((await fetch(origin + '/chat/chat/chat.html')).ok) break; } catch {}
      await new Promise(r => setTimeout(r, 150));
    }
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
    args: ['--no-sandbox']
  });
  t.after(async () => { await browser?.close(); if (ownsServer) server?.kill(); });

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, serviceWorkers: 'block', reducedMotion: 'reduce'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 180)));
  await page.route(/\/api\/|openai|deepseek|minimax|anthropic|chat\/completions/i, route => route.abort());
  let identityProbes = 0;
  await page.route(url => url.pathname === '/api/accounts/me', async route => {
    if (route.request().method() !== 'GET') return route.abort();
    identityProbes++;
    await route.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } }) });
  });
  await page.route(/\/chat\/(?:chat\/chat-(?:detail|settings)|v21\/(?:home|r21))\.html/, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/<head[^>]*>/i, head => head +
      '<meta name="mao-account-id" content="MAO-FOUNDER000001">' +
      '<meta name="mao-account-role" content="super_admin">' +
      '<script src="/shared/js/mao-account-scope.js"><\/script>');
    await route.fulfill({ response, body });
  });

  await context.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'r1', name: '角色一', avatar: '', persona: '测试', createdAt: 1 },
      { id: 'r2', name: '角色二', avatar: '', persona: '测试', createdAt: 2 }
    ]));
    localStorage.setItem('chat_history_r1', JSON.stringify([
      { role: 'assistant', type: 'text', text: '测试消息', time: 1001, mid: 'm1' }
    ]));
  });

  const legacySelector = '.archive-v19-rootnav,.floating-nav,.bottom-nav,.chat-bottom-bar,.chat-theme-header,.wechat-home-header,.r91-chat-row';
  async function assertNoHorizontalOverflow(label) {
    const state = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      innerWidth: window.innerWidth
    }));
    assert.ok(state.scrollWidth <= state.innerWidth + 1 && state.bodyScrollWidth <= state.innerWidth + 1,
      `${label} must not overflow horizontally: ${JSON.stringify(state)}`);
  }
  async function rootNavState() {
    return page.evaluate(() => {
      const nav = document.querySelector('.page.active .rootnav') || document.querySelector('.rootnav');
      const nr = nav?.getBoundingClientRect();
      const buttons = nav ? [...nav.querySelectorAll('button')].map(b => {
        const r = b.getBoundingClientRect();
        return {
          text: b.textContent.trim(), cls: b.className,
          left: r.left, right: r.right, top: r.top, bottom: r.bottom,
          width: r.width, height: r.height
        };
      }) : [];
      return {
        hasNav: !!nav, navLeft: nr?.left, navRight: nr?.right, navTop: nr?.top, navBottom: nr?.bottom,
        buttons,
        legacyCount: document.querySelectorAll('.archive-v19-rootnav,.floating-nav,.bottom-nav,.chat-bottom-bar,.chat-theme-header,.wechat-home-header').length
      };
    });
  }
  function assertRootNavGeometry(state, label) {
    assert.equal(state.hasNav, true, `${label}: root navigation missing`);
    assert.equal(state.legacyCount, 0, `${label}: retired visual shell present`);
    assert.ok(state.buttons.length >= 5 && state.buttons.length <= 6, `${label}: root nav must expose four tabs and its page actions`);
    assert.deepEqual(state.buttons.slice(0, 4).map(b => b.text), ['CHATS', 'CONTACTS', 'MOMENTS', 'ME']);
    for (const [i, target] of state.buttons.entries()) {
      assert.ok(target.width >= 10 && target.height >= 30, `${label}: control collapsed ${JSON.stringify(target)}`);
      assert.ok(target.left >= state.navLeft - 1 && target.right <= state.navRight + 1 &&
        target.top >= state.navTop - 1 && target.bottom <= state.navBottom + 1,
        `${label}: control clipped ${JSON.stringify({ target, state })}`);
      if (i) assert.ok(state.buttons[i - 1].right <= target.left + 1, `${label}: root controls overlap`);
    }
  }

  // Legacy entry must land on the signed R34 home without any retired shell.
  await page.goto(origin + '/chat/chat/chat.html', { waitUntil: 'load' });
  await page.waitForURL(url => url.pathname.endsWith('/chat/v21/home.html'));
  await page.locator('#conversationList .archive-swipe[data-conversation="r1"]').waitFor({ state: 'visible' });
  await page.locator('#conversationList .archive-swipe[data-conversation="r2"]').waitFor({ state: 'visible' });
  const homeState = await rootNavState();
  assertRootNavGeometry(homeState, 'R34 home');
  assert.deepEqual(homeState.buttons.map(b => b.text), ['CHATS', 'CONTACTS', 'MOMENTS', 'ME', '[ SEARCH ]', '[ ADD ]']);
  assert.equal(homeState.buttons[0].cls, 'active');
  const homeText = await page.locator('#conversationList').innerText();
  assert.match(homeText, /角色一/);
  assert.match(homeText, /测试消息/);
  assert.match(homeText, /角色二/);
  assert.equal(await page.locator(legacySelector).count(), 0, 'R34 home must not reuse retired V11/V19 DOM');
  await assertNoHorizontalOverflow('R34 home');

  // Real mouse/pointer swipe: one row open, second closes first, fresh render closes stale rows.
  async function swipe(id, dx) {
    const card = page.locator(`.archive-swipe[data-conversation="${id}"] .conversation`);
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    assert.ok(box && box.width > 0 && box.height > 0, `${id} row must be measurable`);
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * .8, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(box.x + box.width * .8 + dx * i / 8, y);
    }
    await page.mouse.up();
    await page.waitForTimeout(320);
  }
  const opened = () => page.locator('#conversationList .archive-swipe.swiped').evaluateAll(
    rows => rows.map(row => row.dataset.conversation)
  );
  await swipe('r1', -150);
  assert.deepEqual(await opened(), ['r1'], 'swiping r1 opens exactly its native action tray');
  const actionsState = await page.locator('.archive-swipe.swiped .swipe-actions').evaluate(el => ({
    inert: el.inert, buttons: [...el.querySelectorAll('button')].map(b => b.textContent.trim())
  }));
  assert.equal(actionsState.inert, false);
  // r1 has an unread assistant message and no read pointer, so the swipe
  // action offers READ (mark read), not UNREAD.
  assert.deepEqual(actionsState.buttons.map(label => label.replace(/^\[ | \]$/g, '')), ['PIN', 'READ', 'DELETE']);
  await swipe('r2', -150);
  assert.deepEqual(await opened(), ['r2'], 'swiping another row must close the previous row');
  await page.evaluate(() => window.renderHome());
  await page.locator('#conversationList .archive-swipe[data-conversation="r1"]').waitFor({ state: 'visible' });
  assert.deepEqual(await opened(), [], 'a fresh list render must not preserve an orphaned swipe state');
  await swipe('r1', -150);
  await page.locator('.archive-swipe.swiped .conversation').click();
  await page.waitForTimeout(150);
  assert.deepEqual(await opened(), [], 'tapping an open row closes it instead of opening chat');

  // Navigate through the current root tabs and back to home.
  const activePageId = () => page.locator('.page.active').getAttribute('id');
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts);
  const rootToken=await page.evaluate(()=>window.__r91RootToken=crypto.randomUUID());
  await page.getByRole('button', { name: 'CONTACTS', exact: true }).click();
  await page.waitForURL(url => url.pathname.endsWith('/chat/v21/home.html') && url.searchParams.get('page') === 'contacts');
  await page.locator('#p-contacts.active .contact-directory .folder-head').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(()=>window.__r91RootToken),rootToken,'contacts is the actual same-document root');
  assert.equal(await page.locator('#p-home').evaluate(e=>e.inert),true);
  assertRootNavGeometry(await rootNavState(), 'R34 local contacts');
  assert.equal((await rootNavState()).buttons.find(b => b.cls === 'active')?.text, 'CONTACTS');
  await assertNoHorizontalOverflow('R34 local contacts');
  await page.getByRole('button', { name: 'CHATS', exact: true }).click();
  await page.locator('#p-home.active .conversation').first().waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>window.__r91RootToken),rootToken,'return to CHATS keeps the original document');
  assert.equal(await page.locator('#p-contacts').evaluate(e=>e.inert),true);
  await page.getByRole('button', {name:'CONTACTS',exact:true}).click();
  await page.locator('#p-contacts.active .contact-directory .folder-head').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>window.__r91RootToken),rootToken);

  await page.getByRole('button', { name: 'MOMENTS', exact: true }).click();
  await page.locator('#p-moments.active').waitFor({ state: 'visible' });
  assert.equal(await activePageId(), 'p-moments');
  assert.equal(await page.evaluate(()=>window.__r91RootToken),rootToken,'Moments keeps the original document');
  assert.equal((await rootNavState()).buttons.find(b => b.cls === 'active')?.text, 'MOMENTS');
  assertRootNavGeometry(await rootNavState(), 'R21 moments');
  await assertNoHorizontalOverflow('R21 moments');

  await page.getByRole('button', { name: 'ME', exact: true }).click();
  await page.locator('#p-me.active').waitFor({ state: 'visible' });
  assert.equal(await activePageId(), 'p-me');
  assert.equal(await page.evaluate(()=>window.__r91RootToken),rootToken,'Me keeps the original document');
  assert.equal((await rootNavState()).buttons.find(b => b.cls === 'active')?.text, 'ME');
  assertRootNavGeometry(await rootNavState(), 'R21 me');
  await assertNoHorizontalOverflow('R21 me');

  await page.getByRole('button', { name: 'CHATS', exact: true }).click();
  await page.waitForURL(url => url.pathname.endsWith('/chat/v21/home.html'));
  await page.locator('#conversationList .archive-swipe[data-conversation="r1"]').waitFor({ state: 'visible' });
  assert.deepEqual(await opened(), [], 'returning to the list must not leave the old row open');
  assertRootNavGeometry(await rootNavState(), 'R34 home return');
  assert.equal(await page.evaluate(()=>window.__r91RootToken),rootToken,'all four authorized root tabs keep one actual document');

  // Root actions are real controls, not decoration.
  await page.getByRole('button', { name: '[ SEARCH ]', exact: true }).click();
  await page.locator('#overlay.active #overlaySearch').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.locator('#overlay').waitFor({ state: 'hidden' });

  // Direct legacy detail entry must land on the formal R21 chat with the right role/history.
  await page.goto(origin + '/chat/chat/chat-detail.html?id=r1', { waitUntil: 'load' });
  await page.waitForURL(url => url.pathname.endsWith('/chat/v21/r21.html') && url.searchParams.get('id') === 'r1');
  await page.locator('#p-chat.active').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#chatName').innerText(), '角色一');
  await page.locator('#chatStream .msg').first().waitFor({ state: 'visible' });
  assert.match(await page.locator('#chatStream').innerText(), /测试消息/);
  assert.equal(await page.locator('#cloudRoleInbox,.archive-v19-rootnav,.r91-chat-row').count(), 0,
    'retired V19 inbox/header/row DOM must not return on R21 detail');
  await assertNoHorizontalOverflow('R21 detail');

  await page.goto(origin + '/chat/chat/chat-settings.html?roleId=r1', { waitUntil: 'domcontentloaded' });
  async function openMemorySettings() {
    await page.waitForFunction(() => !document.body?.inert);
    await page.locator('#archiveSettingsIndex > summary').click();
    await page.locator('#archiveSettingsIndex .archive-settings-folder > summary').filter({ hasText: 'MEMORY' }).click();
    await page.locator('#walletContextPermission').waitFor();
  }
  await openMemorySettings();
  const permission = page.locator('#walletContextPermission');
  const layout = await page.evaluate(() => {
    const card = document.querySelector('.wallet-permission-card');
    const row = document.getElementById('walletPermissionRow');
    const next = document.getElementById('memCard');
    const cr = card.getBoundingClientRect(), rr = row.getBoundingClientRect(), nr = next.getBoundingClientRect();
    return {
      cardHeight: cr.height, rowHeight: rr.height, nextTop: nr.top, nextBottom: nr.bottom,
      cardTop: cr.top, cardBottom: cr.bottom,
      nextParent: next.parentElement.className, cardParent: card.parentElement.className
    };
  });
  assert.ok(layout.cardHeight >= 45 && layout.rowHeight >= 45, `wallet card collapsed: ${JSON.stringify(layout)}`);
  assert.ok(layout.nextTop >= layout.cardBottom - 1 || layout.nextBottom <= layout.cardTop + 1, `wallet and memory cards overlap: ${JSON.stringify(layout)}`);
  assert.match(layout.cardParent, /archive-settings-folder-body/);
  assert.equal(layout.nextParent, layout.cardParent);

  async function tapWalletPermissionRow() {
    const row = page.locator('#walletPermissionRow');
    await row.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
    const target = await row.evaluate(el => {
      const r = el.getBoundingClientRect();
      const stage = el.closest('.cs-stage').getBoundingClientRect();
      const header = document.querySelector('.cs-topbar').getBoundingClientRect();
      const x = Math.min(120, r.width / 2), y = 24;
      const hit = document.elementFromPoint(r.left + x, r.top + y);
      return {
        x, y, reachable: !!hit && el.contains(hit) && r.top + y >= header.bottom && r.top + y < stage.bottom,
        row: { top: r.top, bottom: r.bottom, width: r.width, height: r.height },
        headerBottom: header.bottom, stageBottom: stage.bottom, hit: hit?.className
      };
    });
    assert.ok(target.reachable, 'wallet row must be physically tappable: ' + JSON.stringify(target));
    await row.click({ position: { x: target.x, y: target.y } });
  }
  await tapWalletPermissionRow();
  await page.waitForTimeout(150);
  assert.equal(await permission.isChecked(), true, 'one row tap must grant once');
  const grant = await page.evaluate(() => {
    const key = 'phone_wallet_context:' + JSON.stringify(['MAO-FOUNDER000001', 'r1']);
    return JSON.parse(localStorage.getItem(key) || 'null');
  });
  assert.deepEqual(grant, { accountId: 'MAO-FOUNDER000001', roleId: 'r1', enabled: true });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openMemorySettings();
  assert.equal(await page.locator('#walletContextPermission').isChecked(), true, 'grant must survive reload');
  await tapWalletPermissionRow();
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#walletContextPermission').isChecked(), false, 'row tap must revoke');
  assert.equal(await page.evaluate(() => {
    const key = 'phone_wallet_context:' + JSON.stringify(['MAO-FOUNDER000001', 'r1']);
    return JSON.parse(localStorage.getItem(key)).enabled;
  }), false);

  assert.ok(identityProbes > 0, 'synthetic identity probe must run');
  assert.deepEqual(errors, [], 'no unexpected page errors');
});