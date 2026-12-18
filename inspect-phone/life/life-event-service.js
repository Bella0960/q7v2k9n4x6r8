/**
 * 统一角色生活事件时间线服务。
 *
 * 日历、账本、订单、相册、Social 等应用产生的重要事实通过这里关联。
 * 各应用自己的业务表仍是事实明细；timeline 保存跨应用索引、关联 ID 和统一时间。
 */

import {
  LifeError,
  createId,
  normalizeEvent,
  normalizeStatePatch,
  nowTs
} from './life-contracts.js';

export class LifeEventService {
  constructor({ repository, stateService = null, clock = Date.now } = {}) {
    if (!repository) throw new LifeError('REPOSITORY_REQUIRED', 'LifeEventService 需要 LifeRepository');
    this.repository = repository;
    this.stateService = stateService;
    this.clock = clock;
  }

  async record(input = {}) {
    const result = await this.recordMany([input]);
    return result.events[0] || result.duplicates[0] || null;
  }

  /**
   * 原子记录一批事件。可同时提交同一业务动作产生的状态补丁，
   * 例如“购物订单 + 支出事件 + 当前消费状态”要么一起保存，要么都不保存。
   */
  async recordMany(inputs = [], options = {}) {
    if (!Array.isArray(inputs) || inputs.length === 0) {
      throw new LifeError('EVENTS_REQUIRED', '至少需要一条生活事件');
    }
    if (inputs.length > 100) {
      throw new LifeError('EVENTS_TOO_MANY', '单次最多写入 100 条事件');
    }

    const context = {
      roleId: this.repository.roleId,
      accountId: this.repository.accountId,
      clock: this.clock
    };
    const normalizedInputs = inputs.map(item => normalizeEvent(item, context));
    let statePatch = null;
    if (options.statePatch) statePatch = normalizeStatePatch(options.statePatch);

    return this.repository.mutate((root) => {
      const created = [];
      const duplicates = [];
      let correlationId = options.correlationId || null;
      const correlationKey = options.correlationKey || null;

      if (!correlationId && correlationKey) {
        correlationId = createId('cor', this.clock);
      }

      for (const event of normalizedInputs) {
        if (correlationId && !event.correlationId) event.correlationId = correlationId;

        const orderId = event.data?.orderId;
        const status = event.type.replace(/^(shopping|takeout)\.(order_)?/, '');
        if (typeof orderId === 'string' && orderId && ['shopping','takeout'].includes(event.sourceApp)
            && event.type.startsWith(event.sourceApp+'.')
            && ['paid','preparing','delivering','delivered','shipped','completed','refunded'].includes(status)) {
          const previous = root.events.find(item => item.sourceApp === event.sourceApp &&
            item.type === event.type && item.data?.orderId === orderId);
          if (previous) {
            duplicates.push(previous);
            continue;
          }
        }
        const existingById = root.events.find(item => item.id === event.id);
        if (existingById) {
          duplicates.push(existingById);
          continue;
        }

        if (event.idempotencyKey) {
          const byKey = root.events.find(item => item.idempotencyKey === event.idempotencyKey);
          if (byKey) {
            duplicates.push(byKey);
            continue;
          }
        }

        if (event.sourceEventId && event.sourceApp) {
          const sourceKey = `${event.sourceApp}:${event.sourceEventId}`;
          const bySource = root.events.find(item =>
            item.sourceApp === event.sourceApp &&
            item.sourceEventId === event.sourceEventId
          );
          if (bySource) {
            duplicates.push(bySource);
            continue;
          }
          event.data.sourceKey = sourceKey;
        }

        root.events.push(event);
        created.push(event);
      }

      root.events.sort((a, b) => {
        const diff = Number(a.occurredAt) - Number(b.occurredAt);
        if (diff !== 0) return diff;
        return String(a.id).localeCompare(String(b.id));
      });

      // Derive only from newly persisted transitions in the same repository mutation.
      for (const event of created) {
        const match = /^(shopping|takeout)\.(?:order_)?(paid|preparing|delivering|delivered|shipped|completed|refunded)$/.exec(event.type);
        if (!match || match[1] !== event.sourceApp || typeof event.data?.orderId !== 'string') continue;
        statePatch ||= {};
        statePatch.finance ||= {};
        statePatch.finance.lastOrderTransition = {
          orderId: event.data.orderId, sourceApp: event.sourceApp, status: match[2],
          occurredAt: event.occurredAt, eventId: event.id
        };
      }
      let stateRevision = null;
      if (statePatch && created.length) {
        const revision = (root.state.revision || 0) + 1;
        const ts = nowTs(this.clock);
        for (const [domain, patch] of Object.entries(statePatch)) {
          if (!root.state[domain] || typeof root.state[domain] !== 'object') {
            root.state[domain] = {};
          }
          // 与 LifeStateService 相同的领域边界；此处仅做浅合并+对象深合并。
          mergePlain(root.state[domain], patch);
        }
        root.state.revision = revision;
        root.state.updatedAt = ts;
        stateRevision = {
          revision,
          at: ts,
          reason: options.stateReason || 'life_events_recorded',
          sourceEventId: created[0]?.id || null,
          patch: JSON.parse(JSON.stringify(statePatch))
        };
        root.revisions.push(stateRevision);
      }

      const commitResult = {
        events: created,
        duplicates,
        correlationId,
        stateRevision
      };

      // 允许同一事务写入生成幂等键、生成游标等根级元数据。
      if (typeof options.beforeCommit === 'function') {
        options.beforeCommit(root, commitResult);
      }

      return commitResult;
    }).then(result => result.output);
  }

  list(options = {}) {
    const root = this.repository.read();
    if (!root) return [];
    let events = root.events;

    const {
      type,
      sourceApp,
      correlationId,
      from,
      to,
      limit,
      order = 'asc'
    } = options;

    if (type) events = events.filter(e => e.type === type || e.type.startsWith(String(type) + '.'));
    if (sourceApp) events = events.filter(e => e.sourceApp === sourceApp);
    if (correlationId) events = events.filter(e => e.correlationId === correlationId);
    if (Number.isFinite(Number(from))) events = events.filter(e => e.occurredAt >= Number(from));
    if (Number.isFinite(Number(to))) events = events.filter(e => e.occurredAt <= Number(to));

    events = [...events];
    events.sort((a, b) => order === 'desc'
      ? b.occurredAt - a.occurredAt
      : a.occurredAt - b.occurredAt);

    const max = Number(limit);
    if (Number.isFinite(max) && max > 0) return events.slice(0, Math.floor(max));
    return events;
  }

  timeline(options = {}) {
    return this.list(options);
  }

  correlation(correlationId) {
    if (!correlationId) return [];
    return this.list({ correlationId, order: 'asc' });
  }

  get(id) {
    const root = this.repository.read();
    return root?.events.find(event => event.id === id) || null;
  }
}

function mergePlain(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'roleId' || key === 'ownerAccountId' || key === 'schema' || key === 'revision') continue;
    if (value && typeof value === 'object' && !Array.isArray(value) &&
        target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
      mergePlain(target[key], value);
    } else {
      target[key] = JSON.parse(JSON.stringify(value));
    }
  }
  return target;
}
