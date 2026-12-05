/** Real Chromium smoke against the built Vite app (not a stand-alone fixture).
 * Run after npm run build. The script starts its own local preview; no live API/data.
 * BASE_URL may override only with a pre-existing localhost server.
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.CHAT_UI_QA_PORT || 34279);
const base = process.env.BASE_URL || 'http://127.0.0.1:' + PORT + '/';
const parsedBase = new URL(base);
if (parsedBase.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(parsedBase.hostname)) {
  throw new Error('CHAT-UI-001 browser smoke only accepts a local preview origin');
}

let server, browser;
async function startPreview() {
  if (process.env.BASE_URL) return;
  const vite = new URL('../node_modules/vite/bin/vite.js', import.meta.url);
  server = spawn(process.execPath,
    [vite.pathname, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  const endpoint = new URL('chat/chat/chat.html', base);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error('Local Vite preview exited early');
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(600) });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('Local Vite preview did not become ready');
}

try {
  await startPreview();
  browser = await chromium.launch({ headless: true,
    ...(process.env.MAOMAO_CHROMIUM_PATH
      ? { executablePath: process.env.MAOMAO_CHROMIUM_PATH } : {}),
    args: ['--no-sandbox'] });
  for (const width of [375, 390, 430, 1280]) {
    for (const theme of ['default', 'imessage']) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        isMobile: width <= 430, hasTouch: width <= 430,
        serviceWorkers: 'block'
      });
      // Never call any production/QA AI, account, push or wallet endpoint.
      await context.route('**/*', route =>
        route.request().url().startsWith(parsedBase.origin + '/')
          ? route.continue() : route.abort());
      await context.addInitScript(themePreset => {
        localStorage.setItem('maomao_chat_theme_preset', themePreset);
        localStorage.setItem('chat_summary_auto_light-qa', '0');
        localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'light-qa', name: '测试角色' }]));
        localStorage.setItem('chat_history_light-qa', JSON.stringify(Array.from({ length: 30 }, (_, i) => ({
          role: i % 2 ? 'user' : 'received',
          text: i === 28 ? '长消息用于检查换行。'.repeat(20) : '测试消息 ' + i,
          time: Date.now() - 60000 + i * 1000
        }))));
      }, theme);
      const page = await context.newPage();
      const safeBottom = width <= 430 ? 34 : 0;
      if (safeBottom) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: safeBottom } });
      }
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      try {
        for (const path of ['chat/chat/chat.html', 'chat/chat/chat-detail.html?id=light-qa']) {
          await page.goto(new URL(path, base).href);
          await page.waitForTimeout(650);
          const shell = page.locator('.phone-mockup');
          assert.equal(await shell.evaluate(e => getComputedStyle(e).borderTopWidth), '0px');
          assert.equal(await shell.evaluate(e => getComputedStyle(e).boxShadow), 'none');
          assert.equal(await page.locator('.phone-mockup > .status-bar').evaluate(e => getComputedStyle(e).display), 'none', 'native system chrome, not a fake status bar');
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal scroll');
        }

        // A page shell alone is not sufficient: verify the actual character and both directions of history.
        await page.waitForFunction(() => {
          const title = document.getElementById('chat-title');
          return title && title.textContent.trim() === '测试角色' && document.querySelectorAll('#chat-messages .msg-row').length >= 20;
        }, null, { timeout: 5000 });
        assert.ok(await page.locator('#chat-messages .msg-row.sent').count() >= 8, 'seeded sent messages must render');
        assert.ok(await page.locator('#chat-messages .msg-row.received').count() >= 8, 'seeded received messages must render');
        const shellBox = await page.locator('.phone-mockup').boundingBox();
        const header = await page.locator('.chat-header').boundingBox();
        assert.ok(header.y - shellBox.y < 30, 'header must start near top, not under fake status area');
        assert.ok(header.height < 96, 'header must stay slim');
        if (theme === 'imessage') {
          assert.equal(await page.locator('.chat-title-box').evaluate(e => getComputedStyle(e).position), 'static', 'title must participate in the slim header layout');
          assert.equal(await page.locator('#chat-header-avatar').evaluate(e => getComputedStyle(e).display), 'none', 'large header portrait must not increase the top bar');
          assert.notEqual(await page.locator('#chat-status-sub').evaluate(e => getComputedStyle(e).display), 'none', 'online/offline mode entry stays available');
        }
        assert.ok((await page.locator('#btn-more-menu').boundingBox()).width >= 40, 'more menu has a generous touch area');
        const stagePadding = await page.locator('#chat-messages').evaluate(e => parseFloat(getComputedStyle(e).paddingBottom));
        assert.ok(stagePadding < 48, 'stage must not keep the legacy 82px composer overlay gap');

        assert.equal(await page.locator('#myFloatSend').count(), 0, 'no duplicate floating send');
        const send = page.locator('#chat-form .send-icon-btn');
        if (theme === 'imessage') {
          assert.equal(await send.evaluate(e => getComputedStyle(e).display), 'none', 'iMessage shows voice until text is entered');
        }
        await page.locator('#chat-input').fill('检查输入框换行\n第二行\n第三行');
        assert.equal(await send.evaluate(e => getComputedStyle(e).display), 'flex', 'native send must appear on text input');
        const stage = await page.locator('#chat-messages').boundingBox();
        const form = await page.locator('#chat-form').boundingBox();
        const plus = await page.locator('#plus-action-btn').boundingBox();
        assert.equal(await page.locator('#plus-action-btn').evaluate(e => getComputedStyle(e).borderLeftWidth), '0px', 'no legacy left separator next to plus');
        assert.ok(stage.y + stage.height <= form.y + 1, 'composer must not cover messages');
        assert.ok(form.y <= plus.y && plus.y + plus.height <= form.y + form.height + 1, 'plus button stays inside the input row');
        assert.ok(plus.width >= 44, 'plus target must be at least 44px wide');
        assert.ok((await send.boundingBox()).width >= 44, 'send target must be at least 44px wide');
        // Exercise the real dismiss control if the seeded history opens the memory prompt.
        if (await page.locator('#sumOverlay').isVisible()) {
          await page.locator('#sumDismiss').click();
          await page.locator('#sumOverlay').waitFor({state:'hidden'});
        }
        await page.locator('#plus-action-btn').click();
        await page.locator('.plus-panel-sheet').waitFor({ state: 'visible' });
        const panel = page.locator('.plus-panel-sheet');
        await panel.evaluate(async el => { await Promise.all(el.getAnimations().map(a => a.finished)); });
        const sheet = await panel.boundingBox();
        const firstAction = panel.locator('[data-feat="img"]');
        const initial = await firstAction.boundingBox();
        assert.ok(initial.x > shellBox.x && initial.x - shellBox.x <= 40, 'menu actions align near the left edge');
        assert.ok(initial.y >= shellBox.y + shellBox.height * .4, 'the opening list starts in the lower half');
        assert.ok(sheet.y + sheet.height <= shellBox.y + shellBox.height - safeBottom + 1,
          'the scroll viewport clears the bottom safe area');
        const layout = await panel.evaluate(el => {
          const buttons = [...el.querySelectorAll('.plus-action-row > button')];
          const rects = buttons.map(button => button.getBoundingClientRect());
          return {
            labels: buttons.map(button => button.innerText.trim()),
            grid: rects.length === 10 && rects.every((rect, index) => {
              const rowStart = Math.floor(index / 5) * 5;
              if (Math.abs(rect.top - rects[rowStart].top) > 1) return false;
              if (index % 5 && rect.left < rects[index - 1].right - 1) return false;
              if (index >= 5 && (rect.top < rects[index - 5].bottom - 1 ||
                  Math.abs(rect.left - rects[index - 5].left) > 1)) return false;
              return true;
            }),
            fits: buttons.every(button => button.scrollWidth <= button.clientWidth + 1),
            touchTargets: rects.every(rect => rect.height >= 44 && rect.width >= 44)
          };
        });
        assert.deepEqual(layout.labels, [
          '相片', '位置', '红包', '转账', '语音通话',
          '礼物', '语音输入', '收藏', '群组工具', '更多'
        ]);
        assert.ok(layout.grid, 'V11 primary actions form two aligned rows of five non-overlapping buttons');
        assert.ok(layout.fits && layout.touchTargets, 'all action labels fit and touch targets are at least 44px');
        assert.ok(await page.locator('[data-plus-section="group"]').isDisabled(), 'group actions are disabled in direct chat');
        const more = page.locator('[data-plus-section="more"]');
        async function assertReachable(action) {
          await action.scrollIntoViewIfNeeded();
          const actionBox = await action.boundingBox();
          const viewport = await panel.boundingBox();
          assert.ok(actionBox && viewport &&
            actionBox.x >= viewport.x - 1 && actionBox.x + actionBox.width <= viewport.x + viewport.width + 1 &&
            actionBox.y >= viewport.y - 1 && actionBox.y + actionBox.height <= viewport.y + viewport.height + 1,
            'menu action is reachable within the safe sheet viewport');
        }
        for (const action of await panel.locator('.plus-action-row > button').all()) {
          await assertReachable(action);
        }
        await more.click();
        const regenerate = page.locator('#plusMoreActions [data-feat="regenerate"]');
        await regenerate.waitFor({state:'visible'});
        await assertReachable(regenerate);
        // The compact V11 menu need not overflow at normal height. When
        // expanded content does overflow, the real scroll viewport must work.
        const canScroll = await panel.evaluate(el => el.scrollHeight > el.clientHeight + 1);
        if (canScroll) {
          const scroll = await panel.evaluate(el => {
            el.scrollTop = 0;
            const start = el.scrollTop;
            el.scrollTop = el.scrollHeight;
            return { start, end: el.scrollTop };
          });
          assert.ok(scroll.end > scroll.start, 'expanded menu can scroll to its remaining actions');
        }
        await page.keyboard.press('Escape');
        await panel.waitFor({state:'hidden'});
        assert.equal(await more.getAttribute('aria-expanded'), 'false');
        assert.equal(await page.locator('#chat-input').inputValue(), '检查输入框换行\n第二行\n第三行');
        await page.locator('#plus-action-btn').click();
        await panel.locator('[data-feat="favorites"]').click();
        await page.locator('#stickerPanelOverlay.is-show').waitFor({state:'visible'});
        assert.equal(await page.locator('#stickerRoleTab').getAttribute('aria-pressed'), 'true', 'role sticker favorites are selected');
        await panel.waitFor({state:'hidden'});
        assert.equal(errors.length, 0, errors.join('\n'));
        console.log(width + 'px / ' + theme + ': header, status bar, overflow, input and features passed');
      } finally {
        await context.close();
      }
    }
  }
} finally {
  if (browser) await browser.close();
  if (server && server.exitCode === null) server.kill('SIGTERM');
}
