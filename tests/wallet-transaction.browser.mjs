// Browser acceptance for the unified wallet write lock: charge/withdraw
// idempotency and lock serialization on the real wallet page.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.WALLET_TX_QA_PORT || 34931);
const base = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const u = new URL(base);
assert.equal(u.protocol, 'http:');
assert.ok(['localhost', '127.0.0.1'].includes(u.hostname));
let server = null, browser = null;
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`); };

try {
  if (!process.env.BASE_URL) {
    server = spawn(process.execPath, [new URL('../node_modules/vite/bin/vite.js', import.meta.url).pathname,
      'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
    let ready = false;
    for (let i = 0; i < 90; i++) {
      if (server.exitCode !== null) throw Error('preview exited');
      try { const r = await fetch(new URL('wallet/wallet.html', base), { signal: AbortSignal.timeout(600) }); if (r.ok) { ready = true; break; } } catch {}
      await new Promise(r => setTimeout(r, 150));
    }
    assert.ok(ready, 'local preview not ready');
  }
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.route('**/*', route => route.request().url().startsWith(u.origin + '/') ? route.continue() : route.abort());
  await context.addInitScript(() => {
    // Emulate the account scope that the authenticated Worker injects in production.
    function inject() {
      if (!document.querySelector('meta[name="mao-account-id"]') && document.documentElement) {
        const m = document.createElement('meta');
        m.name = 'mao-account-id'; m.content = 'qa-acc-1';
        document.documentElement.appendChild(m);
      }
    }
    if (document.documentElement) inject();
    else document.addEventListener('DOMContentLoaded', inject, { once: true });
    window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'qa-acc-1' };
    localStorage.setItem('workData', JSON.stringify({ balance: 1000, history: [] }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(new URL('wallet/wallet.html', base).href, { waitUntil: 'domcontentloaded' });
  await page.locator('#balanceAmount').waitFor();

  // 1) charge 50 once, then spam-confirm: the busy guard + idempotency credit once.
  await page.locator('#cardCharge').click();
  await page.locator('#amountInput').fill('50');
  await page.locator('#amountConfirm').click();
  await page.locator('#amountConfirm').click({ force: true }).catch(() => {});
  await page.waitForFunction(() => !document.getElementById('amountConfirm').disabled && !document.getElementById('amountOverlay').classList.contains('open'), null, { timeout: 5000 });
  const charged = await page.evaluate(() => ({
    balance: JSON.parse(localStorage.getItem('workData')).balance,
    history: JSON.parse(localStorage.getItem('workData')).history.length,
    ui: document.getElementById('balanceAmount').textContent
  }));
  check('充值只入账一次（连点防重+幂等）', charged.balance === 1050 && charged.history === 1, JSON.stringify(charged));

  // 2) withdraw 30 once.
  await page.locator('#cardWithdraw').click();
  await page.locator('#amountInput').fill('30');
  await page.locator('#amountConfirm').click();
  await page.waitForFunction(() => !document.getElementById('amountOverlay').classList.contains('open'), null, { timeout: 5000 });
  const withdrew = await page.evaluate(() => ({
    balance: JSON.parse(localStorage.getItem('workData')).balance,
    history: JSON.parse(localStorage.getItem('workData')).history.length
  }));
  check('提现只扣一次', withdrew.balance === 1020 && withdrew.history === 2, JSON.stringify(withdrew));

  // 3) withdraw beyond balance is refused without mutating data.
  const before = await page.evaluate(() => localStorage.getItem('workData'));
  await page.locator('#cardWithdraw').click();
  await page.locator('#amountInput').fill('99999');
  await page.locator('#amountConfirm').click();
  await page.waitForTimeout(300);
  const over = await page.evaluate(() => ({ raw: localStorage.getItem('workData'), err: document.getElementById('amountError').textContent }));
  check('余额不足拒绝且不改数据', over.raw === before && /不足/.test(over.err), JSON.stringify(over));

  // 4) no Web Locks => operation refused, no silent write.
  const page2 = await context.newPage();
  await page2.addInitScript(() => { Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }); });
  page2.on('pageerror', e => errors.push(e.message));
  await page2.goto(new URL('wallet/wallet.html', base).href, { waitUntil: 'domcontentloaded' });
  await page2.locator('#balanceAmount').waitFor();
  const before2 = await page2.evaluate(() => localStorage.getItem('workData'));
  await page2.locator('#cardCharge').click();
  await page2.locator('#amountInput').fill('77');
  await page2.locator('#amountConfirm').click();
  await page2.waitForTimeout(200);
  const noLock = await page2.evaluate(() => ({ raw: localStorage.getItem('workData'), err: document.getElementById('amountError').textContent }));
  check('无锁环境拒绝且不写', noLock.raw === before2 && /锁定|失败|不可用/.test(noLock.err), JSON.stringify(noLock));

  // Same browser profile, real namespace installer, synthetic authenticated HTML.
  const scoped = await browser.newContext({viewport:{width:390,height:844}});
  await scoped.route('**/*', r => r.request().url().startsWith(u.origin + '/') ? r.continue() : r.abort());
  async function accountPage(id, path) {
    const p = await scoped.newPage();
    p.setDefaultTimeout(9000);
    p.on('pageerror', err => errors.push(err.message));
    await p.route('**/api/accounts/me', r => r.fulfill({json:{account:{id,role:'user',status:'active'}}}));
    await p.route('**/wallet/*.html', async r => {
      const response = await r.fetch();
      const tags = `<meta name="mao-account-id" content="${id}"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>`;
      await r.fulfill({response,body:(await response.text()).replace(/<head\b[^>]*>/i, head => head + tags)});
    });
    await p.goto(new URL('wallet/' + path + '.html',base).href);
    await p.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready);
    return p;
  }
  const A = 'MAO-SYNTHACCOUNT01', B = 'MAO-SYNTHACCOUNT02';
  const first = await accountPage(A,'wallet'), second = await accountPage(A,'wallet');
  const other = await accountPage(B,'wallet');
  async function charge(p, amount) {
    await p.click('#cardCharge');
    await p.fill('#amountInput',String(amount));
    await p.click('#amountConfirm');
    await p.waitForFunction(() => !document.querySelector('#amountOverlay').classList.contains('open'));
  }
  await Promise.all([charge(first,13),charge(second,17),charge(other,40)]);
  const read = p => p.evaluate(() => {
    const wallet = JSON.parse(localStorage.getItem('workData'));
    return [wallet.balance,wallet.history.length];
  });
  await first.reload(); await other.reload();
  assert.deepEqual(await read(first),[1030,2]);
  assert.deepEqual(await read(other),[1040,1]);
  check('同账号跨页两笔充值均保留，另一账号独立',true,'A 1030 / B 1040');
  const book = await accountPage(A,'finance');
  await book.evaluate(() => { localStorage.setItem('finance_records','{bad'); openSheet('expense'); });
  await book.fill('#amountInput','25');
  await book.click('.btn-confirm');
  await book.waitForFunction(() => document.querySelector('#toast').textContent.includes('未确认'));
  assert.equal(await book.evaluate(() => localStorage.getItem('finance_records')),'{bad');
  await book.evaluate(() => localStorage.setItem('finance_records','[]'));
  await book.click('.btn-confirm');
  await book.waitForFunction(() => JSON.parse(localStorage.getItem('finance_records')).length === 1);
  assert.equal(await other.evaluate(() => localStorage.getItem('finance_records')),null);
  check('损坏账本保留，原输入重试只写入当前账号',true,'25');
  await scoped.close();
  check('无未捕获异常', errors.length === 0, JSON.stringify(errors));
  await context.close();
} catch (e) {
  console.error('HARNESS ERROR', e);
  results.push(false);
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}
console.log(`\n${results.filter(Boolean).length}/${results.length} browser checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
