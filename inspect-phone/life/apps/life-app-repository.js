/**
 * 查手机生活应用独立存储基类。
 *
 * 每个应用拥有自己的 localStorage Root 和 key；这里只提供账号/角色校验、
 * 写入回读和事务模板，不把备忘录、日历、相册合并成一张业务表。
 */

import {
  LifeError,
  assertRoleId,
  cleanIdPart,
  cloneJson,
  createId,
  normalizeAccountId,
  nowTs
} from '../life-contracts.js';

export const LIFE_APP_SCHEMA = 1;
export const LIFE_APP_PREFIX = 'inspect_life_app_v1';

export function lifeAppStorageKey(app, { accountId, roleId }) {
  const appId = cleanIdPart(app, 'app');
  const rid = assertRoleId(roleId);
  const aid = normalizeAccountId(accountId);
  if (!aid || aid === 'local-demo') throw new LifeError('ACCOUNT_REQUIRED', 'Missing account');
  const scope = 'ma.' + encodeURIComponent(aid);
  return `${LIFE_APP_PREFIX}:${appId}:${scope}:role.${encodeURIComponent(rid)}`;
}

export class LifeAppRepository {
  constructor(options = {}) {
    this.app = cleanIdPart(options.app, 'app');
    this.roleId = assertRoleId(options.roleId);
    this.accountId = normalizeAccountId(options.accountId);
    this.clock = typeof options.clock === 'function' ? options.clock : Date.now;
    this.storage = options.storage || globalThis.localStorage;
    this.key = options.key || lifeAppStorageKey(this.app, {
      accountId: this.accountId,
      roleId: this.roleId
    });
  }

  newId(prefix) {
    return createId(`${this.app}_${prefix || 'item'}`, this.clock);
  }

  rawRead() {
    try {
      return this.storage.getItem(this.key);
    } catch (error) {
      throw new LifeError('APP_STORAGE_READ_FAILED', `${this.app} 数据读取失败`, {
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
      throw new LifeError('APP_ROOT_CORRUPT', `${this.app} 数据已损坏，为避免覆盖已停止写入`, {
        key: this.key,
        reason: error?.message
      });
    }

    if (root?.kind !== 'mao.inspect.lifeAppRoot' || root.schema !== LIFE_APP_SCHEMA) {
      throw new LifeError('APP_ROOT_VERSION_UNSUPPORTED', `${this.app} 数据版本不受支持`);
    }
    if (root.app !== this.app) {
      throw new LifeError('APP_SCOPE_MISMATCH', `${this.app} 存储标识不匹配`);
    }
    if (String(root.roleId) !== this.roleId) {
      throw new LifeError('ROLE_SCOPE_MISMATCH', `${this.app} 数据角色不匹配`);
    }
    if (normalizeAccountId(root.ownerAccountId) !== this.accountId) {
      throw new LifeError('ACCOUNT_SCOPE_MISMATCH', `${this.app} 数据账号不匹配`);
    }
    if (!Array.isArray(root.items) || !Array.isArray(root.outbox)) {
      throw new LifeError('APP_ROOT_INVALID', `${this.app} 数据结构不完整`);
    }
    return root;
  }

  initialize() {
    const existing = this.read();
    if (existing) return existing;
    const ts = nowTs(this.clock);
    const root = {
      kind: 'mao.inspect.lifeAppRoot',
      schema: LIFE_APP_SCHEMA,
      app: this.app,
      ownerAccountId: this.accountId,
      roleId: this.roleId,
      createdAt: ts,
      updatedAt: ts,
      items: [],
      outbox: []
    };
    this.write(root);
    return root;
  }

  write(root) {
    const next = cloneJson(root);
    next.updatedAt = nowTs(this.clock);
    const serialized = JSON.stringify(next);
    let previousRaw = null;
    try {
      previousRaw = this.storage.getItem(this.key);
      this.storage.setItem(this.key, serialized);
      const verified = this.storage.getItem(this.key);
      if (verified !== serialized) {
        if (previousRaw != null) this.storage.setItem(this.key, previousRaw);
        throw new LifeError('APP_WRITE_NOT_PERSISTED', `${this.app} 写入回读不一致，已尝试恢复旧值`);
      }
    } catch (error) {
      if (error instanceof LifeError) throw error;
      throw new LifeError('APP_STORAGE_WRITE_FAILED', `${this.app} 保存失败`, {
        reason: error?.message,
        quota: error?.name === 'QuotaExceededError'
      });
    }
    return next;
  }

  async mutate(worker) {
    const root = this.initialize();
    const draft = cloneJson(root);
    const output = await worker(draft);
    if (String(draft.roleId) !== this.roleId ||
        normalizeAccountId(draft.ownerAccountId) !== this.accountId ||
        draft.app !== this.app) {
      throw new LifeError('APP_SCOPE_MUTATION_FORBIDDEN', '禁止修改应用数据归属');
    }
    const saved = this.write(draft);
    return { root: saved, output };
  }
}
