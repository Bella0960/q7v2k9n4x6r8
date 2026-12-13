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
      const heading = document.querySelector('.archive-homebanner .archive-serif');
      const header = document.querySelector('.archive-homebanner');
      const actions = document.querySelector('.archive-actions');
      const nav = document.querySelector('.archive-v19-rootnav');
      const host = document.querySelector('.phone-mockup');
      const rows = [...document.querySelectorAll('.r91-chat-row')];
      const headingRect = heading && heading.getBoundingClientRect();
      const actionsRect = actions && actions.getBoundingClientRect();
      const navRect = nav && nav.getBoundingClientRect();
      const hostRect = host && host.getBoundingClientRect();
      const frame = {
        label, path: location.pathname,
        oldVisual: [...document.querySelectorAll('.floating-nav,.bottom-nav,.chat-bottom-bar,.chat-theme-header,.wechat-home-header')].some(el=>el.getClientRects().length>0 && getComputedStyle(el).visibility!=='hidden'),
        heading: heading ? {
          size: parseFloat(getComputedStyle(heading).fontSize),
          x: Math.round(headingRect.x),
          y: Math.round(headingRect.y),
          bottom: Math.round(headingRect.bottom),
          headerBottom: Math.round(header.getBoundingClientRect().bottom),
          actionsLeft: actionsRect ? Math.round(actionsRect.left) : null,
          overlapActions: !!(actionsRect && headingRect &&
            headingRect.right > actionsRect.left && headingRect.bottom > actionsRect.top &&
            headingRect.left < actionsRect.right && headingRect.top < actionsRect.bottom)
        } : null,
        nav: nav && host ? {
          width: Math.round(navRect.width),
          hostWidth: Math.round(hostRect.width),
          leftGap: Math.round(navRect.left - hostRect.left),
          rightGap: Math.round(hostRect.right - navRect.right),
          radius: getComputedStyle(nav).borderRadius,
          top: Math.round(navRect.top-hostRect.top), bottom: Math.round(navRect.bottom-hostRect.top),
          controls: [...nav.querySelectorAll('a,button')].map(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};}),
          left:navRect.left,right:navRect.right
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
    const tab = event.target.closest && event.target.closest('.archive-tab');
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
    // The list may replace a card between scrolling and measuring it.
    // Resolve and measure the live row in the same browser task.
    const handle = await page.waitForFunction(id => {
      const row = document.querySelector(`.r91-chat-row[data-r91-id="${id}"] .chat-slim-card`);
      const box = row?.getBoundingClientRect();
      return box?.width && box.height ? box.toJSON() : false;
    }, id);
    const box = await handle.jsonValue();
    await handle.dispose();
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
  await page.locator('.archive-tab[href$="/contacts/contacts.html"]').click();
  await page.waitForURL('**/contacts/contacts.html');
  await page.waitForTimeout(300);
  await page.locator('.archive-tab[href$="/moments/moments.html"]').click();
  await page.waitForURL('**/moments/moments.html');
  await page.waitForTimeout(300);
  await page.locator('.archive-tab[href$="/profile/profile.html"]').click();
  await page.waitForURL('**/profile/profile.html');
  await page.waitForTimeout(300);
  const departureSamples = await page.evaluate(() => JSON.parse(sessionStorage.getItem('r91_037_departure') || '[]'));
  assert.ok(departureSamples.some(sample => sample.opacity >= 0.9), `slow navigation must not hide the old page: ${JSON.stringify(departureSamples)}`);
  await page.locator('.archive-tab[href$="/chat/chat/chat.html"]').click();
  await page.waitForURL('**/chat/chat/chat.html');
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__snap('chat-tab-return'));

  const frames = await page.evaluate(() => JSON.parse(sessionStorage.getItem('r91_037_frames') || '[]'));
  const rootFrames=frames.filter(frame=>/\/(?:chat\/chat\/chat|chat\/contacts\/contacts|chat\/moments\/moments|profile\/profile)\.html$/.test(frame.path));
  assert.ok(rootFrames.length >= 4,'capture continuous root frames');
  assert.ok(rootFrames.every(frame=>!frame.oldVisual),'retired visual must not flash across navigation');
  const homeFrames = frames.filter(frame => frame.path.endsWith('/chat/chat/chat.html') && frame.heading);
  assert.ok(homeFrames.length >= 4, 'continuous navigation frames must be captured');
  for (const frame of homeFrames) {
    assert.ok(frame.heading.size >= 12 && frame.heading.size <= 14, `V19 banner typography changed: ${JSON.stringify(frame)}`);
    assert.ok(frame.heading.x >= 15, `heading lost V19 left alignment: ${JSON.stringify(frame)}`);
    assert.equal(frame.heading.overlapActions, false, `heading/actions overlapped: ${JSON.stringify(frame)}`);
    assert.ok(frame.heading.bottom <= frame.heading.headerBottom + 1, `header lost layout: ${JSON.stringify(frame)}`);
    if (frame.nav) {
      assert.ok(frame.nav.width >= frame.nav.hostWidth - 2 &&
        Math.abs(frame.nav.leftGap) <= 2 && Math.abs(frame.nav.rightGap) <= 2 &&
        frame.nav.radius === '0px' && frame.nav.top >= -1 && frame.nav.bottom <= 110, `V19 header geometry changed: ${JSON.stringify(frame)}`);
      assert.ok(frame.nav.controls.length===6,'home must expose four tabs and two actions');
      for(const [i,target] of frame.nav.controls.entries()) {
        assert.ok(target.width>=43.5 && target.height>=43.5 && target.left>=frame.nav.left-1 && target.right<=frame.nav.right+1,'header target clipped: '+JSON.stringify({frame:frame.label,target,nav:frame.nav}));
        if(i) assert.ok(frame.nav.controls[i-1].right<=target.left+1,'header controls overlap');
      }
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
  // V19 原稿把头部云端入口改成了「[ 云端消息 ]」的次要动作：衬线 10px + 中性灰 #666
  // （chat-detail.html 的 archive-v19 层规则）。断言按批准的 V19 值，不再使用旧 r91 #111。
  assert.equal(cloudStyle.color, 'rgb(102, 102, 102)');
  assert.equal(cloudStyle.decoration, 'none');
  assert.equal(cloudStyle.whiteSpace, 'nowrap');
  assert.ok(cloudStyle.height >= 28 && cloudStyle.width >= 40, 'cloud inbox should match header hit target');

  await page.goto(origin + '/chat/chat/chat-settings.html?roleId=r1', { waitUntil: 'domcontentloaded' });
  async function openMemorySettings(){
    await page.locator('#archiveSettingsIndex > summary').click();
    await page.locator('#archiveSettingsIndex .archive-settings-folder > summary').filter({hasText:'MEMORY'}).click();
    await page.locator('#walletContextPermission').waitFor();
  }
  await openMemorySettings();
  const permission = page.locator('#walletContextPermission');
  const layout = await page.evaluate(() => {
    const card = document.querySelector('.wallet-permission-card');
    const row = document.getElementById('walletPermissionRow');
    const next = document.getElementById('memCard');
    const cr = card.getBoundingClientRect(), rr = row.getBoundingClientRect(), nr = next.getBoundingClientRect();
    return { cardHeight: cr.height, rowHeight: rr.height, nextTop: nr.top, nextBottom:nr.bottom, cardTop:cr.top, cardBottom: cr.bottom,
      nextParent: next.parentElement.className, cardParent: card.parentElement.className };
  });
  assert.ok(layout.cardHeight >= 45 && layout.rowHeight >= 45, `wallet card collapsed: ${JSON.stringify(layout)}`);
  assert.ok(layout.nextTop >= layout.cardBottom - 1 || layout.nextBottom <= layout.cardTop + 1, `wallet and memory cards overlap: ${JSON.stringify(layout)}`);
  assert.match(layout.cardParent, /archive-settings-folder-body/);
  assert.equal(layout.nextParent,layout.cardParent);

  async function tapWalletPermissionRow() {
    const row = page.locator('#walletPermissionRow');
    // Use the actual scroll container, respecting the sticky header's safe area.
    await row.evaluate(el => el.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'}));
    const target = await row.evaluate(el => {
      const r = el.getBoundingClientRect();
      const stage = el.closest('.cs-stage').getBoundingClientRect();
      const header = document.querySelector('.cs-topbar').getBoundingClientRect();
      const x = Math.min(120, r.width / 2), y = 24;
      const hit = document.elementFromPoint(r.left+x,r.top+y);
      return {x,y,reachable:!!hit && el.contains(hit) && r.top+y>=header.bottom && r.top+y<stage.bottom,
        row:{top:r.top,bottom:r.bottom,width:r.width,height:r.height},headerBottom:header.bottom,stageBottom:stage.bottom,hit:hit?.className};
    });
    assert.ok(target.reachable,'wallet row must be physically tappable: '+JSON.stringify(target));
    await row.click({position:{x:target.x,y:target.y}});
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

  assert.deepEqual(errors, [], 'no unexpected page errors');
});
