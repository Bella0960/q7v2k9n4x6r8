import { LifeError, cloneJson } from '../life-contracts.js';
import { LifeAppService } from './life-app-service.js';

export const ACCOUNT_TYPES = Object.freeze(['cash', 'bank', 'credit', 'savings', 'other']);
export const TRANSACTION_TYPES = Object.freeze(['income', 'expense', 'transfer_in', 'transfer_out', 'opening']);

function money(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) {
    throw new LifeError('INVALID_AMOUNT', '金额必须是大于 0 的有限数字');
  }
  return Math.round(amount * 100) / 100;
}

export class FinanceService extends LifeAppService {
  constructor(options = {}) {
    super({
      app: 'finance',
      ...options,
      eventTypes: { created: 'finance.transaction_created', updated: 'finance.account_updated', deleted: 'finance.transaction_deleted' }
    });
    this.idPrefix = 'txn';
  }

  ensure(root) {
    if (!Array.isArray(root.accounts)) root.accounts = [];
    if (!Array.isArray(root.items)) root.items = [];
  }

  async openAccount(input = {}) {
    const name = String(input.name || '').trim().slice(0, 80);
    if (!name) throw new LifeError('ACCOUNT_NAME_REQUIRED', '账户名称不能为空');
    const type = ACCOUNT_TYPES.includes(input.type) ? input.type : 'cash';
    const initialBalance = input.initialBalance == null || input.initialBalance === ''
      ? 0
      : (Number(input.initialBalance) === 0 ? 0 : money(input.initialBalance));
    const now = this.now();
    const accountId = this.repository.newId('acct');
    const openingId = initialBalance > 0 ? this.repository.newId('txn') : null;

    await this.repository.mutate(root => {
      this.ensure(root);
      if (root.accounts.some(account => account.name === name)) {
        throw new LifeError('ACCOUNT_NAME_DUPLICATED', '已存在同名账户');
      }
      root.accounts.push({
        id: accountId,
        name,
        type,
        currency: String(input.currency || 'CNY').slice(0, 8),
        balance: initialBalance,
        createdAt: now,
        updatedAt: now
      });
      if (openingId) {
        root.items.push({
          id: openingId,
          schema: 1,
          roleId: this.repository.roleId,
          ownerAccountId: this.repository.accountId,
          accountId,
          type: 'opening',
          amount: initialBalance,
          category: 'initial',
          description: '初始余额',
          occurredAt: now,
          createdAt: now,
          externalKey: `opening:${accountId}`,
          correlationId: input.correlationId || null,
          relatedEventIds: []
        });
      }
    });

    const account = this.getAccount(accountId);
    if (openingId) {
      const tx = this.getTransaction(openingId);
      await this.emitChange('created', tx, { correlationId: input.correlationId });
    }
    return account;
  }

  getAccount(id) {
    const root = this.repository.read();
    return root?.accounts.find(account => account.id === id) || null;
  }

  listAccounts() {
    const root = this.repository.read();
    return root ? cloneJson(root.accounts) : [];
  }

  getTransaction(id) {
    return this.get(id);
  }

  listTransactions(options = {}) {
    let items = this.list({ sortBy: 'occurredAt', order: 'desc' });
    if (options.accountId) items = items.filter(tx => tx.accountId === options.accountId);
    if (options.type) items = items.filter(tx => tx.type === options.type);
    if (options.category) items = items.filter(tx => tx.category === options.category);
    if (options.from != null) items = items.filter(tx => tx.occurredAt >= Number(options.from));
    if (options.to != null) items = items.filter(tx => tx.occurredAt <= Number(options.to));
    return items;
  }

  async transact(input = {}) {
    const type = input.type;
    if (!['income', 'expense'].includes(type)) {
      throw new LifeError('INVALID_TRANSACTION_TYPE', '普通记账只支持 income 或 expense；转账请使用 transfer');
    }
    const amount = money(input.amount);
    const accountId = String(input.accountId || '');
    const occurredAt = Number(input.occurredAt) || this.now();
    const externalKey = input.externalKey ? String(input.externalKey).slice(0, 240) : null;

    const existing = externalKey ? this.findByExternalKey(externalKey) : null;
    if (existing) return { transaction: existing, duplicate: true };

    let transaction;
    await this.repository.mutate(root => {
      this.ensure(root);
      const account = root.accounts.find(item => item.id === accountId);
      if (!account) throw new LifeError('ACCOUNT_NOT_FOUND', '付款账户不存在');
      if (type === 'expense' && account.balance < amount) {
        throw new LifeError('INSUFFICIENT_BALANCE', '账户余额不足', {
          balance: account.balance,
          amount
        });
      }

      account.balance = Math.round((account.balance + (type === 'income' ? amount : -amount)) * 100) / 100;
      account.updatedAt = occurredAt;
      transaction = {
        id: this.repository.newId('txn'),
        schema: 1,
        roleId: this.repository.roleId,
        ownerAccountId: this.repository.accountId,
        accountId,
        type,
        amount,
        category: String(input.category || (type === 'income' ? 'other-income' : 'other-expense')).slice(0, 60),
        description: String(input.description || '').slice(0, 500),
        occurredAt,
        createdAt: this.now(),
        externalKey,
        orderId: input.orderId || null,
        correlationId: input.correlationId || null,
        relatedEventIds: Array.isArray(input.relatedEventIds) ? input.relatedEventIds : []
      };
      root.items.push(transaction);
    });

    const saved = this.getTransaction(transaction.id);
    const event = await this.emitChange('created', saved, {
      correlationId: input.correlationId,
      relatedEventIds: input.relatedEventIds,
      occurredAt
    });
    return { transaction: { ...saved, lifeEventId: event?.lifeEventId || null }, duplicate: false };
  }

  async transfer(input = {}) {
    const amount = money(input.amount);
    const fromAccountId = String(input.fromAccountId || '');
    const toAccountId = String(input.toAccountId || '');
    if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) {
      throw new LifeError('INVALID_TRANSFER_ACCOUNT', '转账账户不合法');
    }
    const externalKey = input.externalKey ? String(input.externalKey).slice(0, 240) : null;
    if (externalKey) {
      const existing = this.findByExternalKey(`transfer:${externalKey}`);
      if (existing) return { transferGroupId: existing.transferGroupId, duplicate: true };
    }

    const occurredAt = Number(input.occurredAt) || this.now();
    const groupId = this.repository.newId('trf');
    const outId = this.repository.newId('txn');
    const inId = this.repository.newId('txn');

    await this.repository.mutate(root => {
      this.ensure(root);
      const from = root.accounts.find(a => a.id === fromAccountId);
      const to = root.accounts.find(a => a.id === toAccountId);
      if (!from || !to) throw new LifeError('ACCOUNT_NOT_FOUND', '转账账户不存在');
      if (from.balance < amount) throw new LifeError('INSUFFICIENT_BALANCE', '转出账户余额不足');

      from.balance = Math.round((from.balance - amount) * 100) / 100;
      to.balance = Math.round((to.balance + amount) * 100) / 100;
      from.updatedAt = occurredAt;
      to.updatedAt = occurredAt;

      const base = {
        schema: 1,
        roleId: this.repository.roleId,
        ownerAccountId: this.repository.accountId,
        amount,
        category: 'transfer',
        description: String(input.description || '账户转账').slice(0, 500),
        occurredAt,
        createdAt: this.now(),
        transferGroupId: groupId,
        correlationId: input.correlationId || null,
        relatedEventIds: []
      };
      root.items.push(
        { ...base, id: outId, accountId: fromAccountId, type: 'transfer_out', externalKey: externalKey ? `transfer-out:${externalKey}` : null },
        { ...base, id: inId, accountId: toAccountId, type: 'transfer_in', externalKey: externalKey ? `transfer-in:${externalKey}` : null }
      );
    });

    const out = this.getTransaction(outId);
    const incoming = this.getTransaction(inId);
    await this.emitChange('created', out, { correlationId: input.correlationId, occurredAt });
    await this.emitChange('created', incoming, { correlationId: input.correlationId, occurredAt });
    return { transferGroupId: groupId, out, in: incoming, duplicate: false };
  }

  findByExternalKey(externalKey) {
    const root = this.repository.read();
    return root?.items.find(tx => tx.externalKey === externalKey) || null;
  }

  async payForOrder(input = {}) {
    if (!input.orderId) throw new LifeError('ORDER_ID_REQUIRED', '支付需要订单 ID');
    return this.transact({
      accountId: input.accountId,
      type: 'expense',
      amount: input.amount,
      category: input.category || 'shopping',
      description: input.description || `订单 ${input.orderId}`,
      orderId: input.orderId,
      externalKey: input.externalKey || `order-payment:${input.orderId}`,
      correlationId: input.correlationId,
      relatedEventIds: input.relatedEventIds,
      occurredAt: input.occurredAt
    });
  }

  async refundOrder(input = {}) {
    if (!input.orderId) throw new LifeError('ORDER_ID_REQUIRED', '退款需要订单 ID');
    return this.transact({
      accountId: input.accountId,
      type: 'income',
      amount: input.amount,
      category: input.category || 'refund',
      description: input.description || `订单退款 ${input.orderId}`,
      orderId: input.orderId,
      externalKey: input.externalKey || `order-refund:${input.orderId}`,
      correlationId: input.correlationId,
      relatedEventIds: input.relatedEventIds,
      occurredAt: input.occurredAt
    });
  }

  summary(options = {}) {
    const txs = this.listTransactions(options);
    return txs.reduce((result, tx) => {
      if (tx.type === 'income' || tx.type === 'transfer_in' || tx.type === 'opening') result.income += tx.amount;
      if (tx.type === 'expense' || tx.type === 'transfer_out') result.expense += tx.amount;
      result.net = Math.round((result.income - result.expense) * 100) / 100;
      return result;
    }, { income: 0, expense: 0, net: 0, count: txs.length });
  }

  /** 以流水重算余额，用于发现账户余额字段漂移；不自动改写历史。 */
  recomputeBalance(accountId) {
    const account = this.getAccount(accountId);
    if (!account) throw new LifeError('ACCOUNT_NOT_FOUND', '账户不存在');
    const balance = this.listTransactions({ accountId }).reduce((sum, tx) => {
      if (['income', 'transfer_in', 'opening'].includes(tx.type)) return sum + tx.amount;
      if (['expense', 'transfer_out'].includes(tx.type)) return sum - tx.amount;
      return sum;
    }, 0);
    return Math.round(balance * 100) / 100;
  }
}
