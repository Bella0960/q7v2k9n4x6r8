/**
 * 购物 / 外卖领域服务调用的资产契约适配层。
 *
 * 页面仍然只有一个余额真相：WalletLedger + 当前角色作用域内的 workData。
 * ShoppingService / TakeoutService 不直接碰 workData，也不各自建余额；
 * 它们只依赖 payForOrder / refundOrder 这个明确接口。
 */

const LOCK_NAME = 'maomao-wallet-workData-v1';

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class WalletAssetGateway {
  constructor(options = {}) {
    this.storage = options.storage || window.localStorage;
    this.ledger = options.ledger || window.WalletLedger;
    this.lockName = options.lockName || LOCK_NAME;
    this.accountId = 'legacy-main';
    // 首次从购物/外卖进入角色钱包时，也落盘与钱包页一致的默认结构，
    // 避免“页面显示 1000、刷新后 key 尚不存在”的瞬时状态。
    if (this.ledger?.read && this.ledger?.save) {
      try {
        const wallet = this.ledger.read(this.storage);
        if (wallet) this.ledger.save(this.storage, wallet);
      } catch (_) {}
    }
  }

  withLock(worker) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
    if (!locks || typeof locks.request !== 'function') {
      return Promise.reject(Object.assign(new Error('当前浏览器无法安全锁定钱包'), {
        code: 'WALLET_LOCK_UNAVAILABLE'
      }));
    }
    return locks.request(this.lockName, { mode: 'exclusive' }, worker);
  }

  runLedger(input) {
    if (!this.ledger || typeof this.ledger.transactUnderLock !== 'function') {
      const error = new Error('钱包账本不可用');
      error.code = 'WALLET_LEDGER_UNAVAILABLE';
      throw error;
    }
    const result = this.ledger.transactUnderLock(this.storage, {
      now: Date.now(),
      projectFinance: true,
      ...input
    });
    if (!result || result.ok !== true) {
      const error = new Error(this.messageFor(result?.code, input.kind));
      error.code = result?.code || 'WALLET_TX_FAILED';
      error.ledgerResult = result || null;
      throw error;
    }
    return result;
  }

  messageFor(code, kind) {
    if (code === 'insufficient-balance') return '钱包余额不足，支付未完成';
    if (code === 'transaction-conflict') return '同一笔订单的账本信息不一致，已停止写入';
    if (code === 'finance-pending' || code === 'finance-uncertain') return '账本正在确认，请使用原订单重试';
    if (code === 'wallet-unreadable' || code === 'finance-unreadable') return '钱包数据读取失败，为保护账目已停止支付';
    if (kind === 'refund') return '退款入账失败，请稍后重试';
    return '支付未完成，请检查余额后重试';
  }

  async payForOrder(input = {}) {
    if (!input.orderId) throw new Error('缺少订单号');
    const externalKey = input.externalKey || `order-payment:${input.orderId}`;
    return this.withLock(() => {
      const result = this.runLedger({
        id: externalKey,
        kind: 'spend',
        amount: Number(input.amount),
        category: input.category === 'takeout' ? 'takeout' : 'shopping',
        title: input.description || `订单支付 ${input.orderId}`,
        note: input.description || `订单支付 ${input.orderId}`,
        financeCategory: input.category === 'takeout' ? '外卖' : '购物',
        financeNote: input.description || `订单支付 ${input.orderId}`,
        orderId: input.orderId,
        correlationId: input.correlationId || null
      });
      return {
        duplicate: Boolean(result.duplicate),
        transaction: {
          id: externalKey,
          accountId: this.accountId,
          orderId: input.orderId,
          type: 'expense',
          amount: Number(input.amount),
          occurredAt: Date.now()
        }
      };
    });
  }

  async refundOrder(input = {}) {
    if (!input.orderId) throw new Error('缺少订单号');
    const externalKey = input.externalKey || `order-refund:${input.orderId}`;
    return this.withLock(() => {
      const result = this.runLedger({
        id: externalKey,
        kind: 'refund',
        amount: Number(input.amount),
        category: input.category === 'takeout-refund' ? 'takeout_refund' : 'shopping_refund',
        title: input.description || `订单退款 ${input.orderId}`,
        note: input.description || `订单退款 ${input.orderId}`,
        financeCategory: '退款',
        financeNote: input.description || `订单退款 ${input.orderId}`,
        orderId: input.orderId,
        correlationId: input.correlationId || null
      });
      return {
        duplicate: Boolean(result.duplicate),
        transaction: {
          id: externalKey,
          accountId: this.accountId,
          orderId: input.orderId,
          type: 'income',
          amount: Number(input.amount),
          occurredAt: Date.now()
        }
      };
    });
  }

  listTransactions() {
    try {
      const raw = this.storage.getItem('workData');
      const wallet = raw ? JSON.parse(raw) : null;
      return Array.isArray(wallet?.history) ? wallet.history : [];
    } catch {
      return [];
    }
  }

  async waitForBalance(expected, timeoutMs = 1200) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const raw = this.storage.getItem('workData');
      const wallet = raw ? JSON.parse(raw) : null;
      if (Number(wallet?.balance) === Number(expected)) return wallet.balance;
      await delay(50);
    }
    const error = new Error('余额写入后回读不一致');
    error.code = 'BALANCE_READBACK_MISMATCH';
    throw error;
  }
}
