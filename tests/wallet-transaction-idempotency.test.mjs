// Wallet-owned generic transactions: idempotency, snapshot verification,
// balance safety and recoverable finance projection. Mirrors the incoming
// receipt isolation harness in chat-regression-contract.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const ledgerSrc = readFileSync(resolve(root, 'wallet/js/wallet-ledger.js'), 'utf8');

function fixture(options = {}) {
  const scope = { window: {} };
  const meta = options.noMeta ? '' : '<meta name="mao-account-id" content="acc1">';
  // ledger IIFE receives `window` as its global, so identity must live there.
  scope.window.document = {
    querySelector(sel) {
      if (sel === 'meta[name="mao-account-id"]') {
        return meta ? { content: 'acc1' } : null;
      }
      return null;
    }
  };
  scope.window.__MAO_ACCOUNT_SCOPE__ = options.noScope
    ? undefined
    : { ready: true, accountId: options.scopeAccount || 'acc1' };
  runInNewContext(ledgerSrc, scope);
  const data = new Map();
  let mode = '';
  const storage = {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) {
      if (key === 'finance_records' && mode === 'drop-finance') return;
      if (key === 'finance_records' && mode === 'throw-finance') throw Error('quota');
      if (key === 'workData' && mode === 'drop-wallet') return;
      if (key === 'workData' && mode === 'drop-confirm' &&
          JSON.parse(value).history[0] &&
          JSON.parse(value).history[0].txProjection === 'confirmed') return;
      data.set(key, value);
    }
  };
  const input = {
    id: 'tx1', kind: 'charge', amount: 50, now: 1000,
    category: 'charge', title: '充值', projectFinance: false
  };
  const run = overrides => scope.window.WalletLedger.transactUnderLock(storage, { ...input, ...overrides });
  const wallet = () => JSON.parse(data.get('workData'));
  const finance = () => JSON.parse(data.get('finance_records') || '[]');
  return { scope, data, storage, run, wallet, finance, mode: value => { mode = value; } };
}

test('charge credits once and repeated id is a no-op duplicate', () => {
  const f = fixture();
  const first = f.run();
  assert.equal(first.ok, true);
  assert.equal(f.wallet().balance, 1050);
  const again = f.run();
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true);
  assert.equal(f.wallet().balance, 1050);
  assert.equal(f.wallet().history.length, 1);
});

test('withdraw and spend debit once and reject insufficient balance', () => {
  const f = fixture();
  assert.equal(f.run({ id: 'w1', kind: 'withdraw', amount: 30 }).ok, true);
  assert.equal(f.wallet().balance, 970);
  assert.equal(f.run({ id: 'w1', kind: 'withdraw', amount: 30 }).duplicate, true);
  assert.equal(f.wallet().balance, 970);
  assert.equal(f.run({ id: 's1', kind: 'spend', amount: 5000 }).ok, false);
  assert.equal(f.run({ id: 's2', kind: 'spend', amount: 5000 }).code, 'insufficient-balance');
  assert.equal(f.wallet().balance, 970);
});

test('same id with a different amount or kind is a conflict, not a silent debit', () => {
  const f = fixture();
  f.run();
  assert.equal(f.run({ amount: 60 }).ok, false);
  assert.equal(f.run({ amount: 60 }).code, 'transaction-conflict');
  assert.equal(f.run({ kind: 'withdraw' }).ok, false);
  assert.equal(f.wallet().balance, 1050);
  assert.equal(f.wallet().history.length, 1);
});

test('invalid amounts and missing identity are rejected before any write', () => {
  const f = fixture();
  for (const amount of [0, -1, NaN, Infinity, 0.001, 'x', true]) {
    assert.equal(f.run({ amount }).ok, false);
  }
  assert.equal(f.run({ id: '  ' }).ok, false);
  assert.equal(f.run({ kind: 'transfer' }).ok, false);
  assert.equal(f.data.has('workData'), false);
  const scoped = fixture({ scopeAccount: 'acc2' });
  assert.equal(scoped.run().ok, false);
  const noScope = fixture({ noScope: true });
  assert.equal(noScope.run().ok, false);
});

test('finance projection failure is recoverable without double credit', () => {
  for (const mode of ['drop-finance', 'throw-finance']) {
    const f = fixture();
    f.mode(mode);
    const r = f.run({ projectFinance: true });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'finance-pending');
    assert.equal(f.wallet().balance, 1050);
    assert.equal(f.finance().length, 0);
    assert.equal(f.wallet().history[0].txProjection, 'pending');
    f.mode('');
    const retry = f.run({ projectFinance: true });
    assert.equal(retry.ok, true);
    assert.equal(f.wallet().balance, 1050);
    assert.equal(f.finance().length, 1);
    assert.equal(f.wallet().history[0].txProjection, 'confirmed');
    assert.equal(f.run({ projectFinance: true }).duplicate, true);
    assert.equal(f.finance().length, 1);
  }
});

test('silent or uncertain wallet write never claims success', () => {
  const drop = fixture();
  drop.mode('drop-wallet');
  assert.equal(drop.run().ok, false);
  assert.equal(drop.data.has('workData'), false);
  // With a finance projection, an uncertain confirmation leaves `writing`
  // state that is recovered without a second credit on retry.
  const uncertain = fixture();
  uncertain.mode('drop-confirm');
  assert.equal(uncertain.run({ projectFinance: true }).ok, false);
  assert.equal(uncertain.wallet().history[0].txProjection, 'writing');
  uncertain.mode('');
  assert.equal(uncertain.run({ projectFinance: true }).ok, true);
  assert.equal(uncertain.wallet().balance, 1050);
  assert.equal(uncertain.finance().length, 1);
});

test('corrupt persisted data is preserved and never guessed past', () => {
  const f = fixture();
  f.data.set('workData', '{bad');
  assert.equal(f.run().ok, false);
  assert.equal(f.data.get('workData'), '{bad');
  f.data.delete('workData');
  f.data.set('finance_records', '{bad');
  assert.equal(f.run({ projectFinance: true }).ok, false);
  assert.equal(f.data.get('finance_records'), '{bad');
  assert.equal(f.data.has('workData'), false);
});

test('refund credits and its finance projection records income', () => {
  const f = fixture();
  const r = f.run({ id: 'rf1', kind: 'refund', amount: 12.5, projectFinance: true });
  assert.equal(r.ok, true);
  assert.equal(f.wallet().balance, 1012.5);
  assert.equal(f.wallet().history[0].type, 'income');
  assert.equal(f.finance()[0].type, 'income');
  assert.equal(f.finance()[0].amount, 12.5);
});

test('an interrupted projection cannot be bypassed by changing the transaction contract', () => {
  const f = fixture();
  f.mode('drop-finance');
  assert.equal(f.run({projectFinance:true}).code, 'finance-pending');
  f.mode('');
  assert.equal(f.run().code, 'transaction-conflict');
  assert.equal(f.wallet().history[0].txProjection, 'pending');
  assert.equal(f.run({projectFinance:true}).ok, true);
  assert.equal(f.finance().length, 1);
  assert.equal(f.wallet().balance, 1050);
});

test('family card retry at the exact limit consumes once and detects a lost write', () => {
  const f = fixture();
  const src = readFileSync(resolve(root, 'shared/js/phone/role_family_cards.js'), 'utf8');
  runInNewContext(src, {window:f.scope.window, localStorage:f.storage});
  const cards = f.scope.window.RoleFamilyCards;
  f.data.set(cards.key, JSON.stringify([{id:'f',status:'active',monthlyLimit:50,singleLimit:50,history:[]}]));
  const consume = () => cards.consume('f', 50, 'order', 'shop', 'order-id');
  const put = f.storage.setItem;
  f.storage.setItem = () => {};
  assert.equal(consume().ok,false);
  f.storage.setItem = put;
  assert.equal(consume().ok,true);
  assert.equal(consume().ok,true);
  assert.equal(cards.consume('f', 49, 'order', 'shop', 'order-id').ok,false);
  assert.equal(cards.usedThisMonth(cards.find('f')),50);
  assert.equal(cards.find('f').history.length,1);
});

test('ordinary checkout repairs a lost projection and a stranded completed order without charging twice',()=>{
  const f=fixture(), ledger=f.scope.window.WalletLedger;
  f.storage.removeItem=k=>f.data.delete(k);
  const cart='[{"price":60}]';
  f.data.set('shop_cart',cart);
  const open=()=>ledger.checkoutUnderLock(f.storage,'shop',cart,cart,'normal',60,'');
  const pay=c=>ledger.normalPayUnderLock(f.storage,c,60,'购物','测试');
  const first=open();
  f.mode('drop-finance');
  assert.equal(pay(first).ok,false);
  assert.equal(f.wallet().balance,940);
  f.mode('');
  const retry=open();
  assert.equal(retry.id,first.id);
  assert.equal(pay(retry).ok,true);
  assert.equal(f.wallet().balance,940);
  assert.equal(f.finance().length,1);
  const marker=f.data.get('shop_checkout_pending_v1');
  retry.finish({total:60,payMethod:'normal'});
  f.data.set('shop_checkout_pending_v1',marker);
  const next=ledger.checkoutUnderLock(f.storage,'shop',null,'buy','normal',1100,'');
  assert.equal(ledger.normalPayUnderLock(f.storage,next,1100,'购物','测试').code,'insufficient-balance');
  assert.equal(f.data.has('shop_checkout_pending_v1'),false);
  assert.equal(f.wallet().balance,940);
  assert.equal(JSON.parse(f.data.get('shop_orders')).length,1);
});
