import test from 'node:test';
import assert from 'node:assert/strict';
import { createLifeCore } from '../inspect-phone/life/index.js';

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
}

const NOW = new Date('2026-12-18T12:00:00+08:00').getTime();

function createCore(roleId = 'commerce-role', storage = new MemoryStorage()) {
  const core = createLifeCore({
    roleId, accountId:'MAO-TEST0000000001',
    storage,
    contextStorage: null,
    role: { id: roleId, name: roleId },
    clock: () => NOW
  });
  core.initialize();
  return core;
}

async function fundedAccount(core, balance = 1000, name = '招商银行') {
  const account = await core.finance.openAccount({ name, type: 'bank', initialBalance: balance });
  return account;
}

test('资产账户用流水更新余额，并阻止超额支出和重复订单扣款', async () => {
  const core = createCore();
  const account = await fundedAccount(core, 1000);

  const income = await core.finance.transact({
    accountId: account.id,
    type: 'income',
    amount: 200,
    category: 'salary',
    description: '兼职收入'
  });
  assert.equal(income.transaction.amount, 200);
  assert.equal(core.finance.getAccount(account.id).balance, 1200);

  const expense = await core.finance.payForOrder({
    orderId: 'order-test-1',
    accountId: account.id,
    amount: 350,
    category: 'shopping'
  });
  assert.equal(expense.transaction.type, 'expense');
  assert.equal(core.finance.getAccount(account.id).balance, 850);

  const repeated = await core.finance.payForOrder({
    orderId: 'order-test-1',
    accountId: account.id,
    amount: 350
  });
  assert.equal(repeated.duplicate, true);
  assert.equal(core.finance.listTransactions({ accountId: account.id }).filter(tx => tx.orderId === 'order-test-1').length, 1);
  assert.equal(core.finance.recomputeBalance(account.id), 850);

  await assert.rejects(
    core.finance.transact({ accountId: account.id, type: 'expense', amount: 99999 }),
    error => error.code === 'INSUFFICIENT_BALANCE'
  );
});

test('购物车结算生成已支付订单、支出流水和同一关联事件，刷新后恢复', async () => {
  const storage = new MemoryStorage();
  const core = createCore('shopping-role', storage);
  const account = await fundedAccount(core, 500);

  await core.shopping.upsertProducts([
    { id: 'p-cat-food', name: '猫粮', price: 89.5, stock: 10 },
    { id: 'p-toy', name: '逗猫棒', price: 12.3, stock: 20 }
  ]);
  await core.shopping.addToCart('p-cat-food', 2);
  await core.shopping.addToCart('p-toy', 1);
  const cart = core.shopping.getCart();
  assert.equal(cart.total, 191.3);

  const result = await core.shopping.checkout({ accountId: account.id, address: '武汉' });
  assert.equal(result.order.status, 'paid');
  assert.equal(result.payment.amount, 191.3);
  assert.equal(core.shopping.getCart().items.length, 0);
  assert.equal(core.shopping.listOrders()[0].paymentTransactionId, result.payment.id);
  assert.equal(core.finance.getAccount(account.id).balance, 308.7);

  const financeEvents = core.events.list({ sourceApp: 'finance' });
  const shoppingEvents = core.events.list({ sourceApp: 'shopping' });
  assert.ok(financeEvents.some(event => event.correlationId === result.order.correlationId));
  assert.ok(shoppingEvents.some(event => event.correlationId === result.order.correlationId));

  const reopened = createCore('shopping-role', storage);
  assert.equal(reopened.shopping.listOrders().length, 1);
  assert.equal(reopened.finance.listTransactions().length, 2); // 初始余额 + 订单支出
  assert.equal(reopened.finance.getAccount(account.id).balance, 308.7);
});

test('外卖订单记录配送状态和消费；支付失败时保留失败订单且不扣款', async () => {
  const core = createCore('takeout-role');
  const poor = await fundedAccount(core, 20);

  await core.takeout.upsertRestaurants([{
    id: 'shop-noodle',
    name: '楼下面馆',
    deliveryFee: 4,
    minOrder: 15,
    dishes: [{ id: 'd1', name: '牛肉面', price: 26 }]
  }]);
  await core.takeout.addToCart('shop-noodle', 'd1', 1);

  await assert.rejects(
    core.takeout.checkout({ accountId: poor.id }),
    error => error.code === 'INSUFFICIENT_BALANCE'
  );
  const failed = core.takeout.listOrders()[0];
  assert.equal(failed.status, 'payment_failed');
  assert.equal(core.finance.listTransactions({ accountId: poor.id }).filter(tx => tx.type === 'expense').length, 0);
  assert.equal(core.takeout.getCart().items.length, 1);

  const rich = await fundedAccount(core, 200, '工商银行');
  const paid = await core.takeout.checkout({ accountId: rich.id });
  assert.equal(paid.order.status, 'paid');
  await core.takeout.accept(paid.order.id);
  await core.takeout.dispatch(paid.order.id);
  await core.takeout.deliver(paid.order.id);
  assert.equal(core.takeout.getOrder(paid.order.id).status, 'delivered');
  assert.equal(core.finance.getAccount(rich.id).balance, 170);
});

test('消费应用按角色隔离，不能读到另一个角色的账户和订单', async () => {
  const storage = new MemoryStorage();
  const a = createCore('role-a', storage);
  const b = createCore('role-b', storage);
  await a.finance.openAccount({ name: 'A 的账户', initialBalance: 100 });
  await b.finance.openAccount({ name: 'B 的账户', initialBalance: 200 });

  assert.equal(a.finance.listAccounts().length, 1);
  assert.equal(b.finance.listAccounts()[0].balance, 200);
  assert.equal(a.finance.listAccounts()[0].name, 'A 的账户');

  const reopenedA = createCore('role-a', storage);
  assert.equal(reopenedA.finance.listAccounts()[0].balance, 100);
  assert.equal(reopenedA.shopping.listOrders().length, 0);
});
