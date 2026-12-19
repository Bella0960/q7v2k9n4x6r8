// 第六轮 P0-06：赴约侧栏真实触摸事件验收（CDP Input.dispatchTouchEvent，非直接调用 JS 打开函数）
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer({ root: 'dist' });
let browser;
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.route('**/api/accounts/me', route => route.fulfill({ json: { ok: true, account: { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' } } }));
  await context.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'A', name: '测试角色', persona: 'A persona' }]));
    localStorage.setItem('phone_current_contact', 'A');
    localStorage.setItem('myProfile', JSON.stringify({ nickname: 'test' }));
    localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'local-test-only', model: 'mock' }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const cdp = await context.newCDPSession(page);
  await page.goto(server.origin + '/chat/date/date.html?id=A');
  await page.locator('#story').waitFor({ timeout: 15000 });
  await page.waitForTimeout(350);

  const isOpen = () => page.evaluate(() => document.querySelector('.v5-scene.page').classList.contains('drawer-open'));
  const drawerVisible = () => page.locator('#drawer').evaluate(el => getComputedStyle(el).visibility === 'visible' && el.getAttribute('aria-hidden') === 'false');

  async function touchSwipe(x1, y1, x2, y2, options = {}) {
    const { steps = 10, duration = 240, cancel = false, hold = 0 } = options;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
    if (hold) await sleep(hold);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
      if (duration) await sleep(duration / steps);
    }
    if (cancel) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await sleep(120);
  }

  const storyBox = await page.locator('#story').boundingBox();
  const y = Math.round(storyBox.y + storyBox.height * 0.55);

  // 1. 正常右滑打开（绝不调用 __dateSetDrawer，真实触摸事件）
  await touchSwipe(20, y, 250, y + 8, { steps: 12, duration: 260 });
  assert.equal(await isOpen(), true, '正常右滑应打开侧栏');
  assert.equal(await drawerVisible(), true, '抽屉应可见且 aria-hidden=false');
  assert.equal(await page.evaluate(() => !!document.querySelector('#r4DateBgOverlay')), false, '不得触发背景更换');
  // 页面不出现背景选择器或误触菜单
  assert.equal(await page.locator('.overlay.active, #dateRolePicker').count(), 0);

  // 2. 左滑关闭
  await touchSwipe(350, y, 120, y + 5, { steps: 10, duration: 220 });
  assert.equal(await isOpen(), false, '左滑应关闭侧栏');
  assert.equal(await drawerVisible(), false);

  // 3. 慢速侧滑打开（>800ms，移动缓慢）
  await touchSwipe(18, y + 20, 190, y + 26, { steps: 12, duration: 900 });
  assert.equal(await isOpen(), true, '慢速右滑应打开侧栏');
  await touchSwipe(350, y + 10, 130, y + 14, { steps: 10, duration: 600 });
  assert.equal(await isOpen(), false, '慢速左滑应关闭侧栏');

  // 4. 快速侧滑打开/关闭
  await touchSwipe(20, y, 230, y, { steps: 2, duration: 30 });
  assert.equal(await isOpen(), true, '快速右滑应打开侧栏');
  await touchSwipe(350, y, 120, y, { steps: 2, duration: 30 });
  assert.equal(await isOpen(), false, '快速左滑应关闭侧栏');

  // 5. 连续开关 5 轮
  for (let i = 0; i < 5; i++) {
    await touchSwipe(20, y, 220, y, { steps: 6, duration: 120 });
    assert.equal(await isOpen(), true, '连续第 ' + (i + 1) + ' 轮打开失败');
    await touchSwipe(350, y, 130, y, { steps: 6, duration: 120 });
    assert.equal(await isOpen(), false, '连续第 ' + (i + 1) + ' 轮关闭失败');
  }

  // 6. 误触取消：滑到一半 touchcancel，不打开也不残留状态
  await touchSwipe(20, y, 190, y, { steps: 6, duration: 120, cancel: true });
  assert.equal(await isOpen(), false, 'touchcancel 后不得打开侧栏');
  // 取消后再次正常右滑仍可打开（无残留 swipeStart）
  await touchSwipe(20, y, 220, y, { steps: 8, duration: 160 });
  assert.equal(await isOpen(), true, '取消手势后应能重新打开');
  await touchSwipe(350, y, 130, y, { steps: 8, duration: 160 });
  assert.equal(await isOpen(), false);

  // 7. 纵向滚动不被侧滑拦截，且不会误开侧栏
  await page.evaluate(() => {
    const s = document.getElementById('story');
    const d = document.createElement('div');
    d.id = 'r6TestFiller';
    d.style.cssText = 'height:1800px;flex:0 0 auto;pointer-events:none';
    s.appendChild(d);
    s.scrollTop = 0;
  });
  const sb = await page.locator('#story').boundingBox();
  await touchSwipe(sb.x + sb.width / 2, sb.y + sb.height - 80, sb.x + sb.width / 2 + 4, sb.y + 90, { steps: 10, duration: 260 });
  await sleep(350);
  const scrollTop = await page.locator('#story').evaluate(el => el.scrollTop);
  assert.ok(scrollTop > 20, '纵向触摸滑动应正常滚动剧情，scrollTop=' + scrollTop);
  assert.equal(await isOpen(), false, '纵向滚动不得误开侧栏');

  // 8. 起始于按钮的滑动不打开侧栏（不抢夺按钮操作）
  const sendBox = await page.locator('#dateSend').boundingBox();
  await touchSwipe(sendBox.x + sendBox.width / 2, sendBox.y + sendBox.height / 2, sendBox.x + sendBox.width / 2 + 180, sendBox.y + sendBox.height / 2, { steps: 8, duration: 160 });
  assert.equal(await isOpen(), false, '从按钮起始的右滑不得打开侧栏');

  // 9. 输入框聚焦（键盘场景）时侧滑仍可打开，Esc 可关闭
  await page.locator('#dateInput').focus();
  await touchSwipe(20, y, 230, y, { steps: 8, duration: 160 });
  assert.equal(await isOpen(), true, '输入框聚焦时右滑仍应打开侧栏');
  await page.keyboard.press('Escape');
  assert.equal(await isOpen(), false, 'Escape 应关闭侧栏');
  await page.keyboard.press('Alt+ArrowRight');
  assert.equal(await isOpen(), true, 'Alt+ArrowRight 保持兼容');
  await page.keyboard.press('Escape');
  assert.equal(await isOpen(), false, 'Escape 再次关闭侧栏');

  assert.equal(await page.evaluate(() => typeof window.__r4DateBgPickPending === 'undefined'), true);
  assert.deepEqual(errors, []);
  console.log('PASS R6 date drawer real touch gestures');
} finally {
  await browser?.close();
  await server.close();
}
