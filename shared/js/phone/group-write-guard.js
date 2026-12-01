/* MAOMAO group write guard: one cross-tab critical section for phone_groups.
 * Scope is the signed-in account plus the group id. The critical section uses
 * the native Web Locks API only. A browser without a real cross-tab lock is
 * refused, never downgraded to a snapshot compare or a localStorage lease.
 * Inside the lock the latest stored group is re-read, re-validated and only
 * then written back with a read-after-write confirmation.
 */
(function (root) {
  'use strict';
  if (root.MAOGroupWriteGuard) return;
  var KEY = 'phone_groups';
  var LOCK_PREFIX = 'maomao:group-write:v1:';
  var DEFAULT_TIMEOUT = 4000;

  function id(v) { return String(v == null ? '' : v).trim(); }
  function fail(code, message, extra) {
    var out = { ok: false, code: code, message: message };
    if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  function doc() {
    try { return root.document || null; } catch (e) { return null; }
  }
  function hostName() {
    try { return String(root.location && root.location.hostname || '').toLowerCase(); }
    catch (e) { return null; }
  }
  // Same account-isolation contract the encounter engine already uses: a real
  // page must carry the Worker-injected account meta and a ready scope, while
  // local development may run as the single unborn account.
  function accountScope() {
    var host = hostName();
    if (host === null) return fail('ACCOUNT_UNKNOWN', '无法确认页面所属站点，已拒绝写入群资料');
    var localDev = !host || host === 'localhost' || host === '127.0.0.1' ||
      host === '::1' || /\.localhost$/.test(host);
    var node = doc();
    var idNode = null, roleNode = null;
    try {
      if (node && typeof node.querySelector === 'function') {
        idNode = node.querySelector('meta[name="mao-account-id"]');
        roleNode = node.querySelector('meta[name="mao-account-role"]');
      }
    } catch (e) { return fail('ACCOUNT_UNKNOWN', '无法读取账号上下文，已拒绝写入群资料'); }
    var pageId = idNode ? id(idNode.content) : '';
    var pageRole = roleNode ? id(roleNode.content) : '';
    var scope = root.__MAO_ACCOUNT_SCOPE__;
    if (pageId || pageRole || !localDev) {
      if (!/^MAO-[A-Z0-9]{12,24}$/.test(pageId) ||
          (pageRole !== 'super_admin' && pageRole !== 'user') ||
          !scope || scope.ready !== true ||
          scope.accountId !== pageId || scope.role !== pageRole) {
        return fail('ACCOUNT_NOT_READY', '账号隔离尚未就绪，已拒绝写入群资料；请从正式账号入口重新登录');
      }
      return { ok: true, accountId: pageId, role: pageRole, localDev: false };
    }
    return { ok: true, accountId: '', role: '', localDev: true };
  }
  function readStore() {
    var raw;
    try { raw = root.localStorage.getItem(KEY); }
    catch (e) { return fail('STORAGE_UNAVAILABLE', '本地存储不可用，已停止写入并保留原数据'); }
    if (raw == null || raw === '') return { ok: true, raw: raw, groups: [] };
    var parsed;
    try { parsed = JSON.parse(raw); }
    catch (e) { return fail('CORRUPTED', '群资料已损坏，已停止写入并保留原数据，请先备份后修复'); }
    if (!Array.isArray(parsed)) return fail('CORRUPTED', '群资料格式异常，已停止写入并保留原数据');
    return { ok: true, raw: raw, groups: parsed };
  }
  function groupIndexes(groups, gid) {
    var hits = [];
    groups.forEach(function (group, index) { if (group && id(group.id) === gid) hits.push(index); });
    return hits;
  }
  // A group is only writable when every member can be identified exactly.
  // Duplicated or missing ids would let one member act for another.
  function validateGroup(group) {
    if (!group || typeof group !== 'object' || Array.isArray(group))
      return fail('INVALID_GROUP', '群资料无效，已停止写入');
    if (!id(group.id)) return fail('INVALID_GROUP', '群编号缺失，已停止写入');
    if (!Array.isArray(group.members)) return fail('INVALID_GROUP', '群成员数据无效，已停止写入');
    var seen = Object.create(null), duplicate = false, missing = false;
    group.members.forEach(function (member) {
      var key = id(member && member.id);
      if (!key || key === '__user') missing = true;
      if (key && seen[key]) duplicate = true;
      if (key) seen[key] = true;
    });
    if (duplicate) return fail('DUPLICATE_MEMBER', '群成员身份重复，已停止写入并保留原数据');
    if (missing) return fail('INVALID_MEMBER', '群成员身份缺失，已停止写入并保留原数据');
    return { ok: true };
  }
  function serialize(value) {
    try { return JSON.stringify(value); } catch (e) { return null; }
  }
  function supported() {
    var locks = root.navigator && root.navigator.locks;
    return !!(locks && typeof locks.request === 'function');
  }
  function read(groupId) {
    var scope = accountScope();
    if (!scope.ok) return scope;
    var gid = id(groupId);
    if (!gid) return fail('INVALID_GROUP', '群编号无效');
    var store = readStore();
    if (!store.ok) return store;
    var hits = groupIndexes(store.groups, gid);
    if (!hits.length) return fail('GROUP_MISSING', '群聊已不存在');
    if (hits.length > 1) return fail('DUPLICATE_GROUP', '群资料出现重复记录');
    var group = store.groups[hits[0]];
    var valid = validateGroup(group);
    if (!valid.ok) return valid;
    var serialized = serialize(group);
    if (serialized == null) return fail('INVALID_GROUP', '群资料无法序列化');
    return { ok: true, accountId: scope.accountId, group: group, serialized: serialized };
  }
  /* request: { groupId, expect?: serialized, timeout?: ms, task(latest, commit) }
   * task must be synchronous. commit(latest) writes the group inside the lock
   * and returns true only after a successful read-back. */
  function run(request) {
    request = request || {};
    var scope = accountScope();
    if (!scope.ok) return Promise.resolve(scope);
    if (!supported()) {
      return Promise.resolve(fail('LOCK_UNAVAILABLE',
        '当前浏览器不支持跨页面安全锁，已拒绝写入；请更新浏览器后重试，或只保留一个群聊页面'));
    }
    var gid = id(request.groupId);
    if (!gid) return Promise.resolve(fail('INVALID_GROUP', '群编号无效'));
    var expect = request.expect == null ? null : String(request.expect);
    var timeout = Number(request.timeout) > 0 ? Number(request.timeout) : DEFAULT_TIMEOUT;
    var lockName = LOCK_PREFIX + scope.accountId + ':' + gid;
    var controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    var timer = null;
    if (controller && typeof root.setTimeout === 'function') {
      timer = root.setTimeout(function () { try { controller.abort(); } catch (e) {} }, timeout);
    }
    function section() {
      var current = accountScope();
      if (!current.ok) return current;
      if (current.accountId !== scope.accountId || current.role !== scope.role)
        return fail('ACCOUNT_CHANGED', '等待期间账号已切换，本次群操作已取消；请重新打开群聊');
      var store = readStore();
      if (!store.ok) return store;
      var hits = groupIndexes(store.groups, gid);
      if (hits.length > 1) return fail('DUPLICATE_GROUP', '群资料出现重复记录，已停止写入并保留原数据');
      if (!hits.length && request.allowMissing !== true) return fail('GROUP_MISSING', '群聊已不存在，操作未保存');
      var index = hits.length ? hits[0] : -1;
      var group = index >= 0 ? store.groups[index] : null;
      var baseline = null;
      if (group) {
        var valid = validateGroup(group);
        if (!valid.ok) return valid;
        baseline = serialize(group);
        if (baseline == null) return fail('INVALID_GROUP', '群资料无法序列化');
        if (expect != null && expect !== baseline) {
          return fail('STALE_GROUP', '群状态已在其他页面更新，本次操作已取消；请确认最新状态后重试',
            { group: group, serialized: baseline });
        }
      }
      var committed = false, deleted = false, created = false;
      function writeGroups(next) {
        var narrow = accountScope();
        if (!narrow.ok || narrow.accountId !== scope.accountId || narrow.role !== scope.role) return false;
        var payload;
        try { payload = JSON.stringify(next); } catch (e) { return false; }
        function rollback() {
          try {
            if (store.raw == null) root.localStorage.removeItem(KEY);
            else root.localStorage.setItem(KEY, store.raw);
          } catch (e) { /* nothing else can be done safely */ }
        }
        try { root.localStorage.setItem(KEY, payload); }
        catch (e) { rollback(); return false; }
        var readBack = null;
        try { readBack = root.localStorage.getItem(KEY); } catch (e) { readBack = null; }
        if (readBack !== payload) { rollback(); return false; }
        return true;
      }
      function commit(candidate) {
        if (committed || index < 0) return false;
        var check = validateGroup(candidate);
        if (!check.ok) return false;
        if (id(candidate.id) !== gid) return false;
        var encoded = serialize(candidate);
        if (encoded == null) return false;
        var next = store.groups.slice();
        next[index] = candidate;
        if (!writeGroups(next)) return false;
        committed = true;
        group = candidate;
        baseline = encoded;
        return true;
      }
      function create(candidate) {
        if (committed || index >= 0) return false;
        var check = validateGroup(candidate);
        if (!check.ok) return false;
        if (id(candidate.id) !== gid) return false;
        var next = store.groups.concat([candidate]);
        if (!writeGroups(next)) return false;
        committed = true;
        created = true;
        group = candidate;
        baseline = serialize(candidate);
        return true;
      }
      function removeGroup() {
        if (committed || index < 0) return false;
        var next = store.groups.slice();
        next.splice(index, 1);
        if (!writeGroups(next)) return false;
        committed = true;
        deleted = true;
        return true;
      }
      var result;
      try { result = request.task(group, commit, { remove: removeGroup, create: create, groupId: gid, accountId: scope.accountId }); }
      catch (e) { return fail('TASK_FAILED', '群操作失败，已保留原数据'); }
      if (!result || result.ok !== true) return result || fail('TASK_FAILED', '群操作失败，已保留原数据');
      var outcome = { ok: true, code: result.code || 'OK', message: result.message || '',
        group: deleted ? null : group, serialized: deleted ? null : baseline,
        committed: committed, deleted: deleted, created: created };
      Object.keys(result).forEach(function (key) {
        if (!(key in outcome)) outcome[key] = result[key];
      });
      return outcome;
    }
    var pending;
    try {
      pending = root.navigator.locks.request(lockName,
        controller ? { mode: 'exclusive', signal: controller.signal } : { mode: 'exclusive' },
        function () { return section(); });
    } catch (e) {
      if (timer) root.clearTimeout(timer);
      return Promise.resolve(fail('LOCK_FAILED', '群操作未能锁定，已取消且未写入'));
    }
    return Promise.resolve(pending).then(function (result) {
      if (timer) root.clearTimeout(timer);
      return result;
    }, function (error) {
      if (timer) root.clearTimeout(timer);
      if (error && error.name === 'AbortError')
        return fail('LOCK_TIMEOUT', '群资料正在另一个页面处理，请稍后重试；本次未写入');
      return fail('LOCK_FAILED', '群操作未能安全完成，已取消且未写入');
    });
  }
  root.MAOGroupWriteGuard = Object.freeze({
    supported: supported,
    scope: accountScope,
    read: read,
    run: run,
    serialize: serialize
  });
})(typeof window !== 'undefined' ? window : globalThis);
