import {installLifeFixture} from './life-browser-scope.mjs';
/**
 * 第四轮收尾：钱包 / 购物 / 外卖正式页面真实点击验收。
 * 覆盖余额写入、购物车、配送费、支付、退款、刷新恢复、角色隔离、重复支付和余额不足保护。
 * 本地 Chromium 验收不等同 Android/iOS 真机、PWA 或真实 Worker 账号验收。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.env.WALLET_LIFE_QA_PORT || 4190);
const origin = `http://127.0.0.1:${port}`;
const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const runId = Date.now().toString(36);
const roleA = `qa-a-${runId}`;
const roleB = `qa-b-${runId}`;
const rolePoor = `qa-poor-${runId}`;

const server = spawn(process.execPath, [
  viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'
], { stdio: 'ignore' });

let browser;
const errors = [];

async function waitServer() {
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw new Error(`Vite preview 提前退出：${server.exitCode}`);
    try {
      const response = await fetch(`${origin}/wallet/wallet.html`, { signal: AbortSignal.timeout(500) });
      if (response.status === 200) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Vite preview 未就绪');
}

function walletKey(roleId) {
  return `workData:v2.MAO-TEST0000000001:role.${encodeURIComponent(roleId)}`;
}

async function walletBalance(page, roleId) {
  return page.evaluate(key => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw).balance : null;
  }, walletKey(roleId));
}

async function openWallet(context, roleId, width = 390, expectedBalance = 1000) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 844 });
  page.on('pageerror', error => errors.push(`wallet ${roleId}: ${error.message}`));
  await page.goto(`${origin}/wallet/wallet.html?id=${encodeURIComponent(roleId)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(expected => document.getElementById('balanceAmount')?.textContent?.includes(Number(expected).toFixed(2)), expectedBalance);
  return page;
}

async function openShop(context, roleId) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  page.on('pageerror', error => errors.push(`shop ${roleId}: ${error.message}`));
  await page.goto(`${origin}/wallet/shop.html?id=${encodeURIComponent(roleId)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.MaoShopLife?.ready === true, null, { timeout: 10000 });
  return page;
}

async function openTakeout(context, roleId) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  page.on('pageerror', error => errors.push(`takeout ${roleId}: ${error.message}`));
  await page.goto(`${origin}/wallet/takeout.html?id=${encodeURIComponent(roleId)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.MaoTakeoutLife?.ready === true, null, { timeout: 10000 });
  return page;
}

try {
  await waitServer();
  browser = await chromium.launch(process.env.EDGE_TEST ? {channel:'msedge'} : {});
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });
    await installLifeFixture(context);

  // 1. 钱包充值真实写入并展开流水。
  const wallet = await openWallet(context, roleA);
  await wallet.click('#cardCharge');
  await wallet.fill('#amountInput', '50');
  await wallet.click('#amountConfirm');
  await wallet.waitForFunction(() => document.getElementById('balanceAmount').textContent.includes('1050.00'));
  assert.equal(await walletBalance(wallet, roleA), 1050);
  await wallet.click('#cardTransactions');
  await wallet.waitForSelector('.wl-history-item');
  assert.match(await wallet.locator('#historyList').innerText(), /充值/);
  await wallet.close();

  // 2. 购物：浏览、收藏、加购、数量、结算、支付、刷新、重复支付、退款。
  const shop = await openShop(context, roleA);
  await shop.locator('.product', { hasText: '磨砂黑中性笔套装' }).first().click();
  await shop.waitForSelector('#detailView.show');
  await shop.click('#lifeFavoriteBtn');
  await shop.waitForFunction(() => window.MaoShopLife.shopping.listFavorites().length === 1);
  await shop.click('button[aria-label="加入购物车"]');
  await shop.waitForFunction(() => window.MaoShopLife.shopping.getCart().count === 1);
  await shop.click('#detailView .back-btn');
  await shop.waitForSelector('#listView:not(.hide)');
  await shop.click('.header-right .cart-icon:has(#cartBadge)');
  await shop.waitForSelector('#cartView[style*="block"]');
  await shop.click('#cartView .buy-btn');
  await shop.waitForSelector('#payView[style*="block"]');
  await shop.click('#payView .buy-btn');
  await shop.waitForSelector('.receipt-backdrop.show');
  assert.equal(await walletBalance(shop, roleA), 1001);

  const paidOrder = await shop.evaluate(() => window.MaoShopLife.shopping.listOrders()[0]);
  assert.equal(paidOrder.status, 'paid');
  const duplicate = await shop.evaluate(id => window.MaoShopLife.shopping.payOrder(id), paidOrder.id);
  assert.equal(duplicate.duplicate, true);
  assert.equal(await walletBalance(shop, roleA), 1001);

  await shop.click('.r-done');
  await shop.click('#doneView .buy-btn');
  await shop.click('.header-right [title="订单"]');
  await shop.waitForSelector('#ordersList > div');
  assert.match(await shop.locator('#ordersList').innerText(), /已支付/);

  await shop.reload({ waitUntil: 'domcontentloaded' });
  await shop.waitForFunction(() => window.MaoShopLife?.ready === true);
  await shop.click('.header-right [title="订单"]');
  await shop.waitForSelector('#ordersList > div');
  assert.match(await shop.locator('#ordersList').innerText(), /磨砂黑中性笔/);
  await shop.click('#ordersList > div');
  await shop.waitForSelector('#orderDetailView[style*="block"]');
  await shop.click('button:has-text("申请退款")');
  await shop.waitForFunction(() => document.getElementById('orderDetailBody').innerText.includes('已退款'));
  assert.equal(await walletBalance(shop, roleA), 1050);
  const shopTimeline = await shop.evaluate(() => {
    const runtime = window.MaoShopLife;
    return {
      transition: runtime.timeline.state.get().finance.lastOrderTransition,
      error: runtime.timelineError?.message || null,
      events: runtime.timeline.events.list({ sourceApp: 'shopping' }).map(event => ({
        type: event.type,
        correlationId: event.correlationId,
        sourceEventId: event.sourceEventId
      }))
    };
  });
  assert.equal(shopTimeline.error, null);
  assert.equal(shopTimeline.transition.status,'refunded');
  assert.ok(shopTimeline.events.some(event => event.type === 'shopping.order_paid'));
  assert.ok(shopTimeline.events.some(event => event.type === 'shopping.order_refunded'));
  const paidEvent = shopTimeline.events.find(event => event.type === 'shopping.order_paid');
  const refundEvent = shopTimeline.events.find(event => event.type === 'shopping.order_refunded');
  assert.equal(paidEvent.correlationId, refundEvent.correlationId);
  await shop.close();

  // 3. 外卖：菜品、配送费、支付、配送状态、刷新恢复。
  const takeout = await openTakeout(context, roleA);
  await takeout.locator('.shop-card', { hasText: '巷子里的小面' }).click();
  await takeout.waitForSelector('#viewDishes.active');
  await takeout.click('.dish-card .add-btn');
  await takeout.waitForFunction(() => window.MaoTakeoutLife.takeout.getCart().count === 1);
  await takeout.click('#cartBar .cart-bar-btn');
  await takeout.waitForSelector('#checkoutOverlay.open');
  assert.match(await takeout.locator('#checkoutItems').innerText(), /配送费[\s\S]*¥0/);
  await takeout.click('#checkoutOverlay .primary-btn');
  await takeout.waitForFunction(() => window.MaoTakeoutLife.takeout.listOrders().some(o => o.status === 'paid'));
  assert.equal(await walletBalance(takeout, roleA), 1034);

  await takeout.click('#viewDishes .back-btn');
  await takeout.waitForSelector('#viewShops.active');
  await takeout.click('#viewShops [aria-label="订单"]');
  await takeout.waitForSelector('#takeoutOrdersList > div');
  await takeout.click('button:has-text("商家接单")');
  await takeout.waitForSelector('button:has-text("骑手取餐")');
  await takeout.click('button:has-text("骑手取餐")');
  await takeout.waitForSelector('button:has-text("确认送达")');
  await takeout.click('button:has-text("确认送达")');
  await takeout.locator('#takeoutOrdersList').getByText('已送达',{exact:true}).first().waitFor();
  assert.match(await takeout.locator('#takeoutOrdersList').innerText(), /已送达/);
  await takeout.click('#takeoutOrdersOverlay .sheet-close');

  // 配送费 ¥3 必须计入总价。
  await takeout.locator('.shop-card', { hasText: '深夜烧烤摊' }).click();
  await takeout.click('.dish-card .add-btn');
  assert.match(await takeout.locator('#cartBarTotal').innerText(), /¥28/);
  await takeout.click('#cartBar .cart-bar-btn');
  assert.match(await takeout.locator('#checkoutItems').innerText(), /配送费[\s\S]*¥3/);
  await takeout.click('#checkoutOverlay .primary-btn');
  await takeout.waitForFunction(() => {
    const orders = window.MaoTakeoutLife.takeout.listOrders();
    return orders.some(o => o.total === 28 && o.deliveryFee === 3 && o.status === 'paid');
  });
  assert.equal(await walletBalance(takeout, roleA), 1006);

  await takeout.reload({ waitUntil: 'domcontentloaded' });
  await takeout.waitForFunction(() => window.MaoTakeoutLife?.ready === true);
  const unifiedTimeline = await takeout.evaluate(() => {
    const runtime = window.MaoTakeoutLife;
    const events = runtime.timeline.events.list();
    return {
      error: runtime.timelineError?.message || null,
      transition: runtime.timeline.state.get().finance.lastOrderTransition,
      refunded: events.some(event=>event.type==='shopping.order_refunded'),
      sources: [...new Set(events.map(event => event.sourceApp))],
      takeoutTypes: events.filter(event => event.sourceApp === 'takeout').map(event => event.type),
      roleIds: [...new Set(events.map(event => event.roleId))]
    };
  });
  assert.equal(unifiedTimeline.error, null);
  assert.ok(unifiedTimeline.sources.includes('shopping'));
  assert.ok(unifiedTimeline.sources.includes('takeout'));
  assert.ok(unifiedTimeline.takeoutTypes.filter(type => type === 'takeout.order_paid').length >= 2);
  assert.ok(unifiedTimeline.takeoutTypes.includes('takeout.delivered'));
  assert.deepEqual(unifiedTimeline.roleIds, [roleA]);
  assert.equal(unifiedTimeline.refunded,true);
  assert.equal(unifiedTimeline.transition.status,'paid');
  const phone=await context.newPage();
  await phone.addInitScript(id=>localStorage.setItem('ai_custom_characters',JSON.stringify([{id,name:'测试角色'}])),roleA);
  await phone.goto(origin+'/inspect-phone/phone.html?id='+encodeURIComponent(roleA));
  await phone.waitForFunction(()=>window.MaoInspectLife?.getDefault());
  const facts=await phone.evaluate(async()=>{
    const core=window.MaoInspectLife.getDefault();
    const data=(await core.context.build()).data;
    return {transition:core.state.get().finance.lastOrderTransition, types:data.recentEvents.map(e=>e.type)};
  });
  assert.deepEqual(facts.transition,unifiedTimeline.transition);
  for(const type of ['shopping.order_paid','shopping.order_refunded','takeout.delivering','takeout.delivered'])
    assert.ok(facts.types.includes(type),type);
  await phone.close();
  await takeout.evaluate(() => window.MaoTakeoutLife.openOrders());
  assert.match(await takeout.locator('#takeoutOrdersList').innerText(), /深夜烧烤摊/);
  await takeout.close();

  // 4. 账本与 finance 投影一致，订单支付/退款幂等键不重复。
  const consistency = await openWallet(context, roleA, 390, 1006);
  const ledgerCheck = await consistency.evaluate(() => {
    const wd = JSON.parse(localStorage.getItem('workData'));
    const finance = JSON.parse(localStorage.getItem('finance_records') || '[]');
    const ids = wd.history.map(x => x.transactionId);
    const financeIds = finance.map(x => x.transactionId);
    return {
      balance: wd.balance,
      historyCount: wd.history.length,
      duplicateHistoryIds: ids.filter((id, i) => ids.indexOf(id) !== i),
      duplicateFinanceIds: financeIds.filter((id, i) => financeIds.indexOf(id) !== i),
      financeMissing: wd.history
        .filter(x => ['spend', 'refund'].includes(x.kind))
        .map(x => x.transactionId)
        .filter(id => !financeIds.includes(id)),
      income: wd.history.filter(x => x.type === 'income').reduce((s, x) => s + x.amount, 0),
      expense: wd.history.filter(x => x.type === 'expense').reduce((s, x) => s + x.amount, 0)
    };
  });
  assert.equal(ledgerCheck.balance, 1006);
  assert.deepEqual(ledgerCheck.duplicateHistoryIds, []);
  assert.deepEqual(ledgerCheck.duplicateFinanceIds, []);
  assert.deepEqual(ledgerCheck.financeMissing, []);
  assert.equal(ledgerCheck.income, 99); // 充值 50 + 购物退款 49
  assert.equal(ledgerCheck.expense, 93); // 购物 49 + 外卖 16 + 外卖 28
  await consistency.close();

  // 5. 角色隔离：新角色余额、购物订单、外卖订单均为空初始状态。
  const shopB = await openShop(context, roleB);
  const isolatedShop = await shopB.evaluate(() => ({
    balance: JSON.parse(localStorage.getItem('workData')).balance,
    orders: window.MaoShopLife.shopping.listOrders().length,
    cart: window.MaoShopLife.shopping.getCart().count,
    favorites: window.MaoShopLife.shopping.listFavorites().length
  }));
  assert.deepEqual(isolatedShop, { balance: 1000, orders: 0, cart: 0, favorites: 0 });
  await shopB.close();

  const takeoutB = await openTakeout(context, roleB);
  const isolatedTakeout = await takeoutB.evaluate(() => ({
    orders: window.MaoTakeoutLife.takeout.listOrders().length,
    cart: window.MaoTakeoutLife.takeout.getCart().count
  }));
  assert.deepEqual(isolatedTakeout, { orders: 0, cart: 0 });
  await takeoutB.close();

  // 6. 余额不足：不扣款、购物车保留、订单进入 payment_failed。
  await context.addInitScript(([key]) => {
    localStorage.setItem(key, JSON.stringify({ balance: 10, history: [] }));
  }, [walletKey(rolePoor)]);
  const poorShop = await openShop(context, rolePoor);
  await poorShop.locator('.product', { hasText: '磨砂黑中性笔套装' }).first().click();
  await poorShop.click('button[aria-label="加入购物车"]');
  await poorShop.click('#detailView .back-btn');
  await poorShop.waitForSelector('#listView:not(.hide)');
  await poorShop.click('.header-right .cart-icon:has(#cartBadge)');
  await poorShop.click('#cartView .buy-btn');
  await poorShop.click('#payView .buy-btn');
  await poorShop.waitForFunction(() => window.MaoShopLife.shopping.listOrders({ status: 'payment_failed' }).length === 1);
  assert.equal(await walletBalance(poorShop, rolePoor), 10);
  assert.equal(await poorShop.evaluate(() => window.MaoShopLife.shopping.getCart().count), 1);
  assert.match(await poorShop.locator('#payMethods').innerText(), /余额不足|重试支付/);
  await poorShop.close();

  // 7. 钱包内部跳转保留角色 ID：钱包 → 亲属卡 → 购物。
  const navigation = await context.newPage();
  await navigation.setViewportSize({ width: 390, height: 844 });
  navigation.on('pageerror', error => errors.push(`navigation ${roleA}: ${error.message}`));
  await navigation.goto(`${origin}/wallet/wallet.html?id=${encodeURIComponent(roleA)}`, { waitUntil: 'domcontentloaded' });
  await navigation.waitForSelector('#cardFamilyCards');
  await navigation.click('#cardFamilyCards');
  await navigation.waitForFunction(() => /family-cards\.html/.test(location.pathname) && new URLSearchParams(location.search).get('id'));
  assert.ok(decodeURIComponent(navigation.url()).includes(roleA));
  await navigation.click('a.shortcut[href="shop.html"]');
  await navigation.waitForFunction(() => /shop\.html/.test(location.pathname) && new URLSearchParams(location.search).get('id'));
  assert.ok(decodeURIComponent(navigation.url()).includes(roleA));
  await navigation.waitForFunction(() => window.MaoShopLife?.ready === true);
  await navigation.close();

  // 8. 八档视口只做无横向溢出冒烟；功能主流程在 390px 完成。
  for (const width of [360, 375, 390, 393, 412, 430, 600, 768]) {
    const smoke = await context.newPage();
    await smoke.setViewportSize({ width, height: width >= 600 ? 1024 : 844 });
    await smoke.goto(`${origin}/wallet/wallet.html?id=${encodeURIComponent(roleA)}`, { waitUntil: 'domcontentloaded' });
    await smoke.waitForSelector('#balanceAmount');
    const overflow = await smoke.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth + 1, `${width}px 钱包横向溢出 ${JSON.stringify(overflow)}`);
    await smoke.close();
  }

  assert.deepEqual(errors, [], `浏览器未捕获异常：${errors.join('\n')}`);
  console.log('WALLET_COMMERCE_LIFE_BROWSER_OK wallet/shop/takeout/pay/refund/refresh/timeline/role-links/isolation/insufficient/8-width');
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}
