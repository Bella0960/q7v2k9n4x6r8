import { LifeError, cloneJson } from '../life-contracts.js';
import { LifeAppService } from './life-app-service.js';

const DELIVERY_STATUSES = ['payment_pending', 'paid', 'preparing', 'delivering', 'delivered', 'cancelled', 'payment_failed', 'refunded'];

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1e9) throw new LifeError('INVALID_AMOUNT', '金额不合法');
  return Math.round(n * 100) / 100;
}

export class TakeoutService extends LifeAppService {
  constructor(options = {}) {
    super({ app: 'takeout', ...options });
    this.idPrefix = 'food';
    this.finance = options.finance || null;
  }

  ensure(root) {
    if (!Array.isArray(root.items)) root.items = [];
    if (!Array.isArray(root.restaurants)) root.restaurants = [];
    if (!root.cart || typeof root.cart !== 'object' || Array.isArray(root.cart)) {
      root.cart = { restaurantId: null, items: [] };
    }
    if (!Array.isArray(root.cart.items)) root.cart.items = [];
  }

  async upsertRestaurants(restaurants = []) {
    if (!Array.isArray(restaurants)) throw new LifeError('INVALID_RESTAURANTS', '店铺列表必须是数组');
    await this.repository.mutate(root => {
      this.ensure(root);
      for (const input of restaurants) {
        const restaurant = {
          id: String(input.id || this.repository.newId('shop')),
          name: String(input.name || '').slice(0, 120),
          category: String(input.category || 'food').slice(0, 60),
          deliveryFee: money(input.deliveryFee ?? 0),
          minOrder: money(input.minOrder ?? 0),
          dishes: Array.isArray(input.dishes) ? input.dishes.map(dish => ({
            id: String(dish.id || `${input.id || 'd'}-${dish.name}`),
            name: String(dish.name || '').slice(0, 120),
            price: money(dish.price),
            description: String(dish.description || '').slice(0, 500)
          })) : [],
          updatedAt: this.now()
        };
        const index = root.restaurants.findIndex(item => item.id === restaurant.id);
        if (index >= 0) root.restaurants[index] = restaurant;
        else root.restaurants.push({ createdAt: this.now(), ...restaurant });
      }
    });
    return this.listRestaurants();
  }

  listRestaurants() {
    const root = this.repository.read();
    return root ? cloneJson(root.restaurants) : [];
  }

  getRestaurant(id) {
    return this.listRestaurants().find(item => item.id === id) || null;
  }

  async addToCart(restaurantId, dishId, quantity = 1) {
    const restaurant = this.getRestaurant(restaurantId);
    const dish = restaurant?.dishes.find(item => item.id === dishId);
    if (!dish) throw new LifeError('DISH_NOT_FOUND', '菜品不存在');
    const qty = Math.max(1, Math.floor(Number(quantity) || 1));

    await this.repository.mutate(root => {
      this.ensure(root);
      if (root.cart.restaurantId && root.cart.restaurantId !== restaurantId && root.cart.items?.length) {
        throw new LifeError('CART_RESTAURANT_CONFLICT', '购物车中是其他店铺的菜品，请先清空购物车');
      }
      if (!root.cart.restaurantId) root.cart.restaurantId = restaurantId;
      if (!Array.isArray(root.cart.items)) root.cart.items = [];
      const existing = root.cart.items.find(item => item.dishId === dishId);
      if (existing) existing.quantity += qty;
      else root.cart.items.push({ dishId, name: dish.name, price: dish.price, quantity: qty });
    });
    return this.getCart();
  }

  async setQuantity(restaurantId, dishId, quantity) {
    const qty = Math.floor(Number(quantity));
    await this.repository.mutate(root => {
      this.ensure(root);
      if (!root.cart.restaurantId || root.cart.restaurantId !== restaurantId) {
        throw new LifeError('CART_RESTAURANT_MISMATCH', '购物车不属于当前店铺');
      }
      const item = root.cart.items.find(entry => entry.dishId === dishId);
      if (!item) throw new LifeError('CART_ITEM_NOT_FOUND', '购物车中没有该菜品');
      if (qty <= 0) root.cart.items = root.cart.items.filter(entry => entry.dishId !== dishId);
      else item.quantity = qty;
      if (!root.cart.items.length) root.cart = { restaurantId: null, items: [] };
    });
    return this.getCart();
  }

  getCart() {
    const root = this.repository.read();
    const cart = root?.cart || { restaurantId: null, items: [] };
    const restaurant = cart.restaurantId ? this.getRestaurant(cart.restaurantId) : null;
    const foodTotal = Math.round((cart.items || []).reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
    const deliveryFee = restaurant?.deliveryFee || 0;
    return {
      restaurantId: cart.restaurantId || null,
      restaurantName: restaurant?.name || '',
      items: cloneJson(cart.items || []),
      foodTotal,
      deliveryFee,
      total: Math.round((foodTotal + deliveryFee) * 100) / 100,
      count: (cart.items || []).reduce((sum, item) => sum + item.quantity, 0)
    };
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
    if (!cart.items.length) throw new LifeError('CART_EMPTY', '外卖购物车为空');
    if (cart.foodTotal < (this.getRestaurant(cart.restaurantId)?.minOrder || 0)) {
      throw new LifeError('BELOW_MIN_ORDER', '未达到起送金额');
    }

    const now = this.now();
    const orderId = this.repository.newId('order');
    const correlationId = input.correlationId || `cor_takeout_${orderId}`;
    const order = {
      id: orderId,
      schema: 1,
      roleId: this.repository.roleId,
      ownerAccountId: this.repository.accountId,
      restaurantId: cart.restaurantId,
      restaurantName: cart.restaurantName,
      items: cart.items,
      foodTotal: cart.foodTotal,
      deliveryFee: cart.deliveryFee,
      total: cart.total,
      address: String(input.address || '').slice(0, 300),
      status: 'payment_pending',
      deliveryStatus: 'pending_payment',
      createdAt: now,
      updatedAt: now,
      correlationId,
      paymentExternalKey: `takeout-payment:${orderId}`
    };

    await this.repository.mutate(root => {
      this.ensure(root);
      root.items.unshift(order);
    });
    return this.payOrder(orderId, { accountId: input.accountId, correlationId });
  }

  async payOrder(orderId, options = {}) {
    const order = this.get(orderId);
    if (!order) throw new LifeError('ORDER_NOT_FOUND', '外卖订单不存在');
    if (['paid', 'preparing', 'delivering', 'delivered'].includes(order.status)) return { order, duplicate: true };
    if (order.status === 'cancelled') throw new LifeError('ORDER_CANCELLED', '订单已取消');
    if (!this.finance) {
      await this.markStatus(orderId, 'payment_failed', { paymentError: 'FINANCE_UNAVAILABLE' });
      throw new LifeError('FINANCE_UNAVAILABLE', '资产服务不可用');
    }

    try {
      const payment = await this.finance.payForOrder({
        orderId,
        accountId: options.accountId,
        amount: order.total,
        category: 'takeout',
        description: `外卖订单 ${order.restaurantName || orderId}`,
        correlationId: order.correlationId,
        occurredAt: this.now()
      });
      await this.repository.mutate(root => {
        const target = root.items.find(item => item.id === orderId);
        target.status = 'paid';
        target.deliveryStatus = 'accepted';
        target.paidAt = this.now();
        target.paymentTransactionId = payment.transaction.id;
        target.updatedAt = target.paidAt;
        root.cart = { restaurantId: null, items: [] };
      });
      const paid = this.get(orderId);
      await this.safeRecord({
        type: 'takeout.order_paid',
        sourceApp: 'takeout',
        sourceEventId: `${orderId}:paid`,
        correlationId: order.correlationId,
        title: '外卖已支付',
        data: { orderId, total: order.total, restaurantName: order.restaurantName }
      });
      return { order: paid, payment: payment.transaction };
    } catch (error) {
      await this.markStatus(orderId, 'payment_failed', { paymentError: error.code || error.message });
      throw error;
    }
  }

  async refundOrder(orderId, options = {}) {
    const order = this.get(orderId);
    if (!order) throw new LifeError('ORDER_NOT_FOUND', '外卖订单不存在');
    if (order.status === 'refunded') return { order, refund: null, duplicate: true };
    if (!['paid', 'preparing', 'delivering'].includes(order.status)) {
      throw new LifeError('ORDER_NOT_REFUNDABLE', '当前配送状态不能退款');
    }
    if (!this.finance?.refundOrder) throw new LifeError('FINANCE_UNAVAILABLE', '资产服务不支持退款');

    const refund = await this.finance.refundOrder({
      orderId,
      accountId: options.accountId,
      amount: order.total,
      category: 'takeout-refund',
      description: `外卖订单退款 ${order.restaurantName || orderId}`,
      correlationId: order.correlationId,
      occurredAt: this.now()
    });
    const updated = await this.markStatus(orderId, 'refunded', {
      deliveryStatus: 'refunded',
      refundedAt: this.now(),
      refundTransactionId: refund.transaction.id
    });
    return { order: updated, refund: refund.transaction, duplicate: Boolean(refund.duplicate) };
  }

  async markStatus(orderId, status, extra = {}) {
    if (!DELIVERY_STATUSES.includes(status)) throw new LifeError('INVALID_DELIVERY_STATUS', '配送状态不合法');
    await this.repository.mutate(root => {
      const order = root.items.find(item => item.id === orderId);
      if (!order) throw new LifeError('ORDER_NOT_FOUND', '外卖订单不存在');
      order.status = status;
      order.deliveryStatus = status;
      order.updatedAt = this.now();
      Object.assign(order, cloneJson(extra));
    });
    const order = this.get(orderId);
    await this.safeRecord({
      type: `takeout.${status}`,
      sourceApp: 'takeout',
      sourceEventId: `${orderId}:${status}:${order.updatedAt}`,
      correlationId: order.correlationId,
      title: `外卖状态：${status}`,
      data: { orderId, status }
    });
    return order;
  }

  async accept(orderId) { return this.markStatus(orderId, 'preparing', { acceptedAt: this.now() }); }
  async dispatch(orderId) { return this.markStatus(orderId, 'delivering', { dispatchedAt: this.now() }); }
  async deliver(orderId) { return this.markStatus(orderId, 'delivered', { deliveredAt: this.now() }); }
}
