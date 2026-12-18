/**
 * 钱包页面到 Character Life Timeline 的浏览器组合层。
 *
 * 余额仍由 WalletAssetGateway + WalletLedger 负责；这里只让购物/外卖服务
 * 复用同一个角色 Life Root 中的事件服务，不把订单明细塞进钱包账本，
 * 也不建立第二套时间线。
 */

import { LifeRepository } from '../../inspect-phone/life/life-repository.js';
import { LifeStateService } from '../../inspect-phone/life/life-state-service.js';
import { LifeEventService } from '../../inspect-phone/life/life-event-service.js';

export function resolveWalletLifeAccountId(globalObject = globalThis) {
  const meta = globalObject.document?.querySelector?.('meta[name="mao-account-id"]');
  const metaAccountId = meta?.getAttribute?.('content')?.trim() || '';
  const scope = globalObject.__MAO_ACCOUNT_SCOPE__;

  if (/^MAO-[A-Z0-9]{12,24}$/.test(metaAccountId)) {
    if (scope?.ready === true && String(scope.accountId || '') === metaAccountId) {
      return metaAccountId;
    }
    const error = new Error('钱包页账号作用域未就绪，已停止生活事件写入');
    error.code = 'ACCOUNT_SCOPE_NOT_READY';
    throw error;
  }
  throw new Error('ACCOUNT_REQUIRED');
}

export function createWalletLifeTimeline(options = {}) {
  const roleId = String(options.roleId || '').trim();
  if (!roleId) throw new Error('缺少角色 ID，无法创建生活时间线');

  const storage = options.storage || globalThis.localStorage;
  const accountId = resolveWalletLifeAccountId(typeof window === 'undefined' ? options.globalObject || globalThis : window);
  if (options.accountId !== undefined && options.accountId !== accountId) throw new Error('ACCOUNT_SCOPE_MISMATCH');
  const clock = options.clock || Date.now;

  const repository = new LifeRepository({ roleId, accountId, storage, clock });
  repository.initialize();
  const state = new LifeStateService({ repository, clock });
  const events = new LifeEventService({ repository, stateService: state, clock });

  return { accountId, repository, state, events };
}
