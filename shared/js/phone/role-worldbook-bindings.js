/* Shared role-worldbook binding bridge. Character records remain the primary
 * identity source; chat_worldbooks_<id> stays readable and writable for legacy pages.
 * No implicit migration writes: only an explicit Save changes user data.
 */
(function (global) {
  'use strict';
  var CHARACTERS = 'ai_custom_characters';
  var PREFIX = 'chat_worldbooks_';
  var FOUNDER_ROLE = 'super_admin';
  var ACCOUNT_ID_PATTERN = /^MAO-[A-Z0-9]{12,24}$/;

  /* R38-B: real authenticated pages must prove account isolation is installed.
   *
   * The Worker's injectAccountScope() inserts <meta name="mao-account-id"> plus
   * /shared/js/mao-account-scope.js into <head> before any app script runs.
   * For a normal account that script replaces window.localStorage with a Proxy
   * that maps every logical key to `__mao_account_v1__<accountId>__<key>`, so
   * two accounts sharing one browser physically cannot see each other's data.
   * The single super_admin deliberately keeps the raw storage so the creator's
   * pre-account data stays readable.
   *
   * The failure this guards: when the meta is present but the scope runtime did
   * not finish (script blocked, storage unavailable, identity swapped), raw
   * localStorage is still installed. Reading then returns the creator's
   * unscoped keys — i.e. one account would silently read another account's
   * mounts. So a declared-but-unready scope must fail closed instead of falling
   * back to the unscoped path.
   *
   * No meta at all means an unauthenticated/local/unit-test context; that keeps
   * the existing behaviour so offline pages and fixtures still work.
   */
  function accountGuard() {
    var declared = '';
    try {
      var meta = (typeof document !== 'undefined' && document &&
        typeof document.querySelector === 'function')
        ? document.querySelector('meta[name="mao-account-id"]')
        : null;
      declared = meta ? String(meta.content || '').trim() : '';
    } catch (error) {
      declared = '';
    }
    if (!declared) return { ok: true, scoped: false, accountId: '', role: '' };
    if (!ACCOUNT_ID_PATTERN.test(declared)) return { ok: false, error: 'ACCOUNT_IDENTITY_INVALID' };
    var scope = global.__MAO_ACCOUNT_SCOPE__;
    if (!scope || scope.ready !== true) return { ok: false, error: 'ACCOUNT_SCOPE_UNAVAILABLE' };
    if (String(scope.accountId || '') !== declared) return { ok: false, error: 'ACCOUNT_SCOPE_MISMATCH' };
    // Only the verified founder may touch the unscoped creator storage. Any
    // other role reaching this point would be reading data it does not own.
    var role = String(scope.role || '');
    if (role !== FOUNDER_ROLE && scope.ready !== true) return { ok: false, error: 'ACCOUNT_SCOPE_UNAVAILABLE' };
    return { ok: true, scoped: true, accountId: declared, role: role };
  }

  function idsOf(value) {
    var arr = Array.isArray(value) ? value : [];
    var seen = Object.create(null);
    return arr.map(function (v) {
      return v && typeof v === 'object' ? v.id : v;
    }).filter(function (v) {
      if (v == null) return false;
      var id = String(v).trim();
      if (!id || seen[id]) return false;
      seen[id] = true;
      return true;
    }).map(String);
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function readRaw(key) { return localStorage.getItem(key); }
  function decode(raw, fallback) { return raw == null ? fallback : JSON.parse(raw); }
  function getState(roleId, overrideRole) {
    roleId = String(roleId == null ? '' : roleId).trim();
    if (!roleId) return { ok: false, error: 'MISSING_ROLE_ID' };
    var guard = accountGuard();
    if (!guard.ok) return guard;
    try {
      var all;
      try {
        all = decode(readRaw(CHARACTERS), []);
      } catch (parseCharacters) {
        // 角色库本身不是合法 JSON —— 是数据损坏，不是存储不可读。
        return { ok: false, error: 'CORRUPT_CHARACTERS' };
      }
      if (!Array.isArray(all)) return { ok: false, error: 'CORRUPT_CHARACTERS' };
      var role = all.find(function (item) { return item && String(item.id) === roleId; }) || overrideRole || null;
      var legacyRaw = readRaw(PREFIX + roleId);
      var legacy;
      try {
        legacy = decode(legacyRaw, null);
      } catch (parseLegacy) {
        // 挂载记录损坏：保留原值不动，明确告知，便于页面阻断而不是静默清空。
        return { ok: false, error: 'CORRUPT_LEGACY_BINDING' };
      }
      var legacyIds = [];
      if (legacyRaw != null) {
        if (Array.isArray(legacy)) legacyIds = legacy;
        else if (legacy && Array.isArray(legacy.worldbookIds)) legacyIds = legacy.enabled === false ? [] : legacy.worldbookIds;
        else return { ok: false, error: 'CORRUPT_LEGACY_BINDING' };
      }
      var primary = role && Array.isArray(role.worldBookIds) ? role.worldBookIds : [];
      // Nothing is mounted by default, including books marked global.
      // A character's explicit worldBookIds or saved chat mount is required.
      // Read-only change: do not rewrite or delete any legacy stored binding.
      // An explicitly disabled legacy object is a user opt-out, not a stale list.
      var suspended = legacy && !Array.isArray(legacy) && legacy.enabled === false;
      // An explicitly saved empty chat mount must win over a stale role field.
      // Otherwise unchecking the last book in chat settings could silently
      // resurrect that same book from old character data.
      var explicitClear = legacyRaw != null && legacyIds.length === 0;
      var ids = suspended || explicitClear ? [] : idsOf(primary.concat(legacyIds));
      return {
        ok: true, ids: ids,
        hasBinding: !!(role && Array.isArray(role.worldBookIds)) || legacyRaw != null,
        hasConflict: !!(role && Array.isArray(role.worldBookIds) && legacyRaw != null &&
          !same(idsOf(primary), idsOf(legacyIds))),
        role: role
      };
    } catch (e) {
      return { ok: false, error: 'STORAGE_READ_FAILED' };
    }
  }
  function restore(key, raw) {
    if (raw == null) localStorage.removeItem(key);
    else localStorage.setItem(key, raw);
  }
  function save(roleId, selected, options) {
    roleId = String(roleId == null ? '' : roleId).trim();
    if (!roleId || !Array.isArray(selected)) return { ok: false, error: 'INVALID_INPUT' };
    // R38-B: refuse the write before touching storage when the page declared an
    // account but its isolation runtime is not proven. Writing here would land
    // in the creator's unscoped keys and overwrite another account's mounts.
    var guard = accountGuard();
    if (!guard.ok) return guard;
    var values = idsOf(selected);
    options = options || {};
    var legacyKey = PREFIX + roleId, beforeChars, beforeLegacy;
    try {
      // Refuse to destroy an unreadable source or overwrite a damaged legacy binding.
      var prior = getState(roleId);
      if (!prior.ok) return prior;
      beforeChars = readRaw(CHARACTERS);
      beforeLegacy = readRaw(legacyKey);
      var roles = options.roles || decode(beforeChars, []);
      if (!Array.isArray(roles)) return { ok: false, error: 'CORRUPT_CHARACTERS' };
      var index = roles.findIndex(function (item) { return item && String(item.id) === roleId; });
      if (options.requireRole && index < 0) return { ok: false, error: 'ROLE_NOT_FOUND' };
      var nextRoles = roles.slice();
      if (index >= 0) {
        nextRoles[index] = Object.assign({}, roles[index], { worldBookIds: values.slice() });
      }
      // Persist the small binding first. If the large character record then
      // exceeds quota, only the small key needs rollback; the original role
      // list has never been overwritten.
      localStorage.setItem(legacyKey, JSON.stringify(values));
      if (index >= 0) {
        localStorage.setItem(CHARACTERS, JSON.stringify(nextRoles));
      }
      var stored = decode(readRaw(legacyKey), null);
      var actualRoles = decode(readRaw(CHARACTERS), []);
      var actual = Array.isArray(actualRoles) && actualRoles.find(function (item) {
        return item && String(item.id) === roleId;
      });
      if (!same(stored, values) || (index >= 0 && (!actual || !same(actual.worldBookIds, values)))) {
        throw new Error('BINDING_READBACK_MISMATCH');
      }
      return { ok: true, ids: values, updatedRole: index >= 0 };
    } catch (e) {
      var rollbackOk = true;
      try { if (beforeChars !== undefined && readRaw(CHARACTERS) !== beforeChars) restore(CHARACTERS, beforeChars); }
      catch (ignored) { rollbackOk = false; }
      try { if (beforeLegacy !== undefined && readRaw(legacyKey) !== beforeLegacy) restore(legacyKey, beforeLegacy); }
      catch (ignored) { rollbackOk = false; }
      return { ok: false, error: rollbackOk ? 'STORAGE_WRITE_FAILED' : 'ROLLBACK_FAILED' };
    }
  }
  // Shared selector used by the live binding bridge and the resolver adapter.
  function selectMountedBooks(books, ids) {
    var allowed = new Set(ids.map(String));
    var emitted = new Set();
    return books.filter(function (book) {
      if (!book || book.enabled === false || book.id == null) return false;
      var id = String(book.id);
      if (!allowed.has(id) || emitted.has(id)) return false;
      emitted.add(id);
      return true;
    });
  }

  function filterBooks(roleId, books, role) {
    var selected = getState(roleId, role);
    if (!selected.ok) return selected;
    if (!Array.isArray(books)) return { ok: false, error: 'CORRUPT_WORLDBOOKS' };
    return { ok: true, ids: selected.ids, hasBinding: selected.hasBinding,
      books: selectMountedBooks(books, selected.ids) };
  }

  /**
   * R39-B: 把逻辑存储键解析成「当前页面账号真实的物理键」。
   *
   * 普通账号的 localStorage 被 mao-account-scope.js 映射到
   * `__mao_account_v1__<encodeURIComponent(accountId)>__<逻辑键>`，
   * 因此原生 StorageEvent.key 永远是物理键；页面若继续按逻辑键比较，
   * 跨标签同步必然失效。
   *
   * 唯一 super_admin 与无认证 meta 的本地开发环境使用原生存储，逻辑键即物理键。
   *
   * fail-closed：scope 缺失、未就绪、身份不匹配或账号 ID 非法时返回 null，
   * 绝不退回无前缀键 —— 那会指向创作者数据。
   *
   * @returns {string|null} 物理键；无法安全解析时为 null
   */
  function storageKey(logicalKey) {
    var key = logicalKey == null ? '' : String(logicalKey).trim();
    if (!key) return null;
    var guard = accountGuard();
    if (!guard.ok) return null;
    if (!guard.scoped) return key;
    var scope=global.__MAO_ACCOUNT_SCOPE__;
    if(scope && typeof scope.storageEventKey==='function')return scope.storageEventKey(key);
    if (String(guard.role || '') === FOUNDER_ROLE) return key;
    return '__mao_account_v1__' + encodeURIComponent(guard.accountId) + '__' + key;
  }

  global.RoleWorldbookBindings = Object.freeze({
    read: getState, save: save, filterBooks: filterBooks, selectMountedBooks: selectMountedBooks, storageKey: storageKey
  });
})(window);
