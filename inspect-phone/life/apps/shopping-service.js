import { LifeError, cloneJson } from '../life-contracts.js';
import { LifeAppService } from './life-app-service.js';

const ORDER_STATUSES = ['payment_pending', 'paid', 'shipped', 'completed', 'cancelled', 'payment_failed', 'refunded'];

function amount(value, field = '金额') {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1e9) throw new LifeError('INVALID_AMOUNT', `${field}不合法`);
  return Math.round(n * 100) / 100;
}

export class ShoppingService extends LifeAppService {
  constructor(options = {}) {
    super({ app: 'shopping', ...options });
    this.idPrefix = 'order';
    this.finance = options.finance || null;
  }

  ensure(root) {
    if (!Array.isArray(root.items)) root.items = [];
    if (!Array.isArray(root.products)) root.products = [];
    if (!Array.isArray(root.cart)) root.cart = [];
    if (!Array.isArray(root.favorites)) root.favorites = [];
  }

  async upsertProducts(products = []) {
    if (!Array.isArray(products)) throw new LifeError('INVALID_PRODUCTS', '商品列表必须是数组');
    await this.repository.mutate(root => {
      this.ensure(root);
      for (const input of products) {
        const product = {
          id: String(input.id || this.repository.newId('prod')),
          name: String(input.name || '').slice(0, 160),
          price: amount(input.price, '商品价格'),
          category: String(input.category || 'other').slice(0, 60),
          imageRef: input.imageRef || null,
          stock: Number.isFinite(Number(input.stock)) ? Math.max(0, Math.floor(input.stock)) : null,
          description: String(input.description || '').slice(0, 2000),
          updatedAt: this.now()
        };
        const index = root.products.findIndex(item => item.id === product.id);
        if (index >= 0) root.products[index] = { ...root.products[index], ...product };
        else root.products.push({ createdAt: this.now(), ...product });
      }
    });
    return this.listProducts();
  }

  listProducts(query = '') {
    const root = this.repository.read();
    const products = root ? cloneJson(root.products) : [];
    const q = String(query).trim().toLowerCase();
    return q ? products.filter(p => `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q)) : products;
  }

  getProduct(id) {
    return this.listProducts().find(product => product.id === id) || null;
  }

  async toggleFavorite(productId) {
    if (!this.getProduct(productId)) throw new LifeError('PRODUCT_NOT_FOUND', '商品不存在');
    let favored;
    await this.repository.mutate(root => {
      this.ensure(root);
      if (root.favorites.includes(productId)) {
        root.favorites = root.favorites.filter(id => id !== productId);
        favored = false;
      } else {
        root.favorites.push(productId);
        favored = true;
      }
    });
    await this.safeRecord({
      type: favored ? 'shopping.favorite_added' : 'shopping.favorite_removed',
      sourceApp: 'shopping',
      sourceEventId: `favorite:${productId}:${favored ? 'add' : 'remove'}:${this.now()}`,
      title: favored ? '收藏商品' : '取消收藏',
      data: { productId, favored }
    });
    return { productId, favored, favorites: this.listFavorites() };
  }

  listFavorites() {
    const root = this.repository.read();
    const ids = root?.favorites || [];
    return ids.map(id => this.getProduct(id)).filter(Boolean);
  }

  async addToCart(productId, quantity = 1) {
    const product = this.getProduct(productId);
    if (!product) throw new LifeError('PRODUCT_NOT_FOUND', '商品不存在');
    const qty = Math.max(1, Math.floor(Number(quantity) || 1));
    if (product.stock != null && qty > product.stock) throw new LifeError('OUT_OF_STOCK', '库存不足');

    await this.repository.mutate(root => {
      this.ensure(root);
      const existing = root.cart.find(item => item.productId === productId);
      if (existing) existing.quantity += qty;
      else root.cart.push({ productId, name: product.name, price: product.price, quantity: qty, imageRef: product.imageRef || null });
    });
    return this.getCart();
  }

  async updateCartQuantity(productId, quantity) {
    const qty = Math.floor(Number(quantity));
    await this.repository.mutate(root => {
      this.ensure(root);
      if (qty <= 0) {
        root.cart = root.cart.filter(item => item.productId !== productId);
      } else {
        const item = root.cart.find(entry => entry.productId === productId);
        if (!item) throw new LifeError('CART_ITEM_NOT_FOUND', '购物车中没有该商品');
        item.quantity = qty;
      }
    });
    return this.getCart();
  }

  getCart() {
    const root = this.repository.read();
    const items = root ? cloneJson(root.cart) : [];
    const total = Math.round(items.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
    return { items, total, count: items.reduce((sum, item) => sum + item.quantity, 0) };
  }

  listOrders(options = {}) {
    return this.list({ sortBy: 'createdAt', order: 'desc' })
      .filter(order => !options.status || order.status === options.status);
  }

  getOrder(id) {
    return this.get(id);
  }

  async checkout(input = {}) {
    const cart = this.getCart();
    if (!cart.items.length) throw new LifeError('CART_EMPTY', '购物车为空');
    const idempotencyKey = input.idempotencyKey || null;
    if (idempotencyKey) {
      const duplicate = this.listOrders().find(order => order.idempotencyKey === idempotencyKey);
      if (duplicate) return { order: duplicate, duplicate: true };
    }

    const now = this.now();
    const orderId = this.repository.newId('ord');
    const correlationId = input.correlationId || `cor_order_${orderId}`;
    const order = {
      id: orderId,
      schema: 1,
      roleId: this.repository.roleId,
      ownerAccountId: this.repository.accountId,
      items: cart.items,
      total: cart.total,
      status: 'payment_pending',
      accountId: input.accountId || null,
      address: String(input.address || '').slice(0, 300),
      createdAt: now,
      updatedAt: now,
      paidAt: null,
      correlationId,
      idempotencyKey,
      paymentExternalKey: `order-payment:${orderId}`
    };

    await this.repository.mutate(root => {
      this.ensure(root);
      root.items.unshift(order);
    });

    return this.payOrder(orderId, { accountId: input.accountId, correlationId });
  }

  async payOrder(orderId, options = {}) {
    let order = this.getOrder(orderId);
    if (!order) throw new LifeError('ORDER_NOT_FOUND', '订单不存在');
    if (order.status === 'paid' || order.status === 'shipped' || order.status === 'completed') {
      return { order, duplicate: true };
    }
    if (order.status === 'cancelled') throw new LifeError('ORDER_CANCELLED', '订单已取消');

    if (!this.finance) {
      await this.markStatus(orderId, 'payment_failed', { paymentError: 'FINANCE_UNAVAILABLE' });
      throw new LifeError('FINANCE_UNAVAILABLE', '资产服务不可用，订单未支付');
    }

    try {
      const payment = await this.finance.payForOrder({
        orderId,
        accountId: options.accountId || order.accountId,
        amount: order.total,
        category: 'shopping',
        description: `购物订单 ${orderId}`,
        correlationId: order.correlationId,
        occurredAt: this.now()
      });

      await this.repository.mutate(root => {
        const target = root.items.find(item => item.id === orderId);
        target.status = 'paid';
        target.paidAt = this.now();
        target.paymentTransactionId = payment.transaction.id;
        target.updatedAt = target.paidAt;
        root.cart = [];
      });
      order = this.getOrder(orderId);
      await this.safeRecord({
        type: 'shopping.order_paid',
        sourceApp: 'shopping',
        sourceEventId: `${orderId}:paid`,
        correlationId: order.correlationId,
        title: '购物订单已支付',
        data: { orderId, total: order.total, paymentTransactionId: payment.transaction.id }
      });
      return { order, payment: payment.transaction, duplicate: Boolean(payment.duplicate) };
    } catch (error) {
      await this.markStatus(orderId, 'payment_failed', {
        paymentError: error.code || error.message,
        failedAt: this.now()
      });
      throw error;
    }
  }

  async markStatus(orderId, status, extra = {}) {
    if (!ORDER_STATUSES.includes(status)) throw new LifeError('INVALID_ORDER_STATUS', '订单状态不合法');
    await this.repository.mutate(root => {
      const order = root.items.find(item => item.id === orderId);
      if (!order) throw new LifeError('ORDER_NOT_FOUND', '订单不存在');
      order.status = status;
      order.updatedAt = this.now();
      Object.assign(order, cloneJson(extra));
    });
    const order = this.getOrder(orderId);
    await this.safeRecord({
      type: `shopping.order_${status}`,
      sourceApp: 'shopping',
      sourceEventId: `${orderId}:${status}:${order.updatedAt}`,
      correlationId: order.correlationId,
      title: `订单状态：${status}`,
      data: { orderId, status }
    });
    return order;
  }

  async refundOrder(orderId, options = {}) {
    const order = this.getOrder(orderId);
    if (!order) throw new LifeError('ORDER_NOT_FOUND', '订单不存在');
    if (order.status === 'refunded') return { order, refund: null, duplicate: true };
    if (!['paid', 'shipped', 'completed'].includes(order.status)) {
      throw new LifeError('ORDER_NOT_REFUNDABLE', '当前订单状态不能退款');
    }
    if (!this.finance?.refundOrder) throw new LifeError('FINANCE_UNAVAILABLE', '资产服务不支持退款');

    const refund = await this.finance.refundOrder({
      orderId,
      accountId: options.accountId || order.accountId,
      amount: order.total,
      category: 'shopping-refund',
      description: `购物订单退款 ${orderId}`,
      correlationId: order.correlationId,
      occurredAt: this.now()
    });
    const updated = await this.markStatus(orderId, 'refunded', {
      refundedAt: this.now(),
      refundTransactionId: refund.transaction.id
    });
    return { order: updated, refund: refund.transaction, duplicate: Boolean(refund.duplicate) };
  }

  async ship(orderId) { return this.markStatus(orderId, 'shipped', { shippedAt: this.now() }); }
  async complete(orderId) { return this.markStatus(orderId, 'completed', { completedAt: this.now() }); }
  async cancel(orderId) { return this.markStatus(orderId, 'cancelled', { cancelledAt: this.now() }); }
}
