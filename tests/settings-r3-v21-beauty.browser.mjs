import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().url().startsWith(server.origin + '/') ? route.continue() : route.abort());

  async function seed() {
    await page.goto(server.origin + '/settings/settings.html');
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.ai_custom_characters = JSON.stringify([
        { id: 'role-alpha', name: 'Alpha', persona: 'alpha' },
        { id: 'role-beta', name: 'Beta', persona: 'beta' }
      ]);
      for (const id of ['role-alpha', 'role-beta']) {
        localStorage['chat_history_' + id] = JSON.stringify([
          { mid: id + '-in', role: 'assistant', type: 'text', text: 'received', time: Date.now() },
          { mid: id + '-out', role: 'user', type: 'text', text: 'sent', time: Date.now() + 1 }
        ]);
      }
    });
  }
  async function enter(role) {
    await page.goto(server.origin + '/chat/v21/r21.html?chat=' + role);
    await page.waitForFunction(id => window.MaoV21Chat?.current()?.id === id && window.MAOMAOV21Beauty && document.querySelectorAll('#chatStream .msg.me .msg-body').length, role);
    await page.waitForTimeout(400);
  }
  async function styles() {
    return page.evaluate(() => {
      const pick = selector => {
        const style = getComputedStyle(document.querySelector(selector));
        return { background: style.backgroundColor, color: style.color, radius: style.borderRadius,
          padding: style.padding, fontSize: style.fontSize, lineHeight: style.lineHeight, border: style.border };
      };
      return { mine: pick('#chatStream .msg.me .msg-body'), partner: pick('#chatStream .msg:not(.me) .msg-body') };
    });
  }
  await seed();
  await enter('role-alpha');
  const baseline = await styles();
  assert.equal(baseline.mine.background, 'rgba(0, 0, 0, 0)');
  assert.equal(baseline.mine.radius, '0px');
  assert.equal(baseline.mine.fontSize, '14px');
  console.log('PASS default-v21-computed-style', JSON.stringify(baseline));

  await page.goto(server.origin + '/settings/settings.html');
  await page.locator('.lp-item[data-idx="8"]').press('Shift+Enter');
  await page.locator('#holoOverlay .holo-item', { hasText: '聊天美化' }).click();
  await page.locator('#beautyRadius').fill('20');
  await page.locator('#beautyOpacity').fill('85');
  await page.locator('#beautyPreset .sub-chip', { hasText: '纯黑' }).click();
  await page.locator('#sub-chat-beauty .sub-save').click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.beauty_chat_global_v1).vars);
  assert.equal(saved.myBubbleBg, '#000000');
  assert.equal(saved.myBubbleOpacity, 85);
  assert.equal(saved.myBubbleRadiusTL, 20);
  console.log('PASS r3-ui-saved-existing-beauty-config');

  await enter('role-alpha');
  const applied = await styles();
  assert.match(applied.mine.background, /0\.85/);
  assert.equal(applied.mine.color, 'rgb(255, 255, 255)');
  assert.equal(applied.mine.radius, '20px');
  assert.match(applied.partner.background, /0\.85/);
  assert.notEqual(applied.partner.background, applied.mine.background);
  await page.reload();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#chatStream .msg.me .msg-body')).color === 'rgb(255, 255, 255)');
  assert.deepEqual(await styles(), applied);
  console.log('PASS v21-real-bubbles-and-refresh-restore', JSON.stringify(applied));

  await page.evaluate(() => ChatBeauty.save('role-alpha', { myBubbleBg: '#123456', myBubbleOpacity: 100, myBubbleRadiusTL: 9, myBubbleRadiusTR: 9, myBubbleRadiusBR: 9, myBubbleRadiusBL: 9 }));
  await enter('role-beta');
  const beta = await styles();
  assert.match(beta.mine.background, /0\.85/);
  assert.notEqual(beta.mine.background, 'rgb(18, 52, 86)');
  await enter('role-alpha');
  const alpha = await styles();
  assert.equal(alpha.mine.background, 'rgb(18, 52, 86)');
  assert.equal(alpha.mine.radius, '9px');
  assert.match(alpha.partner.background, /0\.85/);
  console.log('PASS role-isolation-and-global-fallback');

  await page.evaluate(() => { ChatBeauty.reset('role-alpha'); ChatBeauty.reset('global'); });
  await enter('role-alpha');
  assert.deepEqual(await styles(), baseline);
  assert.equal(await page.locator('#chatStream [data-r3-beauty-props]').count(), 0);
  console.log('PASS clear-config-restores-signed-v21-defaults');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
