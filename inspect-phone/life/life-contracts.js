/**
 * MAOMAO 查手机 · Character Life Core 数据契约与纯函数。
 *
 * 这里不访问 DOM、localStorage 或模型接口，方便 Node 单测和浏览器复用。
 * 所有时间统一保存为 epoch milliseconds；展示层再按设备时区格式化。
 */

export const LIFE_SCHEMA_VERSION = 1;
export const LIFE_ROOT_KIND = 'mao.inspect.lifeRoot';
export const LIFE_STORAGE_PREFIX = 'inspect_life_core_v1';

export const LIFE_DOMAINS = Object.freeze([
  'identity',
  'current',
  'habits',
  'schedule',
  'relationships',
  'finance',
  'interests',
  'social',
  'cursor'
]);

// 已知生活应用来源。允许后续新增符合命名规则的应用，避免核心层写死全部业务。
export const LIFE_SOURCE_APPS = Object.freeze([
  'system',
  'calendar',
  'notes',
  'album',
  'finance',
  'shopping',
  'takeout',
  'browser',
  'email',
  'social',
  'messages',
  'chat',
  'life-clock',
  'life-generation'
]);

export const LIFE_EVENT_ORIGINS = Object.freeze([
  'role_action',
  'user_action',
  'ai_generated',
  'system_migration',
  'system'
]);

export class LifeError extends Error {
  constructor(code, message, details = null) {
    super(message || code);
    this.name = 'LifeError';
    this.code = code;
    if (details !== null) this.details = details;
  }
}

export function nowTs(clock) {
  const value = typeof clock === 'function' ? clock() : Date.now();
  if (!Number.isFinite(value) || value < 0) {
    throw new LifeError('INVALID_CLOCK', '生活核心时间源无效');
  }
  return Math.floor(value);
}

export function dayKey(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) throw new LifeError('INVALID_TIME', '时间无法转换为日期');
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function cloneJson(value) {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (error) {
    throw new LifeError('JSON_NOT_SERIALIZABLE', '生活数据必须是可持久化的 JSON', {
      reason: error?.message
    });
  }
}

export function cleanIdPart(value, fallback = 'unknown') {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  return text.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 120) || fallback;
}

export function createId(prefix, clock = Date.now, random = Math.random) {
  const time = nowTs(clock);
  const rand = Math.floor(random() * 1e9).toString(36);
  return `${prefix}_${time.toString(36)}_${rand}`;
}

export function assertRoleId(roleId) {
  const id = String(roleId ?? '').trim();
  if (!id) throw new LifeError('ROLE_ID_REQUIRED', '缺少角色 ID');
  return id;
}

export function normalizeAccountId(accountId) {
  const id = String(accountId ?? '').trim();
  return id || null;
}

export function lifeStorageKey({ accountId, roleId }) {
  const rid = assertRoleId(roleId);
  const aid = normalizeAccountId(accountId);
  if (!aid || aid === 'local-demo') throw new LifeError('ACCOUNT_REQUIRED', 'Missing account');
  const scope = 'ma.' + encodeURIComponent(aid);
  return `${LIFE_STORAGE_PREFIX}:${scope}:role.${encodeURIComponent(rid)}`;
}

export function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function assertPlainObject(value, code = 'INVALID_OBJECT', message = '必须是对象') {
  if (!isPlainObject(value)) throw new LifeError(code, message);
  return value;
}

function validTimestamp(value, { allowFuture = false, now = Date.now(), futureToleranceMs = 60_000 } = {}) {
  const ts = Number(value);
  if (!Number.isFinite(ts) || ts < 0) {
    throw new LifeError('INVALID_TIME', '时间必须是有效的 epoch 毫秒数');
  }
  if (!allowFuture && ts > now + futureToleranceMs) {
    throw new LifeError('FUTURE_OCCURRED_TIME', '已发生事件的时间不能位于未来');
  }
  return Math.floor(ts);
}

/**
 * 统一日程状态。不依赖定时器后台运行；页面刷新后也能根据时间重新推导。
 * 显式终态优先，避免已取消/已完成日程被时间规则改回未来。
 */
export function scheduleStatus(event, at = Date.now()) {
  if (!event || typeof event !== 'object') return 'unknown';
  const explicit = String(event.lifecycleStatus || event.status || event.data?.status || '').toLowerCase();
  if (['completed', 'done', 'finished', 'cancelled', 'canceled', 'failed'].includes(explicit)) {
    if (explicit === 'canceled') return 'cancelled';
    if (explicit === 'failed') return 'failed';
    return 'completed';
  }
  const current = Number(at) || Date.now();
  const scheduledAt = Number(event.scheduledAt ?? event.data?.scheduledAt);
  if (Number.isFinite(scheduledAt)) {
    if (scheduledAt > current) return 'upcoming';
    const occurredAt = Number(event.occurredAt);
    if (Number.isFinite(occurredAt) && occurredAt <= current &&
        ['completed', 'done', 'finished'].includes(explicit)) {
      return 'completed';
    }
    return 'due';
  }
  if (Number.isFinite(Number(event.occurredAt)) && Number(event.occurredAt) <= current) {
    return 'completed';
  }
  return 'unscheduled';
}

export function normalizeEvent(input, context = {}) {
  assertPlainObject(input, 'INVALID_EVENT', '生活事件必须是对象');
  const roleId = assertRoleId(context.roleId || input.roleId);
  const accountId = normalizeAccountId(context.accountId ?? input.ownerAccountId);
  if (input.roleId != null && String(input.roleId) !== roleId) {
    throw new LifeError('ROLE_SCOPE_MISMATCH', '事件角色与生活核心角色不一致');
  }
  if (context.accountId && input.ownerAccountId != null &&
      normalizeAccountId(input.ownerAccountId) !== accountId) {
    throw new LifeError('ACCOUNT_SCOPE_MISMATCH', '事件账号与当前账号不一致');
  }

  const type = String(input.type || 'life.event').trim().slice(0, 80);
  const sourceApp = String(input.sourceApp || input.app || 'system').trim().slice(0, 40);
  if (!/^[a-z][a-z0-9_.-]{0,79}$/i.test(type)) {
    throw new LifeError('INVALID_EVENT_TYPE', '事件类型格式不合法');
  }
  if (!/^[a-z][a-z0-9_-]{0,39}$/i.test(sourceApp)) {
    throw new LifeError('INVALID_SOURCE_APP', '来源应用格式不合法');
  }

  const now = nowTs(context.clock);
  let scheduledAt = null;
  if (input.scheduledAt != null && input.scheduledAt !== '') {
    scheduledAt = validTimestamp(input.scheduledAt, { allowFuture: true, now });
    const min = now - 366 * 86400_000;
    const max = now + 366 * 86400_000;
    if (scheduledAt < min || scheduledAt > max) {
      throw new LifeError('SCHEDULED_TIME_OUT_OF_RANGE', '日程时间超出可接受范围');
    }
  }

  // 未来日程在尚未发生时，时间线使用计划开始时间排序；这不是“已发生事件”。
  const hasExplicitOccurredAt = input.occurredAt != null && input.occurredAt !== '';
  const occurredAt = validTimestamp(
    hasExplicitOccurredAt ? input.occurredAt : (scheduledAt ?? now),
    { allowFuture: !!input.allowFutureOccurrence || (!hasExplicitOccurredAt && scheduledAt != null && scheduledAt > now), now }
  );

  const data = isPlainObject(input.data) ? cloneJson(input.data) : {};
  if (input.title != null && data.title == null) data.title = String(input.title).slice(0, 200);
  if (input.description != null && data.description == null) {
    data.description = String(input.description).slice(0, 4000);
  }
  if (input.amount != null && data.amount == null) data.amount = input.amount;

  if (data.amount != null && (!Number.isFinite(Number(data.amount)) || Math.abs(Number(data.amount)) > 1e12)) {
    throw new LifeError('INVALID_AMOUNT', '金额必须是有限数字且不能超过合理范围');
  }

  const relatedEventIds = Array.isArray(input.relatedEventIds)
    ? [...new Set(input.relatedEventIds.map(String).filter(Boolean))].slice(0, 100)
    : [];

  const event = {
    id: String(input.id || createId('evt', context.clock)).slice(0, 160),
    schema: LIFE_SCHEMA_VERSION,
    roleId,
    ownerAccountId: accountId,
    type,
    sourceApp,
    origin: LIFE_EVENT_ORIGINS.includes(input.origin) ? input.origin : 'role_action',
    occurredAt,
    recordedAt: now,
    scheduledAt,
    correlationId: input.correlationId ? String(input.correlationId).slice(0, 160) : null,
    sourceEventId: input.sourceEventId != null ? String(input.sourceEventId).slice(0, 200) : null,
    idempotencyKey: input.idempotencyKey != null ? String(input.idempotencyKey).slice(0, 240) : null,
    relatedEventIds,
    data
  };
  event.lifecycleStatus = input.lifecycleStatus || scheduleStatus(event, now);
  return event;
}

export function normalizeStatePatch(patch) {
  assertPlainObject(patch, 'INVALID_STATE_PATCH', '状态增量必须按领域对象提交');
  const result = {};
  for (const domain of LIFE_DOMAINS) {
    if (patch[domain] === undefined) continue;
    if (domain === 'identity') {
      // 身份只允许补充展示字段，不允许通过状态补丁替换 roleId/accountId。
      const identity = patch[domain];
      assertPlainObject(identity, 'INVALID_IDENTITY_PATCH', '身份信息必须是对象');
      const allowed = ['displayName', 'avatar', 'occupation', 'bio', 'timeZone'];
      result.identity = {};
      for (const key of allowed) {
        if (identity[key] !== undefined) result.identity[key] = cloneJson(identity[key]);
      }
      if (!Object.keys(result.identity).length) delete result.identity;
    } else {
      assertPlainObject(patch[domain], 'INVALID_DOMAIN_PATCH', `${domain} 状态必须是对象`);
      result[domain] = cloneJson(patch[domain]);
    }
  }
  if (!Object.keys(result).length) {
    throw new LifeError('EMPTY_STATE_PATCH', '状态补丁没有允许更新的领域');
  }
  return result;
}

function mergeDeep(target, patch) {
  if (!isPlainObject(target)) return cloneJson(patch);
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'roleId' || key === 'ownerAccountId' || key === 'schema' || key === 'revision') continue;
    if (isPlainObject(value) && isPlainObject(target[key])) {
      mergeDeep(target[key], value);
    } else {
      target[key] = cloneJson(value);
    }
  }
  return target;
}

export function applyStatePatch(state, patch) {
  const next = cloneJson(state);
  const normalized = normalizeStatePatch(patch);
  for (const [domain, domainPatch] of Object.entries(normalized)) {
    if (!isPlainObject(next[domain])) next[domain] = {};
    mergeDeep(next[domain], domainPatch);
  }
  return next;
}

export function createInitialState({ role, roleId, accountId, now = Date.now() }) {
  const id = assertRoleId(roleId || role?.id);
  const ts = nowTs(now);
  const name = String(role?.name || role?.displayName || '').trim();
  return {
    schema: LIFE_SCHEMA_VERSION,
    roleId: id,
    ownerAccountId: normalizeAccountId(accountId),
    revision: 0,
    createdAt: ts,
    updatedAt: ts,
    identity: {
      displayName: name,
      occupation: String(role?.occupation || role?.job || '').slice(0, 120),
      bio: String(role?.description || role?.persona || '').slice(0, 4000),
      avatar: role?.avatar || role?.avatarUrl || null,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local'
    },
    current: { status: '', mood: '', location: '', activity: '' },
    habits: { routine: [], preferences: {} },
    schedule: { timeZoneOffsetMinutes: -new Date(ts).getTimezoneOffset() },
    relationships: [],
    finance: { currency: 'CNY', summary: null },
    interests: [],
    social: { following: [], followers: [], unread: 0 },
    cursor: {
      lastAdvancedAt: null,
      lastGeneratedAt: null,
      lastGeneratedDay: null,
      lastGenerationKey: null
    }
  };
}

export function normalizeGeneratedPlan(raw, context = {}) {
  let value = raw;
  if (typeof value === 'string') {
    const text = value.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    try { value = JSON.parse(text); }
    catch { throw new LifeError('AI_JSON_INVALID', 'AI 返回内容不是合法 JSON'); }
  }
  assertPlainObject(value, 'AI_PLAN_INVALID', 'AI 生活方案必须是对象');

  const summary = String(value.summary || value.narrative || '').trim().slice(0, 600);
  const rawEvents = Array.isArray(value.events) ? value.events : [];
  if (!summary && rawEvents.length === 0) {
    throw new LifeError('AI_PLAN_EMPTY', 'AI 生活方案为空，已保留原数据');
  }
  if (rawEvents.length < 1) {
    throw new LifeError('AI_EVENTS_EMPTY', 'AI 未生成任何可保存的生活事件，已保留原数据');
  }
  if (rawEvents.length > 12) {
    throw new LifeError('AI_EVENTS_TOO_MANY', '单次生成事件数量超过 12 条');
  }

  const correlationKey = value.correlationKey ? String(value.correlationKey).slice(0, 120) : null;
  const events = rawEvents.map((item, index) => {
    assertPlainObject(item, 'AI_EVENT_INVALID', `第 ${index + 1} 条事件格式错误`);
    const data = isPlainObject(item.data) ? item.data : {};
    const title = String(item.title || data.title || item.summary || '').trim();
    const description = String(item.description || data.description || item.content || '').trim();
    if (!title && !description) {
      throw new LifeError('AI_EVENT_INCOMPLETE', `第 ${index + 1} 条事件缺少标题或描述`);
    }
    return normalizeEvent({
      type: item.type || 'life.event',
      sourceApp: item.sourceApp || item.app || 'life-generation',
      origin: 'ai_generated',
      occurredAt: item.occurredAt ?? item.time ?? context.now,
      scheduledAt: item.scheduledAt,
      correlationId: item.correlationId,
      sourceEventId: item.sourceEventId || `ai-plan-${index}`,
      idempotencyKey: item.idempotencyKey,
      relatedEventIds: item.relatedEventIds,
      lifecycleStatus: item.lifecycleStatus,
      title,
      description,
      data: {
        ...data,
        title,
        description,
        aiSummary: summary
      }
    }, context);
  });

  let statePatch;
  if (value.statePatch !== undefined && value.statePatch !== null) {
    statePatch = normalizeStatePatch(value.statePatch);
  }

  return { summary, correlationKey, events, statePatch };
}
