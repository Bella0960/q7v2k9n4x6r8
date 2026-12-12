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
  global.WalletLedger = Object.freeze({read:read, save:save});
})(window);
