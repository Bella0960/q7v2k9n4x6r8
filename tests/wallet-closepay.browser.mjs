// Browser acceptance for shop close-pay debit routed through WalletLedger:
// idempotency, finance projection and no double debit on repeated checkout.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.WALLET_CLOSEPAY_QA_PORT || 34933);
const base = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
const u = new URL(base);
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
      try { const r = await fetch(new URL('wallet/shop.html', base), { signal: AbortSignal.timeout(600) }); if (r.ok) { ready = true; break; } } catch {}
      await new Promise(r => setTimeout(r, 150));
    }
    assert.ok(ready, 'local preview not ready');
  }
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });

  async function setup(port) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await context.route('**/*', route => route.request().url().startsWith(u.origin + '/') ? route.continue() : route.abort());
    await context.addInitScript(() => {
      function inject() {
        if (!document.querySelector('meta[name="mao-account-id"]') && document.documentElement) {
          const m = document.createElement('meta'); m.name = 'mao-account-id'; m.content = 'qa-acc-1';
          document.documentElement.appendChild(m);
        }
      }
      if (document.documentElement) inject(); else document.addEventListener('DOMContentLoaded', inject, { once: true });
      window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'qa-acc-1' };
      localStorage.setItem('workData', JSON.stringify({ balance: 1000, history: [] }));
      localStorage.setItem('finance_records', '[]');
      localStorage.setItem('close_pay', JSON.stringify({ enabled: true, roleName: '小叶', roleId: 'r1', limit: 5000, used: 0, history: [] }));
      localStorage.setItem('shop_cart', JSON.stringify([{ id: 3, name: 'ZINO SMR 56', cn: '便携蓝牙音箱', price: 459 }]));
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(new URL('wallet/shop.html', base).href, { waitUntil: 'domcontentloaded' });
    return { context, page, errors };
  }

  // 1) close-pay checkout debits wallet once and writes a finance projection.
  {
    const { context, page, errors } = await setup();
    await page.evaluate(() => { window.doPay = window.doPay || doPay; });
    // Open cart then checkout, choose close_pay, confirm.
    await page.evaluate(() => { openCart(); });
    await page.locator('#cartView').waitFor({ state: 'visible' });
    await page.evaluate(() => { checkout(); });
    await page.locator('#payView').waitFor({ state: 'visible' });
    await page.evaluate(() => { payMethod = 'close_pay'; renderPayMethods(459); });
    // Trigger doPay twice quickly to test busy guard + idempotency.
    await page.evaluate(() => { doPay(); doPay(); });
    await page.waitForFunction(() => document.getElementById('receiptBox') && document.getElementById('receiptBox').classList.contains('show'), null, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(400);
    const state = await page.evaluate(() => ({
      wd: JSON.parse(localStorage.getItem('workData')),
      finance: JSON.parse(localStorage.getItem('finance_records') || '[]'),
      cp: JSON.parse(localStorage.getItem('close_pay') || '{}')
    }));
    const spendRows = state.wd.history.filter(h => h && h.kind === 'spend');
    check('亲密付只扣一次钱包', state.wd.balance === 541 && spendRows.length === 1, JSON.stringify({ balance: state.wd.balance, spendRows: spendRows.length, uiErr: errors }));
    check('亲密付写一条 finance 投影', state.finance.filter(r => r && r.type === 'expense').length === 1, JSON.stringify(state.finance));
    check('亲密付额度只推进一次', Math.abs((state.cp.used || 0) - 459) < 0.01 && (state.cp.history || []).length === 1, JSON.stringify({ used: state.cp.used, hist: (state.cp.history || []).length }));
    check('亲密付无未捕获异常', errors.length === 0, JSON.stringify(errors));
    await context.close();
  }

  // Exercise real storage failures after debit. Reload must retain the same intent.
  for (const app of ['shop', 'takeout']) {
    for (const scenario of ['finance_records', 'close_pay', app + '_orders', 'parallel', 'switch', 'limit', 'no-lock']) {
      const ctx = await browser.newContext({viewport:{width:390,height:844}});
      await ctx.route('**/*', r => r.request().url().startsWith(u.origin + '/') ? r.continue() : r.abort());
      await ctx.addInitScript(() => {
        window.__MAO_ACCOUNT_SCOPE__ = {accountId:'A', ready:true};
        if (!localStorage.workData) {
          localStorage.workData = JSON.stringify({balance:1000,history:[]});
          localStorage.shop_cart = JSON.stringify([{id:3,name:'ZINO',cn:'音箱',price:459}]);
          localStorage.close_pay = JSON.stringify({enabled:true,roleId:'r1',roleName:'小叶',limit:1000,used:0,history:[]});
        }
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k,v) {
          if (k !== window.drop) return set.call(this,k,v);
        };
      });
      async function open() {
        const page = await ctx.newPage();
        await page.goto(new URL('wallet/' + app + '.html', base).href);
        const amount = await page.evaluate(app => {
          if (app === 'shop') {
            openCart(); checkout(); payMethod = 'close_pay'; renderPayMethods(459);
            return 459;
          }
          if (!cartItems().length) { currentShop = SHOPS[0]; addDish(SHOPS[0].dishes[0].id); }
          payMethod = 'close_pay'; openCheckout();
          return cartTotal();
        }, app);
        assert.ok(amount > 1);
        return {page,amount};
      }
      const {page,amount} = await open();
      const read = () => page.evaluate(app => {
        const w = JSON.parse(localStorage.workData), cp = JSON.parse(localStorage.close_pay);
        return [w.balance,w.history.length,JSON.parse(localStorage.finance_records || '[]').length,
          cp.used,cp.history.length,JSON.parse(localStorage[app + '_orders'] || '[]').length];
      },app);
      if (scenario === 'parallel') {
        const other = await open();
        await Promise.all([page,other.page].map(p => p.evaluate(() => doPay())));
      } else {
        await page.evaluate(async scenario => {
          if (scenario === 'limit') {
            const cp = JSON.parse(localStorage.close_pay); cp.limit = 1;
            localStorage.close_pay = JSON.stringify(cp);
          }
          if (scenario === 'no-lock') Object.defineProperty(navigator, 'locks', {value:undefined});
          window.drop = scenario;
          const job = doPay();
          if (scenario === 'switch') window.__MAO_ACCOUNT_SCOPE__ = {accountId:'B',ready:true};
          await job;
        },scenario);
      }
      const blocked = ['switch','limit','no-lock'].includes(scenario);
      if (!blocked && scenario !== 'parallel') {
        const partial = await read();
        assert.equal(partial[0],1000-amount);
        assert.equal(partial[5],0);
        const retry = await open();
        await retry.page.evaluate(() => doPay());
      }
      const state = await read();
      assert.deepEqual(state,blocked ? [1000,0,0,0,0,0] : [1000-amount,1,1,amount,1,1],app + '/' + scenario);
      check(app + '/' + scenario,true,JSON.stringify(state));
      await ctx.close();
    }
  }
  // A last-limit purchase must remain selectable for projection repair.
  for (const app of ['shop', 'takeout']) {
    const ctx = await browser.newContext({viewport:{width:390,height:844}});
    await ctx.route('**/*', r => r.request().url().startsWith(u.origin + '/') ? r.continue() : r.abort());
    const p = await ctx.newPage();
    p.setDefaultTimeout(4000);
    await p.addInitScript(() => {
      if (!localStorage.shop_cart) localStorage.shop_cart = JSON.stringify([{id:3,name:'ZINO',cn:'音箱',price:459}]);
    });
    for (const initial of [true,false]) {
      await p.goto(new URL('wallet/' + app + '.html',base).href);
      await p.evaluate(({app,initial}) => {
        if (app === 'takeout' && initial) { currentShop = SHOPS[0]; addDish(currentShop.dishes[0].id); }
        if (initial) {
          const total = app === 'shop' ? 459 : cartTotal();
          RoleFamilyCards.writeAll([{id:'demo',status:'active',roleId:'r',roleName:'小叶',
            monthlyLimit:total,singleLimit:total,history:[]}]);
          const set = Storage.prototype.setItem;
          Storage.prototype.setItem = function (k,v) {
            if (k !== 'finance_records') return set.call(this,k,v);
          };
        }
        if (app === 'shop') { openCart(); checkout(); } else openCheckout();
      },{app,initial});
      await p.click(app === 'shop' ? '[data-method="role_card:demo"]' : '[data-m="role_card:demo"]');
      await p.evaluate(() => doPay());
      const state = await p.evaluate(app => [RoleFamilyCards.find('demo').history.length,
        JSON.parse(localStorage.finance_records || '[]').length, JSON.parse(localStorage[app+'_orders'] || '[]').length],app);
      assert.deepEqual(state,initial ? [1,0,0] : [1,1,1]);
    }
    check(app + ' 亲属卡刚好用尽额度后仍能补记原订单',true,'1/1/1');
    await ctx.close();
  }
  console.log(`\n${results.filter(Boolean).length}/${results.length} close-pay checks passed`);
} catch (e) {
  console.error('HARNESS ERROR', e); results.push(false);
} finally {
  await browser?.close(); server?.kill('SIGTERM');
}
process.exit(results.every(Boolean) ? 0 : 1);
