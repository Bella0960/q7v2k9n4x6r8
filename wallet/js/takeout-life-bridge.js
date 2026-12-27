import { createLifeApps } from '../../inspect-phone/life/apps/index.js';
import { WalletAssetGateway } from './life-asset-gateway.js';
import { createWalletLifeTimeline } from './life-timeline-runtime.js';

(function () {
  'use strict';

  const scope = window.MaoWalletScope || { roleId: 'me', storage: window.localStorage };
  const storage = scope.storage || window.localStorage;
  const pageData = window.__MAO_TAKEOUT_PAGE__;
  // 与购物页一致：默认主入口继续使用旧支付链路，角色隔离模式启用 Life 服务。
  if (!pageData || !scope.scoped) return;
  // This checkout belongs to the inspected role, not the personal cart.
  const requestButton=document.querySelector('#checkoutOverlay [onclick="openForward()"]');
  if(requestButton)requestButton.hidden=true;

  let timeline = null;
  let timelineError = null;
  try {
    timeline = createWalletLifeTimeline({ roleId: scope.roleId, storage });
  } catch (error) {
    timelineError = error;
    console.warn('[MaoTakeoutLife] 统一时间线未启用：', error?.message || error);
  }
  if (!timeline) return;
  const events = timeline.events;
  const apps = createLifeApps({ roleId: scope.roleId, accountId: timeline.accountId, events }, { storage });
  const assets = new WalletAssetGateway({ storage });
  apps.takeout.finance = assets;
  const takeout = apps.takeout;

  let currentShopId = null;
  let paying = false;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function money(value) {
    return '¥' + Number(value || 0).toFixed(0);
  }

  function toast(message) {
    if (typeof window.toast === 'function') window.toast(message);
  }

  function shopById(id) {
    return pageData.shops.find(s => s.id === id) || null;
  }

  function dishById(shopId, dishId) {
    return shopById(shopId)?.dishes.find(d => d.id === dishId) || null;
  }

  function feeAmount(shop) {
    const matched = String(shop?.fee || '').match(/(\d+(?:\.\d+)?)/);
    return matched ? Number(matched[1]) : 0;
  }

  function statusLabel(status) {
    return ({
      payment_pending: '待支付',
      payment_failed: '支付失败',
      paid: '已支付 · 待接单',
      preparing: '商家备餐中',
      delivering: '配送中',
      delivered: '已送达',
      cancelled: '已取消',
      refunded: '已退款'
    })[status] || status;
  }

  async function seedRestaurants() {
    const restaurants = pageData.shops.map(shop => ({
      id: shop.id,
      name: shop.name,
      category: shop.cat,
      deliveryFee: feeAmount(shop),
      minOrder: 0,
      dishes: shop.dishes.map(dish => ({
        id: dish.id,
        name: dish.name,
        price: dish.price,
        description: dish.desc || ''
      }))
    }));
    await takeout.upsertRestaurants(restaurants);
  }

  function renderDishes() {
    const shop = shopById(currentShopId);
    const box = document.getElementById('dishList');
    if (!shop || !box) return;
    const cart = takeout.getCart();

    box.innerHTML = shop.dishes.map(dish => {
      const item = cart.restaurantId === shop.id ? cart.items.find(x => x.dishId === dish.id) : null;
      const qty = item?.quantity || 0;
      const ctrl = qty === 0
        ? `<button class="add-btn" onclick="window.takeoutLifeAdd('${dish.id}')">+</button>`
        : `<div class="qty-ctrl">
            <button class="qty-btn" onclick="window.takeoutLifeDec('${dish.id}')">−</button>
            <span class="qty-num">${qty}</span>
            <button class="qty-btn" onclick="window.takeoutLifeAdd('${dish.id}')">+</button>
          </div>`;
      const visual = dish.img
        ? `<img src="${esc(dish.img)}" alt="${esc(dish.name)}" loading="lazy">`
        : esc(dish.emoji || '🍜');
      return `
        <div class="dish-card">
          <div class="dish-img">${visual}</div>
          <div class="dish-info">
            <div class="dish-name">${esc(dish.name)}</div>
            <div class="dish-desc">${esc(dish.desc || '')}</div>
            <div class="dish-bottom">
              <div class="dish-price">¥${dish.price}</div>
              ${ctrl}
            </div>
          </div>
        </div>`;
    }).join('');
    updateCartUI();
  }

  function updateCartUI() {
    const cart = takeout.getCart();
    ['cartBadge', 'cartBadge2'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = cart.count || '';
      if (cart.count > 0) el.removeAttribute('data-zero');
      else el.setAttribute('data-zero', '1');
    });
    const bar = document.getElementById('cartBar');
    if (!bar) return;
    if (cart.count > 0) {
      bar.style.display = 'flex';
      document.getElementById('cartBarCount').textContent = cart.count + ' 件';
      document.getElementById('cartBarTotal').textContent = money(cart.total);
    } else {
      bar.style.display = 'none';
    }
  }

  async function addDish(dishId) {
    try {
      await takeout.addToCart(currentShopId, dishId, 1);
      renderDishes();
    } catch (error) {
      if (error.code === 'CART_RESTAURANT_CONFLICT' && window.confirm('购物车中是其他店铺的菜品，是否清空后重新添加？')) {
        const old = takeout.getCart();
        for (const item of old.items) {
          await takeout.setQuantity(old.restaurantId, item.dishId, 0);
        }
        await takeout.addToCart(currentShopId, dishId, 1);
        renderDishes();
      } else {
        toast(error.message || '加入购物车失败');
      }
    }
  }

  async function decDish(dishId) {
    const cart = takeout.getCart();
    const item = cart.items.find(x => x.dishId === dishId);
    if (!item) return;
    await takeout.setQuantity(cart.restaurantId, dishId, item.quantity - 1);
    renderDishes();
  }

  function openCart() {
    const cart = takeout.getCart();
    const box = document.getElementById('cartItems');
    if (!box) return;
    if (!cart.items.length) {
      box.innerHTML = '<div style="text-align:center;color:#999;padding:30px 0;font-size:.875rem;">购物车是空的</div>';
    } else {
      const shop = shopById(cart.restaurantId);
      box.innerHTML = cart.items.map(item => `
        <div class="cart-row">
          <div><div class="cart-row-name">${esc(item.name)} × ${item.quantity}</div>
          <div class="cart-row-meta">${esc(shop?.name || '')}</div></div>
          <div class="cart-row-price">${money(item.price * item.quantity)}</div>
        </div>`).join('') +
        `<div class="cart-row"><span>配送费</span><span>${money(cart.deliveryFee)}</span></div>
         <div style="margin-top:8px;display:flex;justify-content:space-between;font-weight:700;">
           <span>合计</span><span>${money(cart.total)}</span>
         </div>
         <button class="primary-btn" style="margin-top:12px;" onclick="window.takeoutLifeCheckout()">去结算</button>
         <button class="cart-clear-btn" onclick="window.takeoutLifeClear()">清空购物车</button>`;
    }
    document.getElementById('cartOverlay').classList.add('open');
  }

  async function clearCart() {
    const cart = takeout.getCart();
    for (const item of cart.items) {
      await takeout.setQuantity(cart.restaurantId, item.dishId, 0);
    }
    document.getElementById('cartOverlay').classList.remove('open');
    renderDishes();
  }

  function checkout() {
    const cart = takeout.getCart();
    if (!cart.items.length) return toast('购物车是空的');
    const shop = shopById(cart.restaurantId);
    const box = document.getElementById('checkoutItems');
    box.innerHTML = `
      <div style="font-size:.75rem;color:#777;margin-bottom:8px;">${esc(shop?.name || '')} · 预计 30 分钟送达</div>
      ${cart.items.map(item => `
        <div class="cart-row">
          <div class="cart-row-name">${esc(item.name)} × ${item.quantity}</div>
          <div class="cart-row-price">${money(item.price * item.quantity)}</div>
        </div>`).join('')}
      <div class="cart-row"><span>配送费</span><span>${money(cart.deliveryFee)}</span></div>
      <div style="margin-top:10px;display:flex;justify-content:space-between;font-weight:700;">
        <span>合计</span><span>${money(cart.total)}</span>
      </div>`;
    document.getElementById('payMethods').innerHTML = `
      <div class="pay-method active">
        <div><div class="pay-method-name">日常账户</div>
        <div class="pay-method-sub">钱包余额支付 · 失败时保留购物车</div></div>
        <div class="pay-method-radio"></div>
      </div>`;
    document.getElementById('cartOverlay').classList.remove('open');
    document.getElementById('checkoutOverlay').classList.add('open');
  }

  async function pay() {
    if (paying) return;
    paying = true;
    const buttons = document.querySelectorAll('#checkoutOverlay .primary-btn');
    buttons.forEach(btn => { btn.disabled = true; });
    try {
      const result = await takeout.checkout({ accountId: assets.accountId });
      document.getElementById('checkoutOverlay').classList.remove('open');
      renderDishes();
      toast('下单成功，预计 30 分钟送达');
      return result.order;
    } catch (error) {
      toast(error.message || '支付失败，购物车已保留');
      const failed = takeout.listOrders({ status: 'payment_failed' })[0];
      if (failed) {
        document.getElementById('payMethods').insertAdjacentHTML('beforeend',
          `<button class="primary-btn" onclick="window.takeoutLifeRetry('${esc(failed.id)}')">重试支付</button>`);
      }
    } finally {
      paying = false;
      buttons.forEach(btn => { btn.disabled = false; });
    }
  }

  async function retry(orderId) {
    try {
      await takeout.payOrder(orderId, { accountId: assets.accountId });
      document.getElementById('checkoutOverlay').classList.remove('open');
      renderDishes();
      toast('支付成功');
    } catch (error) {
      toast(error.message || '重试失败');
    }
  }

  function ensureOrdersPanel() {
    if (document.getElementById('takeoutOrdersOverlay')) return;
    const shopHeader = document.querySelector('#viewShops .header');
    const existingCart = document.querySelector('#viewShops .cart-icon');
    if (shopHeader && existingCart) {
      const btn = document.createElement('div');
      btn.className = 'cart-icon';
      btn.setAttribute('aria-label', '订单');
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/></svg>';
      btn.addEventListener('click', openOrders);
      shopHeader.insertBefore(btn, existingCart);
    }

    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.id = 'takeoutOrdersOverlay';
    overlay.innerHTML = `
      <div class="sheet">
        <button class="sheet-close" onclick="document.getElementById('takeoutOrdersOverlay').classList.remove('open')">×</button>
        <div class="sheet-title">外卖订单</div>
        <div id="takeoutOrdersList"></div>
      </div>`;
    document.body.appendChild(overlay);
  }

  function actionButton(order) {
    if (order.status === 'paid') return `<button class="primary-btn" onclick="window.takeoutLifeAdvance('${esc(order.id)}','accept')">商家接单</button>`;
    if (order.status === 'preparing') return `<button class="primary-btn" onclick="window.takeoutLifeAdvance('${esc(order.id)}','dispatch')">骑手取餐</button>`;
    if (order.status === 'delivering') return `<button class="primary-btn" onclick="window.takeoutLifeAdvance('${esc(order.id)}','deliver')">确认送达</button>`;
    if (['paid', 'preparing', 'delivering'].includes(order.status)) {
      return `<button class="primary-btn" style="background:#F2F2F7;color:#111;margin-top:8px;" onclick="window.takeoutLifeRefund('${esc(order.id)}')">取消并退款</button>`;
    }
    if (['payment_failed', 'payment_pending'].includes(order.status)) {
      return `<button class="primary-btn" onclick="window.takeoutLifeRetry('${esc(order.id)}')">继续支付</button>`;
    }
    return '';
  }

  function renderOrders() {
    const box = document.getElementById('takeoutOrdersList');
    if (!box) return;
    const orders = takeout.listOrders();
    if (!orders.length) {
      box.innerHTML = '<div style="text-align:center;color:#999;padding:30px 0;font-size:.875rem;">还没有外卖订单</div>';
      return;
    }
    box.innerHTML = orders.map(order => `
      <div style="border:1px solid #ECECEF;border-radius:14px;padding:12px;margin-bottom:10px;background:#fff;">
        <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:8px;">
          <b style="font-size:.813rem;">${esc(order.restaurantName || '外卖订单')}</b>
          <span style="font-size:.688rem;color:#666;">${statusLabel(order.status)}</span>
        </div>
        <div style="font-size:.75rem;color:#666;line-height:1.6;">
          ${(order.items || []).map(it => `${esc(it.name)}×${it.quantity}`).join('、')}
        </div>
        <div style="display:flex;justify-content:space-between;margin:8px 0;font-weight:700;font-size:.875rem;">
          <span>合计 ${money(order.total)}</span>
          <span style="color:#999;font-size:.688rem;">含配送费 ${money(order.deliveryFee)}</span>
        </div>
        ${actionButton(order)}
      </div>`).join('');
  }

  function openOrders() {
    renderOrders();
    document.getElementById('takeoutOrdersOverlay')?.classList.add('open');
  }

  async function advance(orderId, action) {
    try {
      await takeout[action](orderId);
      renderOrders();
    } catch (error) {
      toast(error.message || '状态更新失败');
    }
  }

  async function refund(orderId) {
    try {
      await takeout.refundOrder(orderId, { accountId: assets.accountId });
      toast('退款已退回钱包');
      renderOrders();
    } catch (error) {
      toast(error.message || '退款失败');
    }
  }

  window.takeoutLifeAdd = addDish;
  window.takeoutLifeDec = decDish;
  window.takeoutLifeClear = clearCart;
  window.takeoutLifeCheckout = checkout;
  window.takeoutLifeRetry = retry;
  window.takeoutLifeAdvance = advance;
  window.takeoutLifeRefund = refund;

  const originalOpenShop = window.openShop;
  window.openShop = function (id) {
    currentShopId = id;
    if (typeof originalOpenShop === 'function') originalOpenShop(id);
    renderDishes();
  };
  window.addDish = addDish;
  window.decDish = decDish;
  window.openCart = openCart;
  window.openCheckout = checkout;
  window.doPay = pay;

  window.MaoTakeoutLife = {
    ready: false,
    roleId: scope.roleId,
    takeout,
    assets,
    timeline,
    timelineError,
    openOrders
  };

  seedRestaurants().then(() => {
    ensureOrdersPanel();
    updateCartUI();
    window.MaoTakeoutLife.ready = true;
  }).catch(error => {
    console.error('[MaoTakeoutLife] 初始化失败', error);
    toast('外卖服务初始化失败，旧版功能仍可使用');
  });
})();
