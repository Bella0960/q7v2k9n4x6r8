// 钱包满意版视觉母版与正式 WalletLedger 的真实浏览器验收。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.WALLET_SATISFIED_QA_PORT || 34932);
const base = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const url = new URL(base);
assert.equal(url.protocol, 'http:');
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));

let server = null;
let browser = null;
const results = [];
const check = (name, ok, detail = '') => {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
};

try {
  if (!process.env.BASE_URL) {
    server = spawn(process.execPath, [
      new URL('../node_modules/vite/bin/vite.js', import.meta.url).pathname,
      '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'
    ], { stdio: 'ignore' });
    let ready = false;
    for (let i = 0; i < 90; i += 1) {
      if (server.exitCode !== null) throw new Error('vite exited');
      try {
        const response = await fetch(new URL('wallet/wallet-satisfied-v1.html', base), {
          signal: AbortSignal.timeout(600)
        });
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.ok(ready, 'local vite not ready');
  }

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });
  await context.route('**/*', route => {
    const requestUrl = route.request().url();
    if (requestUrl.startsWith(url.origin + '/')) route.continue();
    else route.abort();
  });
  await context.addInitScript(() => {
    function injectMeta() {
      if (!document.querySelector('meta[name="mao-account-id"]') && document.documentElement) {
        const meta = document.createElement('meta');
        meta.name = 'mao-account-id';
        meta.content = 'qa-wallet-satisfied';
        document.documentElement.appendChild(meta);
      }
    }
    injectMeta();
    document.addEventListener('DOMContentLoaded', injectMeta, { once: true });
    window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'qa-wallet-satisfied' };
    if (!localStorage.getItem('qa-wallet-satisfied-seeded')) {
      localStorage.setItem('workData', JSON.stringify({ balance: 1000, history: [] }));
      localStorage.removeItem('mao_wallet_ios_ui_v1');
      localStorage.setItem('qa-wallet-satisfied-seeded', '1');
    }
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('wallet/wallet-satisfied-v1.html', base).href, { waitUntil: 'domcontentloaded' });
  await page.locator('#wallet-balance-num').waitFor();
  await page.waitForFunction(() => document.getElementById('wallet-balance-num').textContent === '1000.00');

  const initialOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  check('390px 无横向溢出', initialOverflow.scrollWidth <= initialOverflow.innerWidth,
    JSON.stringify(initialOverflow));

  await page.locator('.card-btns .btn-light').click();
  await page.locator('#recharge-modal.active #recharge-amount').fill('50');
  await page.locator('#recharge-modal .recharge-confirm').click();
  await page.waitForFunction(() => !document.getElementById('recharge-modal').classList.contains('active'));
  await page.waitForFunction(() => document.getElementById('wallet-balance-num').textContent === '1050.00');
  const charged = await page.evaluate(() => {
    const wallet = JSON.parse(localStorage.getItem('workData'));
    return { balance: wallet.balance, count: wallet.history.length };
  });
  check('充值进入正式 workData 账本', charged.balance === 1050 && charged.count === 1,
    JSON.stringify(charged));

  await page.locator('.card-btns .btn-dark').click();
  await page.locator('#withdraw-modal.active #withdraw-amount').fill('30');
  await page.locator('#withdraw-modal .withdraw-confirm').click();
  await page.waitForFunction(() => !document.getElementById('withdraw-modal').classList.contains('active'));
  await page.waitForFunction(() => document.getElementById('wallet-balance-num').textContent === '1020.00');

  await page.locator('.card-btns .btn-dark').click();
  await page.locator('#withdraw-modal.active #withdraw-amount').fill('99999');
  await page.locator('#withdraw-modal .withdraw-confirm').click();
  await page.locator('.ws-toast').filter({ hasText: '余额不足' }).waitFor({ timeout: 3000 });
  const overWithdraw = await page.evaluate(() => {
    const wallet = JSON.parse(localStorage.getItem('workData'));
    return { balance: wallet.balance, count: wallet.history.length, modalOpen: document.getElementById('withdraw-modal').classList.contains('active') };
  });
  check('超额提现被拒绝且弹窗保留', overWithdraw.balance === 1020 && overWithdraw.count === 2 && overWithdraw.modalOpen,
    JSON.stringify(overWithdraw));
  await page.locator('#withdraw-modal .modal-close').click();

  await page.locator('.quick-add-btn').click();
  await page.locator('#quick-add-overlay.active #quick-amount').fill('12');
  await page.locator('#quick-note').fill('早餐');
  await page.locator('#quick-add-overlay .btn-confirm').click();
  await page.waitForFunction(() => !document.getElementById('quick-add-overlay').classList.contains('active'));
  await page.waitForFunction(() => document.getElementById('wallet-balance-num').textContent === '1008.00');

  await page.locator('.ios-item', { hasText: '交易账单' }).click();
  await page.locator('#bill-detail-page.active').waitFor();
  await page.waitForFunction(() => document.querySelectorAll('#bill-list .bill-item').length === 3);
  const firstBill = await page.locator('#bill-list .bill-item').first().textContent();
  check('账单展示最新快速记账', /早餐/.test(firstBill), firstBill.replace(/\s+/g, ' ').trim());

  await page.locator('.bill-filter-btn[data-filter="income"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#bill-list .bill-item').length === 1);
  await page.locator('.bill-filter-btn[data-filter="expense"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#bill-list .bill-item').length === 2);
  check('收入/支出筛选可用', true);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('wallet-balance-num').textContent === '1008.00');
  const persisted = await page.evaluate(() => {
    const wallet = JSON.parse(localStorage.getItem('workData'));
    return { balance: wallet.balance, count: wallet.history.length };
  });
  check('刷新后余额和流水恢复', persisted.balance === 1008 && persisted.count === 3,
    JSON.stringify(persisted));

  await page.locator('#maoClosePay').click();
  await page.waitForURL(/wallet\/close-pay\.html/, { timeout: 5000 });
  check('亲密付旧业务入口保留', page.url().includes('close-pay.html'), page.url());

  const widths = [360, 375, 390, 393, 411, 412, 430, 600, 768];
  for (const width of widths) {
    await page.goto(new URL('wallet/wallet-satisfied-v1.html', base).href, { waitUntil: 'domcontentloaded' });
    await page.setViewportSize({ width, height: width === 411 ? 818 : width >= 600 ? 1024 : 844 });
    await page.waitForFunction(() => document.getElementById('wallet-balance-num').textContent === '1008.00');
    const fit = await page.evaluate(() => ({
      width: window.innerWidth,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      walletVisible: !!document.getElementById('wallet-page')?.classList.contains('active')
    }));
    check(`${width}px 完整显示且无横向溢出`, fit.overflow <= 0 && fit.walletVisible, JSON.stringify(fit));
  }

  await page.locator('#wallet-page > .ios-nav .nav-close').click();
  await page.waitForURL(/\/index\.html$/, { timeout: 5000 });
  check('无可靠站内来源时返回桌面', page.url().endsWith('/index.html'), page.url());

  const rolePage = await context.newPage();
  rolePage.on('pageerror', error => errors.push(error.message));
  const account = 'MAO-WALLETTEST01';
  const walletUrl = new URL('wallet/wallet-satisfied-v1.html', base);
  await rolePage.route('**/wallet/wallet-satisfied-v1.html*', async route => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({response, body:html.replace('<head>', '<head><meta name="mao-account-id" content="'+account+'"><script>window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:"'+account+'"}</script>')});
  });
  await rolePage.goto(walletUrl.href + '?id=A');
  await rolePage.waitForFunction(() => window.MaoWalletScope?.scoped && !window.MaoWalletScope.blocked);
  check('亲属卡脚本已加载', await rolePage.evaluate(() => !!window.RoleFamilyCards));
  await rolePage.locator('.card-btns .btn-light').click();
  await rolePage.locator('#recharge-modal.active #recharge-amount').fill('9');
  await rolePage.locator('#recharge-modal .recharge-confirm').click();
  await rolePage.waitForFunction(() => window.walletSystem.state.balance === 1009);
  await rolePage.evaluate(() => { window.walletSystem.state.cards = [{name:'A'}]; window.walletSystem.save(); });
  await rolePage.reload();
  check('角色 A 刷新保留充值和卡片', await rolePage.evaluate(() => window.walletSystem.state.balance === 1009 && window.walletSystem.state.cards[0]?.name === 'A'));
  await rolePage.locator('#maoClosePay').click();
  check('亲密付沿用角色', new URL(rolePage.url()).searchParams.get('id') === 'A');
  await rolePage.goto(walletUrl.href + '?roleId=B');
  check('角色 B 不读本人或 A', await rolePage.evaluate(() => window.walletSystem.state.balance === 1000 && !window.walletSystem.state.cards.length));
  await rolePage.goto(walletUrl.href + '?id=A&roleId=B');
  check('冲突身份禁止交易', await rolePage.evaluate(() => document.querySelector('#app-root').inert && !window.walletSystem));
  check('本人余额及流水不变', await page.evaluate(() => {
    const wallet = JSON.parse(localStorage.getItem('workData'));
    return wallet.balance === 1008 && wallet.history.length === 3;
  }));
  await rolePage.close();
  check('无未捕获 JS 错误', errors.length === 0, JSON.stringify(errors));
  await context.close();
} catch (error) {
  console.error('HARNESS ERROR', error);
  results.push(false);
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} wallet satisfied checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
