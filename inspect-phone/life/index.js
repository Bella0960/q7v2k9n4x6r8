/**
 * MAOMAO Character Life Core 公共出口。
 *
 * 浏览器中通过 window.MaoInspectLife 使用；Node 测试直接 import。
 * 自动引导只初始化当前 URL 指定角色的 Life Root，不会自动请求 AI。
 */

import {
  LIFE_SCHEMA_VERSION,
  LIFE_STORAGE_PREFIX,
  LifeError,
  assertRoleId,
  dayKey,
  lifeStorageKey,
  normalizeGeneratedPlan,
  scheduleStatus
} from './life-contracts.js';
import { LifeRepository } from './life-repository.js';
import { LifeStateService } from './life-state-service.js';
import { LifeEventService } from './life-event-service.js';
import { LifeContextBuilder } from './life-context-builder.js';
import {
  LifeGenerationService,
  createPhoneApiRequester
} from './life-generation-service.js';
import { createLifeApps } from './apps/index.js';

export * from './life-contracts.js';
export * from './apps/index.js';
export { LifeRepository } from './life-repository.js';
export { LifeStateService } from './life-state-service.js';
export { LifeEventService } from './life-event-service.js';
export { LifeContextBuilder } from './life-context-builder.js';
export { LifeGenerationService, createPhoneApiRequester } from './life-generation-service.js';

export function resolveInspectAccount(globalObject = globalThis) {
  const guard = globalObject.InspectPhoneAccountGuard;
  if (guard && typeof guard.state === 'function') {
    const state = guard.state();
    if (state?.mode === 'blocked') {
      throw new LifeError('ACCOUNT_SCOPE_BLOCKED', '账号作用域校验未通过，已停止生活核心读写');
    }
    return state?.accountId || null;
  }

  const documentRef = globalObject.document;
  const meta = documentRef?.querySelector?.('meta[name="mao-account-id"]');
  const metaAccountId = meta?.getAttribute?.('content')?.trim() || '';
  const scope = globalObject.__MAO_ACCOUNT_SCOPE__;

  if (metaAccountId) {
    if (!scope || scope.ready !== true || String(scope.accountId || '') !== metaAccountId) {
      throw new LifeError('ACCOUNT_SCOPE_MISMATCH', '页面账号与运行时账号作用域不一致');
    }
    return metaAccountId;
  }

  if (scope?.ready === true && scope.accountId) {
    throw new LifeError('ACCOUNT_SCOPE_MISMATCH', '运行时存在认证账号，但页面缺少账号 meta');
  }
  return null;
}

function findRole(roleId, explicitRole, PhoneStorage) {
  if (explicitRole && String(explicitRole.id ?? explicitRole.roleId) === String(roleId)) {
    return explicitRole;
  }
  try {
    const result = PhoneStorage?.result?.getCharacters
      ? PhoneStorage.result.getCharacters()
      : PhoneStorage?.getCharacters?.();
    const list = result?.ok ? result.value : (Array.isArray(result) ? result : []);
    return list.find(role => String(role.id ?? role.roleId) === String(roleId)) || explicitRole || null;
  } catch {
    return explicitRole || null;
  }
}

export function createLifeCore(options = {}) {
  const roleId = assertRoleId(options.roleId || options.role?.id || options.role?.roleId);
  const runtime = typeof window !== 'undefined' ? window : options.globalObject || globalThis;
  const accountId = runtime.document ? resolveInspectAccount(runtime) : options.accountId;
  if (!accountId || (runtime.document && (!/^MAO-[A-Z0-9]{12,24}$/.test(accountId) ||
      (options.accountId !== undefined && options.accountId !== accountId)))) {
    throw new LifeError('ACCOUNT_REQUIRED', 'Account scope unavailable');
  }
  const clock = options.clock || Date.now;
  const storage = options.storage ||
    (options.globalObject || globalThis).localStorage ||
    null;
  const phoneStorage = options.contextStorage ||
    (options.globalObject || globalThis).PhoneStorage ||
    null;
  const resolvedRole = runtime.document ? findRole(roleId, null, runtime.PhoneStorage) :
    options.role || findRole(roleId, null, phoneStorage);
  if (runtime.document && (!resolvedRole || (resolvedRole.ownerAccountId && resolvedRole.ownerAccountId !== accountId))) {
    throw new LifeError('ROLE_SCOPE_MISMATCH', 'Role unavailable');
  }

  const repository = options.repository || new LifeRepository({
    roleId,
    accountId,
    storage,
    clock
  });
  const stateService = options.stateService || new LifeStateService({ repository, clock });
  const eventService = options.eventService || new LifeEventService({
    repository,
    stateService,
    clock
  });
  const contextBuilder = options.contextBuilder || new LifeContextBuilder({
    roleId,
    accountId,
    role: resolvedRole,
    storage: phoneStorage,
    repository,
    memoryReaders: options.memoryReaders,
    worldbookFilter: options.worldbookFilter,
    clock
  });
  const generationService = options.generationService || new LifeGenerationService({
    repository,
    eventService,
    stateService,
    contextBuilder,
    assertScope: runtime.document ? () => {
      const active = resolveInspectAccount(runtime);
      const card = findRole(roleId, null, runtime.PhoneStorage);
      if (active !== accountId || !card || (card.ownerAccountId && card.ownerAccountId !== active))
        throw new LifeError('ROLE_SCOPE_MISMATCH', '角色或会话已变更');
    } : undefined,
    requester: options.requester,
    PhoneAPI: options.PhoneAPI,
    apiConfig: options.apiConfig,
    clock
  });
  const apps = options.apps === false ? null : createLifeApps({
    roleId,
    accountId,
    events: eventService,
    clock
  }, { storage });

  return {
    schema: LIFE_SCHEMA_VERSION,
    roleId,
    accountId,
    clock,
    storageKey: repository.key,
    repository,
    state: stateService,
    events: eventService,
    context: contextBuilder,
    generation: generationService,
    apps,
    calendar: apps?.calendar || null,
    notes: apps?.notes || null,
    album: apps?.album || null,
    finance: apps?.finance || null,
    shopping: apps?.shopping || null,
    takeout: apps?.takeout || null,
    activity: apps?.activity || null,
    initialize(role = resolvedRole) {
      return stateService.getOrInit(role);
    }
  };
}

let defaultCore = null;
let bootstrapError = null;

export function getDefaultLifeCore() {
  return defaultCore;
}

export function getBootstrapError() {
  return bootstrapError;
}

export async function bootstrapCurrentInspectPhone(options = {}) {
  if (defaultCore) return defaultCore;
  if (bootstrapError && !options.retry) throw bootstrapError;

  try {
    const globalObject = options.globalObject || globalThis;
    const locationRef = globalObject.location;
    const params = new URLSearchParams(options.search || locationRef?.search || '');
    const roleId = options.roleId || params.get('id') || params.get('roleId');
    if (!roleId) return null;

    const PhoneStorage = options.PhoneStorage || globalObject.PhoneStorage || null;
    const role = findRole(roleId, options.role, PhoneStorage);
    const core = createLifeCore({
      roleId,
      role,
      PhoneStorage,
      ...options
    });
    core.initialize();
    defaultCore = core;
    bootstrapError = null;
    return core;
  } catch (error) {
    bootstrapError = error;
    if (typeof console !== 'undefined') {
      console.warn('[MaoInspectLife] 初始化未完成：', error?.code || error?.message || error);
    }
    if (options.throwOnError) throw error;
    return null;
  }
}

if (typeof globalThis !== 'undefined' && typeof window !== 'undefined') {
  globalThis.MaoInspectLife = {
    version: LIFE_SCHEMA_VERSION,
    prefix: LIFE_STORAGE_PREFIX,
    create: createLifeCore,
    bootstrap: bootstrapCurrentInspectPhone,
    getDefault: getDefaultLifeCore,
    getBootstrapError,
    resolveAccount: resolveInspectAccount,
    storageKey: lifeStorageKey,
    dayKey,
    scheduleStatus,
    normalizeGeneratedPlan
  };

  const start = () => { bootstrapCurrentInspectPhone(); };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    setTimeout(start, 0);
  }
}
