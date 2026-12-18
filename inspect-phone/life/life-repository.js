/**
 * Character Life Core 单一角色根存储。
 *
 * 注意：这不是各生活应用的业务表。相册、账本、订单等后续仍由各自 Repository
 * 保存；本根只保存 LifeState、统一事件索引和状态修订记录，用于跨应用关联。
 *
 * 浏览器默认使用 localStorage；测试可注入 Map 风格 storage。
 * 已存在但损坏的数据必须显式报错，不能静默重置，避免覆盖用户历史。
 */

import {
  LIFE_ROOT_KIND,
  LIFE_SCHEMA_VERSION,
  LifeError,
  assertRoleId,
  cloneJson,
  createInitialState,
  lifeStorageKey,
  normalizeAccountId,
  nowTs
} from './life-contracts.js';

export class LifeRepository {
  constructor(options = {}) {
    this.roleId = assertRoleId(options.roleId);
    this.accountId = normalizeAccountId(options.accountId);
    this.clock = typeof options.clock === 'function' ? options.clock : Date.now;
    this.storage = options.storage || this.getDefaultStorage();
    this.key = options.key || lifeStorageKey({
      accountId: this.accountId,
      roleId: this.roleId
    });
  }

  getDefaultStorage() {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
    throw new LifeError('STORAGE_UNAVAILABLE', '未提供可用的本地存储');
  }

  assertSession() {
    if (typeof window === 'undefined') return;
    const session = window.InspectPhoneAccountGuard?.state();
    if (session?.mode !== 'authenticated' || session.accountId !== this.accountId)
      throw new LifeError('ACCOUNT_SCOPE_MISMATCH','账号已切换或会话不可用');
  }

  rawRead() {
    this.assertSession();
    try {
      return this.storage.getItem(this.key);
    } catch (error) {
      throw new LifeError('STORAGE_READ_FAILED', '生活核心数据读取失败', {
        reason: error?.message
      });
    }
  }

  read() {
    const raw = this.rawRead();
    if (raw == null || raw === '') return null;

    let root;
    try {
      root = JSON.parse(raw);
    } catch (error) {
      throw new LifeError('LIFE_ROOT_CORRUPT', '生活核心数据已损坏，为避免覆盖已停止写入', {
        key: this.key,
        reason: error?.message
      });
    }

    if (!root || root.kind !== LIFE_ROOT_KIND || root.schema !== LIFE_SCHEMA_VERSION) {
      throw new LifeError('LIFE_ROOT_VERSION_UNSUPPORTED', '生活核心数据版本不受支持', {
        key: this.key,
        kind: root?.kind,
        schema: root?.schema
      });
    }
    if (String(root.roleId) !== this.roleId) {
      throw new LifeError('ROLE_SCOPE_MISMATCH', '生活核心数据角色不匹配');
    }
    if (normalizeAccountId(root.ownerAccountId) !== this.accountId) {
      throw new LifeError('ACCOUNT_SCOPE_MISMATCH', '生活核心数据账号不匹配');
    }
    if (!root.state || !Array.isArray(root.events) || !Array.isArray(root.revisions)) {
      throw new LifeError('LIFE_ROOT_INVALID', '生活核心数据结构不完整');
    }
    if (root.events.some(event=>!event || event.roleId !== this.roleId || event.ownerAccountId !== this.accountId))
      throw new LifeError('EVENT_SCOPE_MISMATCH','生活记录归属异常，已停止读写');
    return root;
  }

  exists() {
    return this.read() !== null;
  }

  initialize(options = {}) {
    const existing = this.read();
    if (existing) return existing;

    const ts = nowTs(this.clock);
    const root = {
      kind: LIFE_ROOT_KIND,
      schema: LIFE_SCHEMA_VERSION,
      ownerAccountId: this.accountId,
      roleId: this.roleId,
      createdAt: ts,
      updatedAt: ts,
      state: createInitialState({
        role: options.role,
        roleId: this.roleId,
        accountId: this.accountId,
        now: ts
      }),
      events: [],
      revisions: [],
      generationKeys: {}
    };
    this.write(root, null);
    return root;
  }

  write(root, expected) {
    this.assertSession();
    this.assertIdentity(root);
    const next = cloneJson(root);
    next.updatedAt = nowTs(this.clock);
    const serialized = JSON.stringify(next);

    if (expected !== undefined && JSON.stringify(this.read()) !== JSON.stringify(expected))
      throw new LifeError('LIFE_WRITE_CONFLICT','生活记录已更新，请重试');
    try {
      this.storage.setItem(this.key, serialized);
    } catch (error) {
      throw new LifeError('STORAGE_WRITE_FAILED', '生活核心数据保存失败，原数据未被确认覆盖', {
        reason: error?.message,
        quota: error?.name === 'QuotaExceededError'
      });
    }

    let verified = null;
    try {
      verified = this.storage.getItem(this.key);
    } catch (error) {
      throw new LifeError('STORAGE_VERIFY_FAILED', '保存后无法回读校验', {
        reason: error?.message
      });
    }

    if (verified !== serialized) {
      // The observed value may belong to another writer. Never overwrite it with a stale snapshot.
      throw new LifeError('STORAGE_WRITE_NOT_PERSISTED', '生活核心写入校验失败，请重新读取');
    }
    return next;
  }

  /**
   * 单根事务：事件、状态补丁、生成幂等键在同一次 read-modify-write 中提交。
   * worker 可以是同步函数；返回值会透传给调用服务。
   */
  async mutate(worker) {
    const run = async () => {
      const root = this.read();
      if (!root) throw new LifeError('LIFE_ROOT_NOT_INITIALIZED', '生活核心尚未初始化');
      const draft = cloneJson(root);
      const output = await worker(draft);
      return { root: this.write(draft, root), output };
    };
    const locks = globalThis.navigator?.locks;
    if (locks?.request) return locks.request('mao-life-write:'+this.key, run);
    const pending = (this.pendingWrite || Promise.resolve()).then(run, run);
    this.pendingWrite = pending.catch(()=>{});
    return pending;
  }


  assertIdentity(root) {
    if (String(root.roleId) !== this.roleId ||
        normalizeAccountId(root.ownerAccountId) !== this.accountId) {
      throw new LifeError('SCOPE_MUTATION_FORBIDDEN', '禁止修改生活核心的角色或账号归属');
    }
    if (root.kind !== LIFE_ROOT_KIND || root.schema !== LIFE_SCHEMA_VERSION) {
      throw new LifeError('LIFE_ROOT_INVALID', '事务后生活核心结构标识异常');
    }
  }

  exportRaw() {
    return this.rawRead();
  }
}
