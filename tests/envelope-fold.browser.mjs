import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  for (const width of [360, 411, 600]) {
    const page = await browser.newPage({ viewport: { width, height: 818 }, isMobile: true, hasTouch: true });
    await page.addInitScript(() => localStorage.setItem('ai_custom_characters',
      JSON.stringify([{ id: 'envelope-fixture', name: '测试角色' }])));
    await page.goto(server.origin + '/envelope/envelope.html?id=envelope-fixture');
    await page.locator('#writeButton').tap();
    await page.locator('#letterTitle').fill('原稿三折信纸');
    await page.locator('#letterContent').fill('第一段。\n' + '这是一封写给你很长很长的信。\n'.repeat(40) + '最后一段。');
    await page.locator('#sendLetterButton').tap();
    await page.locator('[data-is-draft="0"]').first().tap();
    await page.locator('#detailEnvelope').tap();
    await page.locator('#detailEnvelope[aria-disabled="false"]').waitFor({ state: 'attached' });
    const snapshot = () => page.evaluate(() => {
      const stage = document.querySelector('#letterStage');
      const top = document.querySelector('#panelTop');
      const face = top.querySelector('.panel-back');
      const wrapper = stage.querySelector('.fold-wrapper');
      return { height: stage.offsetHeight, top: top.offsetHeight, face: face.offsetHeight,
        padding: getComputedStyle(stage).paddingBottom, offset: new DOMMatrix(getComputedStyle(wrapper).transform).m42 };
    });
    const open = await snapshot();
    assert.equal(open.padding, '0px');
    assert.ok(open.height > 818, 'long text must not be shrunk or clipped');
    await page.locator('#paperBottomText').filter({ hasText: '最后一段。' }).scrollIntoViewIfNeeded();
    await page.locator('#panelBottom').tap();
    await page.locator('#letterStage:not(.unfolded)').waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector('#letterStage .fold-wrapper');
      const row = document.querySelector('#panelTop');
      return Math.abs(new DOMMatrix(getComputedStyle(el).transform).m42 + row.offsetHeight) < 1;
    });
    const closed = await snapshot();
    assert.ok(closed.height <= 320 && closed.height < closed.top,
      'folded height follows the cover, not the first block of long text');
    assert.ok(Math.abs(closed.height - closed.face) < 2);
    assert.ok(Math.abs(closed.offset + closed.top) < 1);
    await page.locator('#letterStage').tap();
    await page.waitForFunction(() => {
      const el = document.querySelector('#panelBottom');
      return new DOMMatrix(getComputedStyle(el).transform).m22 > 0.99999;
    });
    assert.equal((await snapshot()).height, open.height);
    await page.close();
    console.log('Envelope fold pass:', width);
  }
} finally {
  await browser?.close();
  await server.close();
}
