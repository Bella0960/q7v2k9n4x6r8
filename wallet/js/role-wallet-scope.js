/*
 * 角色钱包存储隔离层（第四轮收尾专项）。
 *

 * 从查手机携带 ?id=<roleId> 进入时，只把钱包、购物、外卖的当前业务 key
 * 映射到该角色的本地作用域；商品目录、角色卡、聊天等共享数据仍走原 key。
 *
 * 这不是第二套余额服务：真正的余额仍由 WalletLedger 读写同一个 workData 结构，
 * 只是不同角色使用不同物理 key，避免角色切换后互相覆盖。
 */
(function (window) {
  'use strict';

  // Only a page without a role parameter opens the existing personal wallet.
  var params = new URLSearchParams(window.location.search || '');
  if (!params.has('id') && !params.has('roleId')) {
    window.MaoWalletScope = Object.freeze({roleId:'me',scoped:false,storage:window.localStorage});
    return;
  }
  var ids = params.getAll('id').concat(params.getAll('roleId'));
  var roleId = ids[0];
  var guard = window.InspectPhoneAccountGuard;
  var accountId = guard?.state().accountId;
  var valid = accountId && roleId && roleId.trim() === roleId && ids.every(id=>id===roleId);
  var scope = valid ? 'v2.'+accountId+':role.'+encodeURIComponent(roleId) : null;
  var exactKeys = new Set([
    'close_pay','maomao_role_family_cards_v1',
    'workData', 'nini_wallet_data', 'mao_wallet_ios_ui_v1',
    'finance_records',
    'shop_cart',
    'shop_orders',
    'shop_checkout_pending_v1',
    'takeout_cart',
    'takeout_cart_shop_id',
    'takeout_orders',
    'takeout_checkout_pending_v1'
  ]);

  function mapKey(key) {
    if (!scope || guard.state().accountId !== accountId) throw new Error('ACCOUNT_SCOPE_BLOCKED');
    var raw = String(key);
    if (exactKeys.has(raw)) return raw + ':' + scope;
    return raw;
  }

  var nativeStorage = window.localStorage;
  var scopedStorage = {
    get length() { return nativeStorage.length; },
    key: function (index) { return nativeStorage.key(index); },
    getItem: function (key) { return nativeStorage.getItem(mapKey(key)); },
    setItem: function (key, value) { return nativeStorage.setItem(mapKey(key), value); },
    removeItem: function (key) { return nativeStorage.removeItem(mapKey(key)); },
    clear: function () {
      // 故意不提供按角色 clear：避免任何旧代码误清空整站 localStorage。
      throw new Error('角色钱包作用域不支持 clear()');
    }
  };

  try {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: function () { return scopedStorage; }
    });
  } catch (_) {
    // 某些受限 WebView 不允许替换 localStorage；此时保持原对象，由上层显式使用 scope.storage。
  }

  window.MaoWalletScope = Object.freeze({
    roleId: roleId,
    scoped: true,
    blocked: !valid,
    accountId: accountId,
    scope: scope,
    storage: scopedStorage,
    mapKey: mapKey
  });
})(window);
