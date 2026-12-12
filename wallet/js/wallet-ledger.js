/* Wallet-owned workData persistence. Existing key and record format stay intact.
 * Mutating callers must hold the existing wallet lock. Snapshot verification
 * does not replace cooperation by all writers.
 */
(function (global) {
  'use strict';
  var KEY = 'workData';
  var snapshots = new WeakMap();
  function accountIdentity() {
    var declared = global.document?.querySelector?.('meta[name="mao-account-id"]')?.content;
    var scope = global.__MAO_ACCOUNT_SCOPE__;
    if (declared && (!scope || scope.ready !== true || scope.accountId !== declared)) return null;
    return String(scope?.accountId || '');
  }
  function valid(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value) &&
      typeof value.balance === 'number' && Number.isFinite(value.balance) &&
      value.balance >= 0 && (value.history == null || Array.isArray(value.history));
  }
  function read(storage) {
    try {
      var account = accountIdentity();
      if (account === null || !storage) return null;
      var raw = storage.getItem(KEY);
      var wallet = raw === null ? { balance:1000, history:[] } : JSON.parse(raw);
      if (!valid(wallet)) return null;
      if (wallet.history == null) wallet.history = [];
      snapshots.set(wallet, {storage:storage, raw:raw, account:account});
      return wallet;
    } catch (_) { return null; }
  }
  function save(storage, wallet) {
    try {
      if (!valid(wallet)) return false;
      var snapshot = snapshots.get(wallet);
      var account = accountIdentity();
      if (!snapshot || snapshot.storage !== storage || account === null ||
          account !== snapshot.account || storage.getItem(KEY) !== snapshot.raw) return false;
      var bytes = JSON.stringify(wallet);
      if (!valid(JSON.parse(bytes))) return false;
      storage.setItem(KEY, bytes);
      if (storage.getItem(KEY) !== bytes || accountIdentity() !== account) return false;
      snapshots.set(wallet, {storage:storage, raw:bytes, account:account});
      return true;
    } catch (_) { return false; }
  }
  // Incoming receipts are wallet-owned. Callers must hold the existing
  // maomao-wallet-workData-v1 lock and verify the persisted card identity.
  // Old records are never rewritten or guessed across conversations.
  var FINANCE_KEY = 'finance_records';
  function cents(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    var n = Number(value), c = Math.round(n * 100);
    return Number.isFinite(n) && Number.isSafeInteger(c) &&
      Math.abs(n - c / 100) <= 1e-9 ? c : null;
  }
  function receiveUnderLock(storage, input) {
    input = input || {};
    var id = input.paymentId, conversation = input.conversationId, kind = input.kind;
    var amount = cents(input.amount), account = accountIdentity();
    function fail(code) { return {ok:false,code:code}; }
    if (account === null || typeof id !== 'string' || !id.trim() ||
        typeof conversation !== 'string' || !conversation.trim() ||
        input.role !== 'assistant' || (kind !== 'redpacket' && kind !== 'transfer') ||
        amount === null || amount <= 0 || !Number.isFinite(input.now))
      return fail('invalid-payment');
    var wallet = read(storage);
    if (!wallet || accountIdentity() !== account) return fail('wallet-unreadable');
    var matches = wallet.history.filter(function (row) {
      return row && String(row.paymentId || '') === id;
    });
    if (matches.length > 1) return fail('payment-conflict');
    var receipt = matches[0], duplicate = !!receipt;
    if (receipt) {
      if (receipt.type !== 'income' || receipt.category !== kind ||
          cents(receipt.amount) !== amount) return fail('payment-conflict');
      if (receipt.conversationId !== conversation) return fail('payment-identity');
      // A user may legitimately edit/delete the finance projection after a
      // confirmed receipt. Never recreate it during a card-status retry.
      if (receipt.receiptProjection === 'confirmed') return {ok:true,duplicate:true};
      if (receipt.receiptProjection !== 'pending' && receipt.receiptProjection !== 'writing')
        return fail('payment-identity');
    }
    var raw, finance;
    try {
      raw = storage.getItem(FINANCE_KEY);
      finance = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(finance) || accountIdentity() !== account)
        return fail('finance-unreadable');
    } catch (_) { return fail('finance-unreadable'); }
    var rows = finance.filter(function (row) {
      return row && String(row.paymentId || '') === id;
    });
    var category = kind === 'redpacket' ? '红包' : '转账';
    if (rows.length > 1 || (rows.length && (!receipt ||
        rows[0].conversationId !== conversation ||
        (rows[0].type !== 'income' && rows[0].type !== '收入') ||
        cents(rows[0].amount) !== amount || rows[0].category !== category)))
      return fail('finance-conflict');
    if (!receipt) {
      var balance = cents(wallet.balance);
      if (balance === null || !Number.isSafeInteger(balance + amount))
        return fail('balance-range');
      try {
        if (storage.getItem(FINANCE_KEY) !== raw || accountIdentity() !== account)
          return fail('finance-conflict');
      } catch (_) { return fail('finance-unreadable'); }
      receipt = {type:'income',category:kind,title:kind === 'redpacket' ? '收到红包' : '收到转账',
        amount:amount / 100,time:input.now,paymentId:id,conversationId:conversation,
        receiptProjection:'pending'};
      wallet.balance = (balance + amount) / 100;
      wallet.history.unshift(receipt);
      if (!save(storage,wallet)) return fail('wallet-unconfirmed');
    }
    function finish() {
      receipt.receiptProjection = 'confirmed';
      return save(storage,wallet) ? {ok:true,duplicate:duplicate} : fail('finance-pending');
    }
    // A matching persisted projection proves that a prior write reached disk.
    // A missing projection after an uncertain write does not prove deletion
    // versus failed persistence; never silently recreate it in that case.
    if (rows.length) return finish();
    if (receipt.receiptProjection === 'writing') return fail('finance-uncertain');
    receipt.receiptProjection = 'writing';
    if (!save(storage,wallet)) return fail('finance-uncertain');
    try {
      if (accountIdentity() !== account) return fail('finance-uncertain');
      if (storage.getItem(FINANCE_KEY) !== raw) {
        receipt.receiptProjection = 'pending';
        save(storage,wallet);
        return fail('finance-pending');
      }
      finance.push({paymentId:id,conversationId:conversation,amount:amount / 100,
        type:'income',category:category,note:String(input.note || ''),time:receipt.time});
      var bytes = JSON.stringify(finance);
      try { storage.setItem(FINANCE_KEY,bytes); } catch (_) {}
      if (accountIdentity() !== account) return fail('finance-uncertain');
      var observed = storage.getItem(FINANCE_KEY);
      if (observed === bytes) return finish();
      if (observed === raw) {
        // A verified unchanged value allows a retry without crediting twice.
        receipt.receiptProjection = 'pending';
        return save(storage,wallet) ? fail('finance-pending') : fail('finance-uncertain');
      }
      return fail('finance-uncertain');
    } catch (_) { return fail('finance-uncertain'); }
  }
  global.WalletLedger = Object.freeze({read:read, save:save, receiveUnderLock:receiveUnderLock});
})(window);
