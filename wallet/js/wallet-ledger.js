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
    if (scope && (scope.ready !== true || !scope.accountId)) return null;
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
  // Generic wallet-owned transaction for every balance mutation that is not an
  // incoming chat receipt (charge / withdraw / spend / refund). Callers MUST hold
  // the existing 'maomao-wallet-workData-v1' lock. Idempotent by input.id: the
  // same id can credit/debit at most once, while an interrupted finance
  // projection is recoverable on a later retry. Snapshot verification guards
  // concurrent writers; no legacy record is rewritten or guessed.
  function transactUnderLock(storage, input) {
    input = input || {};
    var id = input.id;
    var kind = input.kind;                 // charge | withdraw | spend | refund
    var amount = cents(input.amount);
    var account = accountIdentity();
    var credits = { charge:true, refund:true };
    function fail(code) { return { ok:false, code:code }; }
    if (account === null || typeof id !== 'string' || !id.trim() ||
        ['charge','withdraw','spend','refund'].indexOf(kind) < 0 ||
        amount === null || amount <= 0 || !Number.isFinite(input.now))
      return fail('invalid-transaction');
    var wallet = read(storage);
    if (!wallet || accountIdentity() !== account) return fail('wallet-unreadable');
    var matches = wallet.history.filter(function (row) {
      return row && String(row.transactionId || '') === id;
    });
    if (matches.length > 1) return fail('transaction-conflict');
    var entry = matches[0], duplicate = !!entry;
    var isCredit = credits[kind] === true;
    if (entry) {
      if (entry.projectFinance !== (input.projectFinance === true) || entry.kind !== kind || cents(entry.amount) !== amount ||
          (entry.type === 'income') !== isCredit) return fail('transaction-conflict');
      if (entry.txProjection === 'confirmed') return { ok:true, duplicate:true };
      if (entry.txProjection !== 'pending' && entry.txProjection !== 'writing')
        return fail('transaction-identity');
    }
    // Verify the finance projection BEFORE any wallet write. A corrupt
    // projection must never be paired with an already-applied debit/credit.
    var raw, finance, rows = [];
    if (input.projectFinance === true) {
      try {
        raw = storage.getItem(FINANCE_KEY);
        finance = raw === null ? [] : JSON.parse(raw);
        if (!Array.isArray(finance) || accountIdentity() !== account) return fail('finance-unreadable');
      } catch (_) { return fail('finance-unreadable'); }
      rows = finance.filter(function (row) {
        return row && String(row.transactionId || '') === id;
      });
      if (rows.length > 1 || (!entry && rows.length)) return fail('finance-conflict');
      if (rows.length && (cents(rows[0].amount) !== amount ||
          ((rows[0].type === 'income' || rows[0].type === '收入') !== isCredit)))
        return fail('finance-conflict');
    }
    if (!entry) {
      var balance = cents(wallet.balance);
      if (balance === null) return fail('balance-invalid');
      var signed = isCredit ? amount : -amount;
      if (!Number.isSafeInteger(balance + signed)) return fail('balance-range');
      if (!isCredit && balance + signed < 0) return fail('insufficient-balance');
      entry = {
        type: isCredit ? 'income' : 'expense',
        kind: kind,
        category: String(input.category || kind),
        title: String(input.title || kind),
        amount: amount / 100,
        note: String(input.note || ''),
        time: input.now,
        transactionId: id,
        projectFinance: input.projectFinance === true,
        txProjection: 'pending'
      };
      wallet.balance = (balance + signed) / 100;
      wallet.history.unshift(entry);
      if (!save(storage, wallet)) return fail('wallet-unconfirmed');
    }
    function finish() {
      entry.txProjection = 'confirmed';
      return save(storage, wallet) ? { ok:true, duplicate:duplicate } : fail('finance-pending');
    }
    if (input.projectFinance !== true) return finish();
    if (rows.length) return finish();
    if (entry.txProjection === 'writing') return fail('finance-uncertain');
    entry.txProjection = 'writing';
    if (!save(storage, wallet)) return fail('finance-uncertain');
    try {
      if (accountIdentity() !== account) return fail('finance-uncertain');
      if (storage.getItem(FINANCE_KEY) !== raw) {
        entry.txProjection = 'pending';
        save(storage, wallet);
        return fail('finance-pending');
      }
      finance.push({
        transactionId: id,
        amount: amount / 100,
        type: isCredit ? 'income' : 'expense',
        category: String(input.financeCategory || entry.category),
        note: String(input.financeNote || entry.note || entry.title),
        time: entry.time
      });
      var bytes = JSON.stringify(finance);
      try { storage.setItem(FINANCE_KEY, bytes); } catch (_) {}
      if (accountIdentity() !== account) return fail('finance-uncertain');
      var observed = storage.getItem(FINANCE_KEY);
      if (observed === bytes) return finish();
      if (observed === raw) {
        entry.txProjection = 'pending';
        return save(storage, wallet) ? fail('finance-pending') : fail('finance-uncertain');
      }
      return fail('finance-uncertain');
    } catch (_) { return fail('finance-uncertain'); }
  }
  function captureSession() {
    var session = global.__MAO_ACCOUNT_SCOPE__, id = accountIdentity();
    return function () {
      return id !== null && session === global.__MAO_ACCOUNT_SCOPE__ && accountIdentity() === id;
    };
  }

  // One durable intent per checkout. The same cart must resume the original
  // debit until the order and cart removal have both been verified.
  function checkoutUnderLock(storage, app, cart, signature, method, total, party) {
    var active = captureSession();
    var key = app + '_checkout_pending_v1', orderKey = app + '_orders';
    function put(k, value) {
      if (!active()) throw Error('account');
      var bytes = JSON.stringify(value);
      storage.setItem(k, bytes);
      if (!active() || storage.getItem(k) !== bytes) throw Error('unverified');
    }
    function list(k) {
      var raw = storage.getItem(k);
      var rows = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(rows)) throw Error('invalid-list');
      return rows;
    }
    if (!active() || !cents(total) || total <= 0 ||
        (cart !== null && storage.getItem(app + '_cart') !== cart)) throw Error('stale-cart');
    var pending = storage.getItem(key);
    var intent = pending === null ? null : JSON.parse(pending);
    var identity = JSON.stringify([accountIdentity(), cart, signature, method, total, party]);
    if (pending !== null && (!intent || !intent.id || intent.identity !== identity)) throw Error('pending-order');
    list(orderKey);
    list(FINANCE_KEY);
    if (intent && typeof intent.id !== 'string') throw Error('invalid-intent');
    if (!intent) {
      intent = { id: app + '_' + Date.now() + '_' + Math.random().toString(36).slice(2), identity: identity };
    }
    return {
      id: intent.id,
      start: function () { if (!pending) put(key, intent); },
      cancel: function () { if (!pending && active()) storage.removeItem(key); },
      finish: function (order) {
        var orders = list(orderKey);
        if (!orders.some(function (o) { return o && o.txnId === intent.id; })) {
          order.txnId = intent.id;
          orders.push(order);
          put(orderKey, orders);
        }
        if (cart !== null && storage.getItem(app + '_cart') === cart) {
          put(app + '_cart', app === 'shop' ? [] : {});
        }
        if (!active()) throw Error('account');
        storage.removeItem(key);
        if (storage.getItem(key) !== null) throw Error('pending');
      }
    };
  }

  /* Close-pay monthly quota. `used` only counts against the month named
   * in cp.month ('YYYY-MM', local). A stale month means the stored used
   * belongs to that past month and the current month starts at 0.
   * Legacy records without month: infer from the newest history row —
   * if it predates this month the used is stale; with no history the
   * used is conservatively treated as current-month (never invent
   * quota). Returns yuan, or null when used is not a valid amount. */
  function closePayMonthKey(date) {
    var d = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function closePayEffectiveUsed(cp, now) {
    if (!cp || typeof cp !== 'object') return null;
    var usedCents = cents(cp.used == null ? 0 : cp.used);
    if (usedCents === null || usedCents < 0) return null;
    var current = closePayMonthKey(now);
    if (typeof cp.month === 'string' && /^\d{4}-\d{2}$/.test(cp.month)) {
      return cp.month === current ? usedCents / 100 : 0;
    }
    var history = Array.isArray(cp.history) ? cp.history : [];
    var latest = 0;
    history.forEach(function (row) {
      var t = row && Number(row.time);
      if (Number.isFinite(t) && t > latest) latest = t;
    });
    if (latest && closePayMonthKey(latest) !== current) return 0;
    return usedCents / 100;
  }

  function closePayUnderLock(storage, checkout, cp, amount, note) {
    if (!cp || !cp.enabled || !cp.roleName || (cp.history != null && !Array.isArray(cp.history))) return false;
    var active = captureSession();
    var raw = storage.getItem('close_pay');
    var effective = closePayEffectiveUsed(cp), used = effective === null ? null : cents(effective), limit = cents(cp.limit);
    var cost = cents(amount);
    var history = cp.history || [];
    var existing = history.find(function (row) { return row && row.txnId === checkout.id; });
    if (used === null || used < 0 || limit === null || cost === null || cost <= 0 ||
        (existing ? cents(existing.amount) !== cost : used + cost > limit)) return false;
    checkout.start();
    var result = transactUnderLock(storage, {
      id: checkout.id, kind: 'spend', amount: amount, now: Date.now(),
      category: 'close_pay', title: '亲密付 · ' + cp.roleName + ' · ' + note,
      projectFinance: true, financeCategory: '亲密付', financeNote: '亲密付给' + cp.roleName + ' · ' + note
    });
    if (!result.ok) {
      if (['insufficient-balance','wallet-unreadable','balance-invalid','balance-range'].includes(result.code)) checkout.cancel();
      return false;
    }
    if (existing) return true;
    if (!active() || storage.getItem('close_pay') !== raw) return false;
    cp.used = (used + cost) / 100;
    cp.month = closePayMonthKey();
    cp.history = history;
    history.push({txnId:checkout.id, amount:amount, note:note, time:Date.now(),
      roleId: cp.roleId || '', roleName: cp.roleName || '', month: cp.month});
    var bytes = JSON.stringify(cp);
    storage.setItem('close_pay', bytes);
    return storage.getItem('close_pay') === bytes;
  }

  global.WalletLedger = Object.freeze({captureSession, checkoutUnderLock, closePayUnderLock, closePayMonthKey, closePayEffectiveUsed, read:read, save:save, receiveUnderLock:receiveUnderLock, transactUnderLock:transactUnderLock});
})(window);
