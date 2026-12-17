/**
 * Character Life State 服务。
 *
 * 各应用只能提交明确领域的增量补丁，不能拿到整个 state 后随意覆盖。
 * 每次修订保存补丁记录，便于追踪“角色为什么从 A 状态变成 B 状态”。
 */

import {
  LifeError,
  applyStatePatch,
  normalizeStatePatch,
  nowTs
} from './life-contracts.js';

export class LifeStateService {
  constructor({ repository, clock = Date.now } = {}) {
    if (!repository) throw new LifeError('REPOSITORY_REQUIRED', 'LifeStateService 需要 LifeRepository');
    this.repository = repository;
    this.clock = clock;
  }

  get() {
    const root = this.repository.read();
    return root ? root.state : null;
  }

  getOrInit(role) {
    return this.repository.initialize({ role }).state;
  }

  /**
   * @param {Object} input
   * @param {string} input.domain 单一领域名；也可传 patch 一次提交多个已授权领域。
   * @param {Object} [input.changes] 该领域的增量对象。
   * @param {Object} [input.patch] 多领域补丁。
   * @param {string} input.reason 变更原因，例如 calendar.event_completed。
   * @param {string} [input.sourceEventId] 关联统一事件 ID。
   * @param {number} [input.expectedRevision] 乐观锁版本。
   */
  async patch(input = {}) {
    const reason = String(input.reason || 'unspecified').slice(0, 160);
    const patch = input.patch || (input.domain ? { [input.domain]: input.changes } : null);
    normalizeStatePatch(patch); // 提前校验，避免进入事务后才失败。

    const result = await this.repository.mutate((root) => {
      const currentRevision = root.state.revision || 0;
      if (input.expectedRevision != null &&
          Number(input.expectedRevision) !== currentRevision) {
        throw new LifeError('STATE_REVISION_CONFLICT', '角色状态已被其他操作更新，请重新读取后再提交');
      }

      const before = root.state;
      const nextState = applyStatePatch(before, patch);
      const ts = nowTs(this.clock);
      nextState.revision = currentRevision + 1;
      nextState.updatedAt = ts;

      const revisionRecord = {
        revision: nextState.revision,
        at: ts,
        reason,
        sourceEventId: input.sourceEventId || null,
        patch: JSON.parse(JSON.stringify(patch))
      };

      root.state = nextState;
      root.revisions.push(revisionRecord);
      return { state: nextState, revision: revisionRecord };
    });

    return result.output;
  }

  async touchCursor(changes = {}, { reason = 'cursor.update', sourceEventId = null } = {}) {
    return this.patch({
      domain: 'cursor',
      changes,
      reason,
      sourceEventId
    });
  }

  listRevisions({ limit = 100, domain } = {}) {
    const root = this.repository.read();
    if (!root) return [];
    let revisions = root.revisions;
    if (domain) {
      revisions = revisions.filter(item => item.patch && item.patch[domain] !== undefined);
    }
    const max = Math.max(1, Math.min(Number(limit) || 100, 1000));
    return revisions.slice(-max);
  }
}
