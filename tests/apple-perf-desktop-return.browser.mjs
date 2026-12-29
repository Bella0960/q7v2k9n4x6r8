// Apple-perf regression: desktop-return routing + conversation-row rendering.
//
// Covers the behavior contract only. It does NOT prove a speed-up and does
// NOT prove BFCache revival: Playwright WebKit/Chromium reload the desktop
// on history.back() instead of reviving it, so any return-speed benefit on
// iOS Safari remains NOT VERIFIED until checked on a real device.
//
// Run (source tree):  ENGINE=webkit|chromium node tests/apple-perf-desktop-return.browser.mjs
// Run (built dist):   DIST=dist ENGINE=webkit node tests/apple-perf-desktop-return.browser.mjs
// WEBKIT_EXEC may point at a local WebKit pw_run.sh when the bundled build
// cannot launch on the host.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';

const engine = process.env.ENGINE === 'webkit' ? 'webkit' : 'chromium';

async function startServer() {
  if (process.env.DIST) {
    const { startPwaBuiltServer } = await import('./helpers/pwa-built-server.mjs');
    return startPwaBuiltServer({ root: process.env.DIST });
  }
  const root = path.resolve(process.env.APPLE_PERF_ROOT || path.join(import.meta.dirname, '..'));
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon' };
  const server = http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
    catch { res.writeHead(400).end(); return; }
    if (pathname === '/') pathname = '/index.html';
    const file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (error, bytes) => {
      if (error) { res.writeHead(404, { 'Cache-Control': 'no-store' }).end(); return; }
      res.writeHead(200, {
        'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      }).end(bytes);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }),
  };
}

const server = await startServer();
const browser = await (engine === 'webkit' ? webkit : chromium).launch(
  engine === 'webkit' && process.env.WEBKIT_EXEC ? { executablePath: process.env.WEBKIT_EXEC } : {});

const seed = count => {
  try {
    if (localStorage.getItem('apple_perf_seeded')) return;
    const chars = [];
    for (let i = 0; i < count; i++) {
      const id = 'bench-char-' + i;
      chars.push({ id, name: '角色' + i, avatar: '' });
      const msgs = [];
      for (let j = 0; j < 20; j++) {
        msgs.push({ id: id + '-' + j, role: 'assistant', content: '历史消息内容预览文本' + j, timestamp: Date.now() - j * 60000 });
      }
      localStorage.setItem('chat_history_' + id, JSON.stringify(msgs));
    }
    localStorage.setItem('ai_custom_characters', JSON.stringify(chars));
    localStorage.setItem('chat_pin_bench-char-0', 'true');
    localStorage.setItem('r91_unread_bench-char-1', '1');
    localStorage.setItem('apple_perf_seeded', '1');
  } catch (error) {}
};

async function newPage(count) {
  const ctx = await browser.newContext({
    ...devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'],
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  });
  await ctx.route('**/*', route =>
    route.request().url().startsWith(server.origin + '/') ? route.continue() : route.abort());
  if (count) await ctx.addInitScript(seed, count);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message.slice(0, 160)));
  return { ctx, page, errors };
}

async function hit(page, selector) {
  const handle = await page.waitForFunction(sel => {
    for (const e of document.querySelectorAll(sel)) {
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (r.width && r.height && !e.closest('[inert]') && e.contains(document.elementFromPoint(x, y))) return { x, y };
    }
  }, selector, { timeout: 20000 });
  return handle.jsonValue();
}
async function tap(page, selector) {
  const { x, y } = await hit(page, selector);
  await page.touchscreen.tap(x, y);
}
async function openChatFromDesktop(page) {
  await page.goto(server.origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await tap(page, '[data-drag="app_chat"]');
  await page.waitForURL('**/chat/v21/home.html');
  await hit(page, '.r21-desktop-return');
}
async function expectDesktop(page) {
  await page.waitForURL('**/index.html');
  await hit(page, '[data-drag="app_chat"]');
  await page.waitForFunction(() => sessionStorage.getItem('mao:from-desktop') === null,
    null, { timeout: 10000 }).catch(() => {
      throw new Error('desktop-return mark must be consumed or cleared on desktop load');
    });
}

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log('ok', name);
}

try {
  await check('desktop->chat list->return lands desktop, mark consumed, no extra history entry', async () => {
    const { ctx, page, errors } = await newPage(3);
    await openChatFromDesktop(page);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('mao:from-desktop')), '/chat/v21/home.html');
    const histBefore = await page.evaluate(() => history.length);
    await tap(page, '.r21-desktop-return');
    await expectDesktop(page);
    const histAfter = await page.evaluate(() => history.length);
    assert.ok(histAfter <= histBefore,
      `return from a desktop-launched list must not push a new entry (${histBefore} -> ${histAfter})`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('deep: desktop->list->conversation->in-app back->list->return lands desktop', async () => {
    const { ctx, page, errors } = await newPage(3);
    await openChatFromDesktop(page);
    await page.waitForFunction(() => document.querySelectorAll('#conversationList .archive-swipe').length >= 3);
    await tap(page, '#conversationList .archive-swipe .conversation');
    await page.waitForURL('**/chat/v21/r21.html*');
    await hit(page, '.page.active [onclick="backPage()"]');
    await tap(page, '.page.active [onclick="backPage()"]');
    // In-app back replaces the conversation entry with the list; its
    // referrer is the conversation page, so the return must take the safe
    // URL fallback and still land on the desktop, never back in the chat.
    await page.waitForURL('**/chat/v21/home.html');
    await hit(page, '.r21-desktop-return');
    await tap(page, '.r21-desktop-return');
    await expectDesktop(page);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('deep: desktop->list->conversation->history back->list->return lands desktop', async () => {
    const { ctx, page, errors } = await newPage(3);
    await openChatFromDesktop(page);
    await page.waitForFunction(() => document.querySelectorAll('#conversationList .archive-swipe').length >= 3);
    await tap(page, '#conversationList .archive-swipe .conversation');
    await page.waitForURL('**/chat/v21/r21.html*');
    await hit(page, '.page.active [onclick="backPage()"]');
    await page.goBack();
    await page.waitForURL('**/chat/v21/home.html');
    await hit(page, '.r21-desktop-return');
    const histBefore = await page.evaluate(() => history.length);
    await tap(page, '.r21-desktop-return');
    await expectDesktop(page);
    assert.ok(await page.evaluate(() => history.length) <= histBefore,
      'return after history-back to the list must not push a new entry');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('deep-link chat return falls back to desktop URL', async () => {
    const { ctx, page } = await newPage(3);
    await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
    await tap(page, '.r21-desktop-return');
    await expectDesktop(page);
    await ctx.close();
  });

  // Settings does not load native-feel/home-indicator, so its title link
  // is an ordinary href return: it lands on the desktop and pushes an
  // entry. No BFCache claim is made for settings; the stale launch mark
  // must be cleared by the desktop on load instead of leaking onward.
  await check('desktop->settings->title link returns desktop via href, stale mark cleared', async () => {
    const { ctx, page, errors } = await newPage(0);
    await page.goto(server.origin + '/index.html', { waitUntil: 'domcontentloaded' });
    const pg = await page.locator('[data-drag="app_settings"]').evaluate(e => e.closest('.home-page')?.dataset.page);
    if (pg != null && await page.locator('.dot.active').getAttribute('data-page') !== pg) {
      await tap(page, `.page-dots [data-page="${pg}"]`);
      await page.waitForFunction(n => Math.abs(homeScreen.scrollLeft - homeScreen.clientWidth * n) < 2,
        Number(pg)).catch(() => {});
    }
    await tap(page, '[data-drag="app_settings"]');
    await page.waitForURL('**/settings/settings.html');
    await hit(page, '.lp-item');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('mao:from-desktop')), '/settings/settings.html');
    const histBefore = await page.evaluate(() => history.length);
    await tap(page, '.lp-title');
    await expectDesktop(page);
    assert.equal(await page.evaluate(() => history.length), histBefore + 1,
      'settings title return is a plain href navigation (no home-indicator on that page)');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  await check('long list: rows keep exact height, + spine/badge/swipe paint, no scroll jump', async () => {
    const { ctx, page, errors } = await newPage(60);
    await page.goto(server.origin + '/chat/v21/home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('#conversationList .archive-swipe').length >= 60);
    await page.waitForTimeout(600);

    const layout = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#conversationList .archive-swipe')];
      const scroller = rows[0].closest('.scroll') || document.scrollingElement;
      const badge = document.querySelector('.swipe-badge');
      const badgeRect = badge?.getBoundingClientRect();
      return {
        rows: rows.length,
        // Skipped (off-screen) rows must measure the same as rendered ones:
        // a wrong contain-intrinsic-size shows up here as a second height.
        heights: [...new Set(rows.map(r => Math.round(r.getBoundingClientRect().height * 10) / 10))],
        clipVisibility: getComputedStyle(rows[0].querySelector('.swipe-clip')).contentVisibility,
        // The row wrapper carries the "+" spine pseudo-element outside its
        // box; content-visibility there would paint-clip it away.
        rowVisibility: getComputedStyle(rows[0]).contentVisibility,
        scrollHeight: scroller.scrollHeight,
        badgeText: badge?.textContent || null,
        badgeInsideRow: !!badgeRect && badgeRect.width > 0 &&
          badgeRect.left >= rows[0].getBoundingClientRect().left &&
          badgeRect.right <= rows[0].getBoundingClientRect().right,
        unreadRows: document.querySelectorAll('#conversationList .conversation.unread').length,
      };
    });
    assert.equal(layout.rows, 60);
    assert.deepEqual(layout.heights, [77], `every row (rendered or skipped) must be 77px, got ${layout.heights}`);
    assert.equal(layout.clipVisibility, 'auto', 'off-screen row content must be skippable');
    assert.notEqual(layout.rowVisibility, 'auto', 'row wrapper must not clip the + spine marker');
    assert.equal(layout.badgeText, '[ PINNED ]');
    assert.equal(layout.badgeInsideRow, true, 'pinned badge must paint inside its row');
    assert.ok(layout.unreadRows > 0, 'unread rows must keep their unread styling hook');

    // Pixel proof the "+" spine marker still paints left of a rendered row.
    const rowBox = await page.evaluate(() => {
      const r = document.querySelectorAll('#conversationList .archive-swipe')[2].getBoundingClientRect();
      return { x: r.x, y: r.y, height: r.height };
    });
    const shot = (await page.screenshot()).toString('base64');
    const plusPixels = await page.evaluate(async ({ shot, rowBox }) => {
      const img = new Image();
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = 'data:image/png;base64,' + shot; });
      const scale = img.naturalWidth / window.innerWidth;
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      const g = canvas.getContext('2d');
      g.drawImage(img, 0, 0);
      const cy = (rowBox.y + rowBox.height / 2) * scale;
      let dark = 0;
      // Horizontal arm of the "+" (centered 34.5px left of the row),
      // excluding only the vertical spine columns it crosses.
      for (let x = (rowBox.x - 40) * scale; x < (rowBox.x - 29) * scale; x++) {
        if (x > (rowBox.x - 35.5) * scale && x < (rowBox.x - 33.5) * scale) continue;
        for (let y = cy - 2.5 * scale; y < cy + 2.5 * scale; y++) {
          const [r, gg, b] = g.getImageData(Math.round(x), Math.round(y), 1, 1).data;
          if ((r + gg + b) / 3 < 230) dark++;
        }
      }
      return dark;
    }, { shot, rowBox });
    assert.ok(plusPixels >= 6, `+ spine marker must paint (dark pixels in its arm: ${plusPixels})`);

    // Swipe-open a rendered row: conversation slides, actions become
    // hit-testable and paint inside the row box.
    const swipe = await page.evaluate(async () => {
      const row = document.querySelectorAll('#conversationList .archive-swipe')[1];
      row.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 150));
      row.classList.add('swiped');
      row.querySelector('.swipe-actions').inert = false;
      await new Promise(r => setTimeout(r, 450));
      const conv = row.querySelector('.conversation');
      const actions = [...row.querySelectorAll('.swipe-actions button')];
      const rowRect = row.getBoundingClientRect();
      return {
        transform: getComputedStyle(conv).transform,
        labels: actions.map(b => b.textContent.trim()),
        actionsHit: actions.map(b => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.left >= rowRect.left - 1 && r.right <= rowRect.right + 1 &&
            b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }),
      };
    });
    assert.match(swipe.transform, /matrix\(1, 0, 0, 1, -\d+(\.\d+)?, 0\)/,
      `swiped conversation must slide left, got ${swipe.transform}`);
    assert.deepEqual(swipe.labels, ['[ PIN ]', '[ READ ]', '[ DELETE ]']);
    assert.deepEqual(swipe.actionsHit, [true, true, true], 'swipe actions must be visible and hit-testable');

    // Scroll the whole list: total height and in-view anchors must not jump
    // as skipped rows render (the old 77px intrinsic size drifted ~4px/step).
    const jump = await page.evaluate(async () => {
      const rows = [...document.querySelectorAll('#conversationList .archive-swipe')];
      const scroller = rows[0].closest('.scroll') || document.scrollingElement;
      scroller.scrollTop = 0;
      await new Promise(r => setTimeout(r, 200));
      const heights = [scroller.scrollHeight];
      let maxDrift = 0;
      for (let i = 0; i < 40; i++) {
        const anchor = rows[Math.min(rows.length - 1, Math.floor(scroller.scrollTop / 77) + 12)];
        const beforeTop = anchor.getBoundingClientRect().top;
        const beforeScroll = scroller.scrollTop;
        scroller.scrollTop += 600;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise(r => setTimeout(r, 30));
        heights.push(scroller.scrollHeight);
        const drift = Math.abs(anchor.getBoundingClientRect().top - (beforeTop - (scroller.scrollTop - beforeScroll)));
        if (drift > maxDrift) maxDrift = drift;
        if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) break;
      }
      scroller.scrollTop = 0;
      await new Promise(r => setTimeout(r, 200));
      return { first: heights[0], min: Math.min(...heights), max: Math.max(...heights),
        maxDrift: Math.round(maxDrift * 10) / 10, finalTop: scroller.scrollTop };
    });
    assert.ok(jump.max - jump.min <= 2,
      `scrollHeight must stay stable while scrolling (min ${jump.min}, max ${jump.max})`);
    assert.ok(jump.maxDrift <= 1, `in-view rows must not jump while scrolling (max drift ${jump.maxDrift}px)`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  console.log(engine, 'passed', passed, '/6');
} finally {
  await browser.close();
  await server.close();
}
