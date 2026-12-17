/**
 * 生活应用服务公共行为：CRUD、查询、统一事件记录和事件重试箱。
 *
 * 子类负责字段校验和搜索规则；不能直接读写其他应用的 Repository。
 * 时间线暂时不可用时，业务数据仍可保存，并把待发事件放入本应用 outbox。
 */

import { LifeError, cloneJson, nowTs } from '../life-contracts.js';

export class LifeAppService {
  constructor(options = {}) {
    if (!options.repository) throw new LifeError('APP_REPOSITORY_REQUIRED', '应用服务需要独立 Repository');
    this.repository = options.repository;
    this.app = options.app || this.repository.app;
    this.events = options.events || null;
    this.clock = options.clock || this.repository.clock;
    this.eventTypes = options.eventTypes || {
      created: `${this.app}.created`,
      updated: `${this.app}.updated`,
      deleted: `${this.app}.deleted`
    };
  }

  now() {
    return nowTs(this.clock);
  }

  requireItem(input) {
    if (!input || typeof input !== 'object') {
      throw new LifeError('INVALID_ITEM', '提交内容必须是对象');
    }
    return input;
  }

  async create(input = {}, options = {}) {
    const data = this.validateCreate(input);
    const ts = this.now();
    const id = this.repository.newId(this.idPrefix || 'item');
    const item = {
      id,
      schema: 1,
      roleId: this.repository.roleId,
      ownerAccountId: this.repository.accountId,
      createdAt: ts,
      updatedAt: ts,
      ...data
    };

    await this.repository.mutate(root => {
      root.items.unshift(item);
    });

    return this.emitChange('created', item, options);
  }

  async update(id, patch = {}, options = {}) {
    if (!id) throw new LifeError('ITEM_ID_REQUIRED', '缺少记录 ID');
    const current = this.get(id);
    if (!current) throw new LifeError('ITEM_NOT_FOUND', '记录不存在');
    const nextData = this.validateUpdate(patch, current);
    let updated;

    await this.repository.mutate(root => {
      const index = root.items.findIndex(item => item.id === id);
      if (index < 0) throw new LifeError('ITEM_NOT_FOUND', '记录不存在');
      updated = {
        ...root.items[index],
        ...cloneJson(nextData),
        id,
        roleId: this.repository.roleId,
        ownerAccountId: this.repository.accountId,
        createdAt: root.items[index].createdAt,
        updatedAt: this.now()
      };
      root.items[index] = updated;
    });

    return this.emitChange('updated', updated, options);
  }

  async remove(id, options = {}) {
    if (!id) throw new LifeError('ITEM_ID_REQUIRED', '缺少记录 ID');
    const current = this.get(id);
    if (!current) throw new LifeError('ITEM_NOT_FOUND', '记录不存在');

    await this.repository.mutate(root => {
      root.items = root.items.filter(item => item.id !== id);
    });

    await this.safeRecord({
      type: this.eventTypes.deleted,
      sourceApp: this.app,
      sourceEventId: `${id}:deleted`,
      idempotencyKey: `${this.app}:deleted:${id}`,
      correlationId: options.correlationId || current.correlationId || null,
      relatedEventIds: options.relatedEventIds || current.relatedEventIds || [],
      title: current.title || current.name || '',
      data: { itemId: id, deleted: true, snapshot: this.eventSnapshot(current) }
    });
    return { ok: true, id };
  }

  get(id) {
    const root = this.repository.read();
    return root?.items.find(item => item.id === id) || null;
  }

  list(options = {}) {
    const root = this.repository.read();
    let items = root ? [...root.items] : [];
    items = this.filterItems(items, options);
    const sortKey = options.sortBy || 'updatedAt';
    items.sort((a, b) => {
      const av = Number(a[sortKey] ?? a.createdAt ?? 0);
      const bv = Number(b[sortKey] ?? b.createdAt ?? 0);
      return options.order === 'asc' ? av - bv : bv - av;
    });
    const limit = Number(options.limit);
    return Number.isFinite(limit) && limit > 0 ? items.slice(0, Math.floor(limit)) : items;
  }

  filterItems(items) {
    return items;
  }

  searchText(item) {
    return [item.title, item.content, item.description, item.location, item.category]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }

  matchesQuery(item, query) {
    if (!query) return true;
    return this.searchText(item).includes(String(query).trim().toLowerCase());
  }

  eventSnapshot(item) {
    return cloneJson(item);
  }

  eventInput(action, item, options = {}) {
    return {
      type: this.eventTypes[action],
      sourceApp: this.app,
      origin: options.origin || 'role_action',
      occurredAt: options.occurredAt || item.occurredAt || item.createdAt,
      scheduledAt: item.scheduledAt || item.startsAt || null,
      lifecycleStatus: item.status || item.lifecycleStatus,
      sourceEventId: action === 'updated'
        ? `${item.id}:updated:${item.updatedAt || this.now()}`
        : `${item.id}:${action}`,
      idempotencyKey: action === 'updated'
        ? `${this.app}:updated:${item.id}:${item.updatedAt || this.now()}`
        : `${this.app}:${action}:${item.id}`,
      correlationId: options.correlationId || item.correlationId || null,
      relatedEventIds: options.relatedEventIds || item.relatedEventIds || [],
      title: item.title || item.name || '',
      description: item.description || item.content || '',
      data: {
        itemId: item.id,
        action,
        ...this.eventSnapshot(item)
      }
    };
  }

  async emitChange(action, item, options = {}) {
    const event = await this.safeRecord(this.eventInput(action, item, options));
    if (event?.id && event.id !== item.lifeEventId) {
      item.lifeEventId = event.id;
      try {
        await this.repository.mutate(root => {
          const target = root.items.find(x => x.id === item.id);
          if (target) target.lifeEventId = event.id;
        });
      } catch {
        // 事件已包含 sourceEventId，可通过对账修复反向引用；不影响业务主记录。
      }
    }
    return { ...item, lifeEventId: event?.id || item.lifeEventId || null };
  }

  async safeRecord(input) {
    if (!this.events) return null;
    try {
      return await this.events.record(input);
    } catch (error) {
      try {
        await this.repository.mutate(root => {
          root.outbox.push({
            id: `out_${this.now()}_${Math.floor(Math.random() * 1e6).toString(36)}`,
            createdAt: this.now(),
            attempts: 1,
            lastError: error?.code || error?.message || String(error),
            event: cloneJson(input)
          });
          if (root.outbox.length > 200) root.outbox = root.outbox.slice(-200);
        });
      } catch {
        // 业务数据已保存；outbox 失败时不能伪造时间线成功，由调用方/日志感知。
      }
      return null;
    }
  }

  async flushOutbox() {
    if (!this.events) return { sent: 0, failed: 0 };
    const root = this.repository.read();
    const pending = root ? [...root.outbox] : [];
    let sent = 0;
    let failed = 0;
    const remaining = [];

    for (const entry of pending) {
      try {
        await this.events.record(entry.event);
        sent += 1;
      } catch (error) {
        failed += 1;
        remaining.push({
          ...entry,
          attempts: (entry.attempts || 0) + 1,
          lastError: error?.code || error?.message || String(error)
        });
      }
    }

    if (pending.length) {
      await this.repository.mutate(draft => {
        draft.outbox = remaining;
      });
    }
    return { sent, failed, remaining: remaining.length };
  }
}
