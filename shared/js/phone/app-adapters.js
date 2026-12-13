/* MAOMAOAppAdapters v1 — unified APP-ADAPTERS contract registry and validator.
 *
 * 归属：应用适配器契约协调层。定义并校验「应用如何向统一上下文体系提供自己
 * 拥有的数据」的唯一契约；本身不拥有任何应用数据、不建数据库、不接管其他
 * 应用业务、不做跨应用读取（跨应用读取必须由各应用自己的授权接口完成）。
 *
 * 契约（manifest）：
 * {
 *   appId,                      // 应用身份（唯一、非空）——应用身份 ≠ 业务场景
 *   version,                    // 适配器版本（非空）
 *   supports({scene, taskType}),// 是否支持该业务场景（同步布尔）
 *   prepareContext({            // 异步提供上下文；支持 signal 取消
 *     accountScope, actor, target, scene, taskType, request, signal
 *   })
 * }
 *
 * prepareContext 成功必须返回：
 * { ok:true, appId, version,
 *   ownership:{ accountId, ownerType, ownerId },   // 数据归属（必填，逐一校验）
 *   sections:{}, diagnostics:[] }
 * 失败返回 { ok:false, code, message }——适配器自有失败码原样透传，注册层不吞错。
 *
 * 注册层强制规则（校验器锁定）：
 *  1. appId 唯一且非空；重复注册拒绝。
 *  2. supports/prepareContext 必须为函数；缺一拒绝。
 *  3. prepareContext 成功结果必须携带完整 ownership；缺任一字段拒绝。
 *  4. ownership.accountId 与 accountScope.accountId 不一致 → ACCOUNT_MISMATCH
 *     （跨账号数据在注册层被拒，适配器不得返回他人数据）。
 *  5. signal 已取消时拒绝调用；适配器完成后再取消 → 丢弃过期结果
 *     （REQUEST_ABORTED），不向调用方投递。
 *  6. supports 不支持的场景 → SCENE_NOT_SUPPORTED，不调用适配器。
 *  7. 适配器抛错/拒绝 → 以其 code 透传（无 code 则 ADAPTER_FAILED），不静默。
 */
(function (global) {
  'use strict';

  var NS = global.MAOMAOAppAdapters = { version: 1 };
  var registry = Object.create(null);

  function text(value) { return String(value == null ? '' : value).trim(); }

  NS.register = function (manifest) {
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      return { ok: false, code: 'INVALID_MANIFEST', message: 'manifest must be an object' };
    }
    var appId = text(manifest.appId);
    if (!appId) return { ok: false, code: 'INVALID_MANIFEST', message: 'appId is required' };
    if (registry[appId]) return { ok: false, code: 'APP_ALREADY_REGISTERED', message: appId };
    var version = text(manifest.version);
    if (!version) return { ok: false, code: 'INVALID_MANIFEST', message: 'version is required' };
    if (typeof manifest.supports !== 'function') {
      return { ok: false, code: 'INVALID_MANIFEST', message: 'supports({scene, taskType}) is required' };
    }
    if (typeof manifest.prepareContext !== 'function') {
      return { ok: false, code: 'INVALID_MANIFEST', message: 'prepareContext() is required' };
    }
    registry[appId] = Object.freeze({
      appId: appId,
      version: version,
      supports: manifest.supports,
      prepareContext: manifest.prepareContext
    });
    return { ok: true, appId: appId, version: version };
  };

  NS.has = function (appId) { return !!registry[text(appId)]; };

  NS.list = function () {
    return Object.keys(registry).sort().map(function (appId) {
      return { appId: appId, version: registry[appId].version };
    });
  };

  /* 统一适配器调用入口（异步）。返回契约结果；所有失败都有明确 code。 */
  NS.prepareContext = async function (opts) {
    opts = opts || {};
    var appId = text(opts.appId);
    var entry = registry[appId];
    if (!entry) return { ok: false, code: 'APP_NOT_REGISTERED', message: appId || '(empty appId)' };

    var sig = opts.signal || null;
    if (sig && sig.aborted) return { ok: false, code: 'REQUEST_ABORTED' };

    // 场景门槛：supports 由适配器声明，注册层只透传 scene/taskType（与应用身份严格区分）。
    var gate = capture(function () {
      return entry.supports({ scene: opts.scene, taskType: opts.taskType }) === true;
    });
    if (!gate.ok) return { ok: false, code: 'SUPPORTS_CHECK_FAILED', message: String(gate.error && gate.error.message || gate.error) };
    if (!gate.value) return { ok: false, code: 'SCENE_NOT_SUPPORTED', message: appId };

    var raw;
    try {
      raw = await entry.prepareContext({
        accountScope: opts.accountScope,
        actor: opts.actor,
        target: opts.target,
        scene: opts.scene,
        taskType: opts.taskType,
        request: opts.request,
        signal: sig
      });
    } catch (error) {
      return { ok: false, code: (error && error.code) || 'ADAPTER_FAILED',
        message: String(error && error.message || error) };
    }

    // 取消竞态：适配器完成后再取消的结果一律丢弃。
    if (sig && sig.aborted) return { ok: false, code: 'REQUEST_ABORTED' };

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, code: 'INVALID_ADAPTER_RESULT', message: 'result must be an object' };
    }
    if (raw.ok === false) return raw; // 适配器自有失败原样透传（不吞错）
    if (raw.ok !== true) return { ok: false, code: 'INVALID_ADAPTER_RESULT', message: 'ok must be true or false' };

    var ownership = raw.ownership;
    if (!ownership || typeof ownership !== 'object' || Array.isArray(ownership) ||
        !text(ownership.accountId) || !text(ownership.ownerType) || !text(ownership.ownerId)) {
      return { ok: false, code: 'OWNERSHIP_MISSING',
        message: 'ownership {accountId, ownerType, ownerId} is required' };
    }
    var scopeAccount = opts.accountScope && text(opts.accountScope.accountId);
    if (scopeAccount && text(ownership.accountId) !== scopeAccount) {
      return { ok: false, code: 'ACCOUNT_MISMATCH',
        message: 'adapter returned data owned by ' + text(ownership.accountId) };
    }
    if (raw.sections != null && (typeof raw.sections !== 'object' || Array.isArray(raw.sections))) {
      return { ok: false, code: 'INVALID_ADAPTER_RESULT', message: 'sections must be an object' };
    }

    return {
      ok: true,
      appId: appId,
      version: entry.version,
      ownership: ownership,
      sections: raw.sections || {},
      diagnostics: Array.isArray(raw.diagnostics) ? raw.diagnostics : []
    };
  };

  function capture(fn) {
    try {
      return { ok: true, value: fn() };
    } catch (error) {
      return { ok: false, error: error };
    }
  }
})(window);
