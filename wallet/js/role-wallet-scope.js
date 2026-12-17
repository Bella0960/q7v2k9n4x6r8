/*
 * 角色钱包存储隔离层（第四轮收尾专项）。
 *
 * 无 id / id=me 时完全保持旧版全局 workData，不迁移、不改名、不复制。
 * 从查手机携带 ?id=<roleId> 进入时，只把钱包、购物、外卖的当前业务 key
 * 映射到该角色的本地作用域；商品目录、角色卡、聊天等共享数据仍走原 key。
 *
 * 这不是第二套余额服务：真正的余额仍由 WalletLedger 读写同一个 workData 结构，
 * 只是不同角色使用不同物理 key，避免角色切换后互相覆盖。
 */
(function (window) {
  'use strict';

  function roleIdFromUrl() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      return String(params.get('id') || params.get('roleId') || '').trim();
    } catch (_) {
      return '';
    }
  }

  function safeScope(roleId) {
    return encodeURIComponent(String(roleId).replace(/[^a-zA-Z0-9_\-.:]/g, '_')).slice(0, 160);
  }

  var roleId = roleIdFromUrl();
  if (!roleId || roleId === 'me' || roleId === 'default') {
    window.MaoWalletScope = Object.freeze({ roleId: 'me', scoped: false, storage: window.localStorage });
    return;
  }

  var scope = 'role.' + safeScope(roleId);
  var exactKeys = new Set([
    'workData',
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
    scope: scope,
    storage: scopedStorage,
    mapKey: mapKey
  });
})(window);
