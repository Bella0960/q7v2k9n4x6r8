/**
 * DELIVERY-037 real-browser regression for the phone-recording sequence:
 * chat list swipes -> tabs -> return -> detail -> settings -> wallet permission.
 *
 * Run after npm run build: node --test tests/r91-delivery-037-phone-navigation.browser.test.mjs
 * No real account data or model calls are used; only synthetic roles/messages.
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

test('DELIVERY-037 keeps V11 first frames, one swipe row, header and wallet controls stable', async (t) => {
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
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'] });
  t.after(async () => { await browser?.close(); if (ownsServer) server?.kill(); });

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 180)));
  await page.route(/\/api\/|openai|deepseek|minimax|anthropic|chat\/completions/i, route => route.abort());
  await page.route('**/chat/chat/chat-{detail,settings}.html*', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/<head[^>]*>/i, head => head +
      '<meta name="mao-account-id" content="MAO-FOUNDER000001">' +
      '<meta name="mao-account-role" content="super_admin">' +
      '<script src="/shared/js/mao-account-scope.js"><\/script>');
    await route.fulfill({ response, body });
  });

  // Delay only the full enhancement layer, not the inline critical first-frame CSS.
  await page.route('**/shared/css/r91-chat-ui.css*', async route => {
    await new Promise(r => setTimeout(r, 900));
    await route.continue();
  });
  let delayProfileDocument = true;
  await page.route('**/profile/profile.html*', async route => {
    if (delayProfileDocument) {
      delayProfileDocument = false;
      await new Promise(r => setTimeout(r, 1200));
    }
    await route.continue();
  });

  await context.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: 'r1', name: '角色一', avatar: '', persona: '测试', createdAt: 1 },
      { id: 'r2', name: '角色二', avatar: '', persona: '测试', createdAt: 2 }
    ]));
    localStorage.setItem('chat_history_r1', JSON.stringify([
      { role: 'assistant', text: '测试消息', time: 1001, mid: 'm1' }
    ]));
    try {
      window.__navFrames = JSON.parse(sessionStorage.getItem('r91_037_frames') || '[]');
    } catch { window.__navFrames = []; }
    window.__snap = function (label) {
      const heading = document.querySelector('.chat-theme-header h1');
      const header = document.querySelector('.chat-theme-header');
      const actions = document.querySelector('.chat-theme-actions');
      const nav = document.querySelector('.floating-nav');
      const host = document.querySelector('.phone-mockup');
      const rows = [...document.querySelectorAll('.r91-chat-row')];
      const headingRect = heading && heading.getBoundingClientRect();
      const actionsRect = actions && actions.getBoundingClientRect();
      const navRect = nav && nav.getBoundingClientRect();
      const hostRect = host && host.getBoundingClientRect();
      const frame = {
        label, path: location.pathname,
        heading: heading ? {
          size: parseFloat(getComputedStyle(heading).fontSize),
          x: Math.round(headingRect.x),
          y: Math.round(headingRect.y),
          bottom: Math.round(headingRect.bottom),
          headerBottom: Math.round(header.getBoundingClientRect().bottom),
          actionsLeft: actionsRect ? Math.round(actionsRect.left) : null,
          overlapActions: !!(actionsRect && headingRect &&
            headingRect.right > actionsRect.left && headingRect.bottom > actionsRect.top &&
            headingRect.left < actionsRect.right)
        } : null,
        nav: nav && host ? {
          width: Math.round(navRect.width),
          hostWidth: Math.round(hostRect.width),
          leftGap: Math.round(navRect.left - hostRect.left),
          rightGap: Math.round(hostRect.right - navRect.right),
          radius: getComputedStyle(nav).borderRadius
        } : null,
        revealed: rows.filter(row => row.classList.contains('revealed')).map(row => row.dataset.r91Id),
        actionVisible: rows.some(row => {
          const actions = row.querySelector('.r91-chat-actions');
          return actions && getComputedStyle(actions).visibility !== 'hidden' &&
            !row.classList.contains('revealed') && !row.classList.contains('r91-dragging');
        })
      };
      window.__navFrames.push(frame);
      try { sessionStorage.setItem('r91_037_frames', JSON.stringify(window.__navFrames.slice(-120))); } catch {}
    };
    document.addEventListener('DOMContentLoaded', () => {
      window.__snap('domcontentloaded');
      let n = 0;
      const timer = setInterval(() => {
        window.__snap('frame-' + (++n) * 50);
        if (n >= 24) clearInterval(timer);
      }, 50);
    });
    window.addEventListener('pageshow', () => window.__snap('pageshow'));
  document.addEventListener('click', event => {
    const tab = event.target.closest && event.target.closest('.nav-tab');
    if (!tab || !tab.getAttribute('href').includes('profile.html')) return;
    let samples = 0;
    const timer = setInterval(() => {
      try {
        const values = JSON.parse(sessionStorage.getItem('r91_037_departure') || '[]');
        values.push({ opacity: parseFloat(getComputedStyle(document.documentElement).opacity), at: Math.round(performance.now()) });
        sessionStorage.setItem('r91_037_departure', JSON.stringify(values.slice(-20)));
      } catch {}
      if (++samples >= 12) clearInterval(timer);
    }, 50);
  }, true);
  });

  async function swipe(id, dx, { rerenderAtMove = 0 } = {}) {
    const card = page.locator(`.r91-chat-row[data-r91-id="${id}"] .chat-slim-card`);
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * .8, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(box.x + box.width * .8 + dx * i / 8, y);
      if (i === rerenderAtMove) {
        await page.evaluate(() => {
          if (typeof globalThis.renderChatList !== 'function') throw new Error('renderChatList unavailable');
          globalThis.renderChatList();
        });
      }
    }
    await page.mouse.up();
    await page.waitForTimeout(320);
  }

  await page.goto(origin + '/chat/chat/chat.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.r91-chat-row[data-r91-id="r1"]');
  // The real list can asynchronously render while a finger is already moving.
  // Re-render mid-gesture and assert the replacement row, not a detached node, opens.
  await swipe('r1', -150, { rerenderAtMove: 3 });
  assert.deepEqual(await page.locator('.r91-chat-row.revealed').evaluateAll(
    rows => rows.map(row => row.dataset.r91Id)
  ), ['r1'], 'mid-swipe list rendering must not strand the gesture on a detached row');
  await swipe('r2', -150);
  assert.deepEqual(await page.locator('.r91-chat-row.revealed').evaluateAll(
    rows => rows.map(row => row.dataset.r91Id)
  ), ['r2'], 'swiping another row must close the previous row');

  // Navigate through the recorded tabs and back; sample before the delayed CSS arrives.
  await page.locator('.nav-tab[href$="/contacts/contacts.html"]').click();
  await page.waitForURL('**/contacts/contacts.html');
  await page.waitForTimeout(300);
  await page.locator('.nav-tab[href$="/moments/moments.html"]').click();
  await page.waitForURL('**/moments/moments.html');
  await page.waitForTimeout(300);
  await page.locator('.nav-tab[href$="/profile/profile.html"]').click();
  await page.waitForURL('**/profile/profile.html');
  await page.waitForTimeout(300);
  const departureSamples = await page.evaluate(() => JSON.parse(sessionStorage.getItem('r91_037_departure') || '[]'));
  assert.ok(departureSamples.some(sample => sample.opacity >= 0.9), `slow navigation must not hide the old page: ${JSON.stringify(departureSamples)}`);
  await page.locator('.nav-tab[href$="/chat/chat/chat.html"]').click();
  await page.waitForURL('**/chat/chat/chat.html');
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__snap('chat-tab-return'));

  const frames = await page.evaluate(() => JSON.parse(sessionStorage.getItem('r91_037_frames') || '[]'));
  const homeFrames = frames.filter(frame => frame.path.endsWith('/chat/chat/chat.html') && frame.heading);
  assert.ok(homeFrames.length >= 4, 'continuous navigation frames must be captured');
  for (const frame of homeFrames) {
    assert.ok(frame.heading.size >= 30, `legacy heading flashed: ${JSON.stringify(frame)}`);
    assert.ok(frame.heading.x >= 15, `heading lost V11 left alignment: ${JSON.stringify(frame)}`);
    assert.equal(frame.heading.overlapActions, false, `heading/actions overlapped: ${JSON.stringify(frame)}`);
    assert.ok(frame.heading.bottom <= frame.heading.headerBottom + 1, `header lost layout: ${JSON.stringify(frame)}`);
    if (frame.nav) {
      assert.ok(frame.nav.width >= frame.nav.hostWidth - 2 &&
        Math.abs(frame.nav.leftGap) <= 2 && Math.abs(frame.nav.rightGap) <= 2 &&
        frame.nav.radius === '0px', `legacy dock flashed: ${JSON.stringify(frame)}`);
    }
    assert.equal(frame.actionVisible, false, `native swipe actions flashed while closed: ${JSON.stringify(frame)}`);
    assert.ok(frame.revealed.length <= 1, `multiple rows open in a navigation frame: ${JSON.stringify(frame)}`);
  }

  // Returning to the list must not leave the old row open.
  assert.equal(await page.locator('.r91-chat-row.revealed').count(), 0);

  await page.goto(origin + '/chat/chat/chat-detail.html?id=r1', { waitUntil: 'domcontentloaded' });
  const cloud = page.locator('#cloudRoleInbox');
  await cloud.waitFor({ state: 'visible' });
  const cloudStyle = await cloud.evaluate(el => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return { color: style.color, decoration: style.textDecorationLine, whiteSpace: style.whiteSpace,
      height: rect.height, width: rect.width };
  });
  assert.equal(cloudStyle.color, 'rgb(17, 17, 17)');
  assert.equal(cloudStyle.decoration, 'none');
  assert.equal(cloudStyle.whiteSpace, 'nowrap');
  assert.ok(cloudStyle.height >= 28 && cloudStyle.width >= 40, 'cloud inbox should match header hit target');

  await page.goto(origin + '/chat/chat/chat-settings.html?roleId=r1', { waitUntil: 'domcontentloaded' });
  const permission = page.locator('#walletContextPermission');
  await permission.waitFor();
  const layout = await page.evaluate(() => {
    const card = document.querySelector('.wallet-permission-card');
    const row = document.getElementById('walletPermissionRow');
    const next = document.getElementById('memCard');
    const cr = card.getBoundingClientRect(), rr = row.getBoundingClientRect(), nr = next.getBoundingClientRect();
    return { cardHeight: cr.height, rowHeight: rr.height, nextTop: nr.top, cardBottom: cr.bottom,
      nextParent: next.parentElement.className, cardParent: card.parentElement.className };
  });
  assert.ok(layout.cardHeight >= 60 && layout.rowHeight >= 60, `wallet card collapsed: ${JSON.stringify(layout)}`);
  assert.ok(layout.nextTop >= layout.cardBottom - 1, `wallet and memory cards overlap: ${JSON.stringify(layout)}`);
  assert.match(layout.cardParent, /settings-list/);

  await page.locator('#walletPermissionRow').scrollIntoViewIfNeeded();
  await page.locator('#walletPermissionRow').click({ position: { x: 120, y: 24 } });
  await page.waitForTimeout(150);
  assert.equal(await permission.isChecked(), true, 'one row tap must grant once');
  const grant = await page.evaluate(() => {
    const key = 'phone_wallet_context:' + JSON.stringify(['MAO-FOUNDER000001', 'r1']);
    return JSON.parse(localStorage.getItem(key) || 'null');
  });
  assert.deepEqual(grant, { accountId: 'MAO-FOUNDER000001', roleId: 'r1', enabled: true });
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await page.locator('#walletContextPermission').isChecked(), true, 'grant must survive reload');
  await page.locator('#walletPermissionRow').scrollIntoViewIfNeeded();
  await page.locator('#walletPermissionRow').click({ position: { x: 120, y: 24 } });
  await page.waitForTimeout(150);
  assert.equal(await page.locator('#walletContextPermission').isChecked(), false, 'row tap must revoke');
  assert.equal(await page.evaluate(() => {
    const key = 'phone_wallet_context:' + JSON.stringify(['MAO-FOUNDER000001', 'r1']);
    return JSON.parse(localStorage.getItem(key)).enabled;
  }), false);

  assert.deepEqual(errors, [], 'no unexpected page errors');
});
