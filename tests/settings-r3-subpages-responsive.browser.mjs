import {chromium} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';

const server = await startPwaBuiltServer();
const browser = await chromium.launch();
const CASES = [
  {width: 360, height: 640, standalone: false},
  {width: 390, height: 844, standalone: false},
  {width: 768, height: 1024, standalone: false},
  {width: 390, height: 844, standalone: true}
];
try {
  for (const item of CASES) {
    const page = await browser.newPage({viewport: {width: item.width, height: item.height}, isMobile: true, hasTouch: true, serviceWorkers: 'block'});
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message.slice(0, 100)));
    if (item.standalone) {
      await page.addInitScript(() => {
        const native = window.matchMedia.bind(window);
        window.matchMedia = query => native(query.replace(/\(display-mode:\s*standalone\)/g, '(min-width:0px)').replace(/\(display-mode:\s*browser\)/g, '(max-width:0px)'));
        Object.defineProperty(navigator, 'standalone', {value: true});
      });
    }
    await page.goto(server.origin + '/settings/settings.html');
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('ai_custom_characters', JSON.stringify([{id: 'r3-role', name: '测试角色'}]));
      localStorage.setItem('api_settings', JSON.stringify({model: 'm', baseUrl: 'https://example.invalid/v1', imageModel: 'img'}));
    });
    await page.reload();
    const targets = [
      {group: 1, label: '角色生图与图库', id: 'sub-role-images', ready: el => /READY/.test(document.getElementById('roleImageStatus').textContent)},
      {group: 8, label: '聊天美化', id: 'sub-chat-beauty', ready: el => /PX/.test(document.getElementById('beautyRadiusValue').textContent)},
      {group: 9, label: '通话声音', id: 'sub-call-audio', ready: el => el.querySelectorAll('.sub-row select').length === 2}
    ];
    for (const target of targets) {
      await page.locator('.lp-item[data-idx="' + target.group + '"]').press('Shift+Enter');
      await page.locator('#holoOverlay .holo-item', {hasText: target.label}).first().click();
      await page.waitForFunction(el => document.getElementById(el)?.classList.contains('active') && document.getElementById(el).querySelector('.sub-row, .subpage-body'), target.id);
      if (target.id === 'sub-role-images') await page.waitForFunction(() => /READY/.test(document.getElementById('roleImageStatus').textContent));
      if (target.id === 'sub-chat-beauty') await page.waitForFunction(() => /PX/.test(document.getElementById('beautyRadiusValue').textContent));
      await page.waitForTimeout(650);
      const metrics = await page.evaluate(el => {
        const node = document.getElementById(el);
        const rect = node.getBoundingClientRect();
        const phone = document.getElementById('phone');
        return {
          docOverflow: document.documentElement.scrollWidth - innerWidth,
          bodyOverflow: document.body.scrollWidth - innerWidth,
          panelOverflow: node.scrollWidth - node.clientWidth,
          left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
          vw: innerWidth, vh: innerHeight,
          phoneTransform: getComputedStyle(phone).transform,
          saveVisible: (() => {
            const save = node.querySelector('.sub-save');
            if (!save) return true;
            const box = save.getBoundingClientRect();
            return box.width > 0 && box.right <= innerWidth + 1 && box.left >= -1 && box.top >= -1;
          })()
        };
      }, target.id);
      assert.ok(metrics.docOverflow <= 1 && metrics.bodyOverflow <= 1, target.id + ' horizontal overflow ' + JSON.stringify(metrics));
      assert.ok(metrics.panelOverflow <= 1, target.id + ' panel overflow');
      assert.ok(metrics.left >= -1 && metrics.right <= metrics.vw + 1, target.id + ' panel outside viewport');
      assert.ok(metrics.saveVisible, target.id + ' save button clipped');
      assert.equal(metrics.phoneTransform, 'none', target.id + ' background shifted');
      console.log('PASS', item.width + 'x' + item.height, item.standalone ? 'standalone' : 'browser', target.id);
      await page.locator('#' + target.id + ' [data-sub-back]').click();
    }
    // Simulate an Android soft-keyboard resize on the call-sound page.
    await page.setViewportSize({width: item.width, height: 430});
    await page.locator('.lp-item[data-idx="9"]').press('Shift+Enter');
    await page.locator('#holoOverlay .holo-item', {hasText: '通话声音'}).first().click();
    await page.waitForTimeout(650);
    const resized = await page.evaluate(() => {
      const node = document.getElementById('sub-call-audio');
      const rect = node.getBoundingClientRect();
      const back = node.querySelector('[data-sub-back]').getBoundingClientRect();
      return {top: rect.top, bottom: rect.bottom, vh: innerHeight, backTop: back.top, backBottom: back.bottom,
        overflow: document.documentElement.scrollWidth - innerWidth, transform: getComputedStyle(document.getElementById('phone')).transform};
    });
    assert.ok(resized.top >= -1 && resized.bottom <= resized.vh + 1, 'resized panel outside viewport');
    assert.ok(resized.backTop >= -1 && resized.backBottom <= resized.vh + 1, 'resized header clipped');
    assert.ok(resized.overflow <= 1 && resized.transform === 'none', 'resized layout shifted');
    console.log('PASS', item.width + 'x430', 'keyboard-resize-simulation');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS targeted responsive checks');
} finally {
  await browser.close();
  await server.close();
}