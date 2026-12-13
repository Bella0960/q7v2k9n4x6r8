// Run after npm run build. Exercise the real home handler even when hidden.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
let browser;
try {
  browser = await chromium.launch({headless: true});
  for (const width of [375, 390, 430]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
    });
    await ctx.route('**/*', route => route.request().url().startsWith(server.origin + '/') ?
      route.continue() : route.abort());
    await ctx.addInitScript(() => localStorage.setItem('settings_home_indicator_visible', '0'));
    const page = await ctx.newPage();
    const dispatch = () => window.dispatchEvent(new CustomEvent('mao:return-to-desktop', {cancelable: true}));
    await page.goto(server.origin + '/chat/chat/chat-detail.html?id=probe');
    await page.locator('.maomao-global-home-indicator').waitFor({state:'attached'});
    assert.equal(await page.locator('.r21-desktop-return').count(), 0);
    assert.equal(await page.evaluate(dispatch), true, 'detail must not handle the home event');
    assert.equal(new URL(page.url()).pathname, '/chat/chat/chat-detail.html');
    await page.goto(server.origin + '/chat/chat/chat.html');
    await page.locator('.maomao-global-home-indicator').waitFor({state:'attached'});
    const entry = page.locator('#coverClickArea + .r21-desktop-divider > .r21-desktop-return');
    assert.equal(await entry.innerText(), '[ RETURN TO DESKTOP ]');
    assert.deepEqual(await entry.evaluate(button => {
      const style = getComputedStyle(button);
      const gap = button.parentElement;
      const cover = gap.previousElementSibling.getBoundingClientRect();
      const list = gap.nextElementSibling.getBoundingClientRect();
      return [style.fontSize, style.fontFamily.includes('Courier New'), style.color,
        style.borderTopWidth, button.childElementCount, list.top - cover.bottom,
        cover.right - button.getBoundingClientRect().right, gap.nextElementSibling.id];
    }), ['9px', true, 'rgb(153, 153, 153)', '0px', 0, 35, 0, 'chatListContainer']);
    await entry.tap();
    await page.waitForURL(server.origin + '/index.html');
    await page.locator('body.maomao-home').waitFor();
    console.log('PASS', width, 'chat home event opened the desktop');
    await ctx.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
