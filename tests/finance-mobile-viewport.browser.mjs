import assert from 'node:assert/strict';
import { chromium, devices, webkit } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const android = process.env.ENGINE === 'android';
const browser = android
  ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] })
  : await webkit.launch();
const server = await startPwaBuiltServer({ root: process.env.DIST || 'dist' });

try {
  const device = devices[android ? 'Pixel 7' : 'iPhone 13'];
  const context = await browser.newContext({
    ...device, viewport: { width: device.viewport.width, height: Number(process.env.FINANCE_VIEWPORT_HEIGHT) || 844 },
    serviceWorkers: 'block'
  });
  await context.route(/^https?:\/\//, route => {
    const url = new URL(route.request().url());
    if (url.origin !== server.origin) return route.abort();
    if (url.pathname === '/api/accounts/me') return route.fulfill({
      json: { ok: true, account: { id: 'MAO-FINANCEQA01', role: 'user', status: 'active' } }
    });
    return route.continue();
  });
  await context.addInitScript(() => { localStorage.setItem('char_peek_enabled', '0'); });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.origin + '/index.html', { waitUntil: 'domcontentloaded' });
  const app = page.locator('[data-drag="app_finance"]');
  assert.equal(await app.getAttribute('data-href'), 'wallet/finance.html');
  await app.tap();
  await page.waitForURL('**/wallet/finance.html');
  await page.getByText('还没有记录，点底部 + 记一笔').waitFor();
  await page.waitForFunction(() => !document.documentElement.classList.contains('nf-enter'));
  const geometry = async () => page.evaluate(() => {
    const rect = element => element.getBoundingClientRect();
    return { viewport: { width: visualViewport.width, height: visualViewport.height }, bodyBottom: rect(document.body).bottom,
      root: getComputedStyle(document.documentElement).backgroundColor, body: getComputedStyle(document.body).backgroundColor,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      dock: !!document.querySelector('.dock'), locks: !!navigator.locks?.request };
  });
  const initial = await geometry();
  console.log('FINANCE INITIAL', JSON.stringify(initial));
  if (process.env.BASELINE) {
    assert.equal(initial.dock, false);
    assert.ok(initial.viewport.height - initial.bodyBottom > 40, 'baseline should show a large uncovered bottom band');
  } else {
    assert.ok(initial.bodyBottom >= initial.viewport.height - 1, 'body should fill the visible viewport');
    assert.equal(initial.root, initial.body, 'canvas must not show a mismatched white band');
    assert.equal(initial.overflow, false);
    // There is no approved app toolbar on this route. Use the existing sheet,
    // and keep its cancel and submit paths working from the original actions.
    assert.equal(initial.dock, false);
    const expense = page.locator('.side-btn', {hasText:'支出'});
    await expense.tap();
    await page.locator('#sheet.show').waitFor();
    const sheet = await page.locator('#sheet.show').boundingBox();
    assert.ok(Math.abs(sheet.y + sheet.height - initial.viewport.height) <= 1);
    assert.ok(Math.abs(sheet.width - initial.viewport.width) <= 1);
    await page.locator('.btn-cancel').tap();
    await page.locator('#sheet').waitFor({state:'hidden'});
    await expense.tap();
    await page.locator('#amountInput').fill('12.34');
    await page.locator('#noteInput').fill('合成回归');
    await page.locator('.btn-confirm').tap();
    assert.ok(initial.locks, 'the test requires the real browser storage lock');
    await page.getByText('合成回归').waitFor();
    assert.equal(await page.locator('#balanceNum').textContent(), '¥-12.34');
    await page.reload({ waitUntil:'domcontentloaded' });
    await page.getByText('合成回归').waitFor();
    const records = await page.evaluate(() => JSON.parse(localStorage.getItem('finance_records')));
    assert.equal(records.length, 1);
    assert.equal(records[0].amount, 12.34);

    // Existing entry remains operational; do not add a new transaction path.
    await page.locator('.side-btn', { hasText:'收入' }).tap();
    assert.equal(await page.locator('#sheet .type-chip.active').getAttribute('data-type'),'income');
    await page.locator('.btn-cancel').tap();
    // The page must still scroll naturally with a longer list.
    await page.evaluate(() => {
      localStorage.setItem('finance_records', JSON.stringify(Array.from({length:20}, (_,i) => ({id:'synthetic-'+i, type:'expense', category:'餐饮', amount:1, note:'长列表 '+i, time:'测试日期'}))));
      render();
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await page.waitForFunction(() => {
      const last = document.querySelector('.record-item:last-child');
      return scrollY > 0 && last.getBoundingClientRect().bottom <= visualViewport.height + 1;
    });
  }
  assert.deepEqual(errors, []);
  console.log('PASS finance mobile viewport', android ? 'Android Chromium' : 'iPhone WebKit', process.env.BASELINE ? '(baseline reproduced)' : '');
} finally {
  await browser.close();
  await server.close();
}
