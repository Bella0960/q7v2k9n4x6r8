import { createLifeApps } from '../../inspect-phone/life/apps/index.js';
import { WalletAssetGateway } from './life-asset-gateway.js';
import { createWalletLifeTimeline } from './life-timeline-runtime.js';

(function () {
  'use strict';

  const scope = window.MaoWalletScope || { roleId: 'me', storage: window.localStorage };
  const storage = scope.storage || window.localStorage;
  const pageData = window.__MAO_SHOP_PAGE__;
  // 无角色参数时保留主钱包原有购物车、亲密付、亲属卡和聊天通知链路。
  // 角色生活服务从查手机携带 ?id=<roleId> 进入时启用，避免覆盖已签收主流程。
  if (!pageData || !scope.scoped) return;

  let timeline = null;
  let timelineError = null;
  try {
    timeline = createWalletLifeTimeline({ roleId: scope.roleId, storage });
  } catch (error) {
    timelineError = error;
    console.warn('[MaoShopLife] 统一时间线未启用：', error?.message || error);
  }
  const events = timeline?.events || { record: async () => null };
  const apps = createLifeApps({ roleId: scope.roleId, accountId: timeline?.accountId || null, events }, { storage });
  const assets = new WalletAssetGateway({ storage });
  apps.shopping.finance = assets;

  const shopping = apps.shopping;
  let currentProductId = null;
  let paying = false;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function money(value) {
    return '¥' + Number(value || 0).toFixed(2);
  }

  function toast(message) {
    if (typeof window.showToast === 'function') window.showToast(message);
  }

  function productById(id) {
    return pageData.products.find(p => String(p.id) === String(id)) || null;
  }

  function statusLabel(status) {
    return ({
      payment_pending: '待支付',
      payment_failed: '支付失败',
      paid: '已支付',
      shipped: '配送中',
      completed: '已完成',
      cancelled: '已取消',
      refunded: '已退款'
    })[status] || status;
  }

  async function seedProducts() {
    const products = pageData.products.map(p => ({
      id: String(p.id),
      name: p.cn || p.name,
      price: p.price,
      category: p.cat || 'other',
      description: [p.name, p.desc].filter(Boolean).join(' · '),
      imageRef: p.icon || null,
      stock: 999
    }));
    await shopping.upsertProducts(products);
  }

  function updateBadge() {
    const cart = shopping.getCart();
    const badge = document.getElementById('cartBadge');
    if (!badge) return;
    badge.textContent = cart.count ? String(cart.count) : '';
    if (cart.count) badge.removeAttribute('data-zero');
    else badge.setAttribute('data-zero', '1');
  }

  function renderCart() {
    const cart = shopping.getCart();
    const box = document.getElementById('cartList');
    const empty = document.getElementById('cartEmpty');
    if (!box || !empty) return;

    if (!cart.items.length) {
      box.innerHTML = '';
      empty.style.display = 'block';
      document.getElementById('cartTotal').textContent = '¥0';
      return;
    }

    empty.style.display = 'none';
    box.innerHTML = cart.items.map(item => {
      const p = productById(item.productId);
      return `
        <div style="display:flex;align-items:center;gap:12px;background:#fff;border:1px solid #ECECEF;border-radius:12px;padding:12px;margin-bottom:8px;">
          <div style="flex:1;min-width:0;">
            <div style="font-size:0.813rem;font-weight:700;">${esc(item.name)}</div>
            <div style="font-size:0.688rem;color:#999;margin-top:2px;">${esc(p?.name || '')}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <button onclick="window.shopLifeQty('${esc(item.productId)}',-1)" style="width:26px;height:26px;border-radius:8px;background:#F4F4F6;border:none;color:#333;">−</button>
            <span style="min-width:20px;text-align:center;font-size:0.813rem;">${item.quantity}</span>
            <button onclick="window.shopLifeQty('${esc(item.productId)}',1)" style="width:26px;height:26px;border-radius:8px;background:#F4F4F6;border:none;color:#333;">+</button>
          </div>
          <div style="width:64px;text-align:right;font-size:0.875rem;font-weight:700;">${money(item.price * item.quantity)}</div>
          <button onclick="window.shopLifeRemove('${esc(item.productId)}')" style="width:28px;height:28px;border-radius:8px;background:#F4F4F6;border:none;color:#999;">×</button>
        </div>`;
    }).join('');
    document.getElementById('cartTotal').textContent = money(cart.total);
  }

  function ensureFavoriteButton() {
    const actionBar = document.querySelector('#detailView .buy-bar > div:last-child');
    if (!actionBar || document.getElementById('lifeFavoriteBtn')) return;
    const btn = document.createElement('button');
    btn.id = 'lifeFavoriteBtn';
    btn.setAttribute('aria-label', '收藏');
    btn.style.cssText = 'width:44px;height:44px;border-radius:50%;background:transparent;border:1.5px solid rgba(255,255,255,.3);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;';
    btn.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
    btn.addEventListener('click', toggleFavorite);
    actionBar.insertBefore(btn, actionBar.firstChild);
  }

  function renderFavorite() {
    const btn = document.getElementById('lifeFavoriteBtn');
    if (!btn || !currentProductId) return;
    const favored = shopping.listFavorites().some(p => String(p.id) === String(currentProductId));
    btn.style.background = favored ? '#fff' : 'transparent';
    btn.style.color = favored ? '#111' : '#fff';
  }

  async function toggleFavorite() {
    if (!currentProductId) return;
    const result = await shopping.toggleFavorite(String(currentProductId));
    renderFavorite();
    toast(result.favored ? '已收藏' : '已取消收藏');
  }

  function showReceipt(order) {
    const items = order.items || [];
    document.getElementById('rOrder').textContent = String(order.id).slice(-6);
    document.getElementById('rBody').innerHTML = items.map(item =>
      `<div class="r-row"><span class="name">${esc(item.name)}</span><span>${money(item.price * item.quantity)}</span></div>`
    ).join('') +
      `<div class="r-divider"></div>
       <div class="r-row"><span>商品件数</span><span>${order.items.reduce((n, it) => n + it.quantity, 0)} 件</span></div>
       <div class="r-row r-total"><span>合计</span><span>${money(order.total)}</span></div>`;
    document.getElementById('rFoot').textContent = new Date(order.paidAt || Date.now()).toLocaleString('zh-CN') + ' · 谢谢惠顾';
    document.getElementById('doneItems').innerHTML = items.map(item =>
      `<div style="display:flex;justify-content:space-between;padding:6px 0;font-size:0.813rem;">
         <span>${esc(item.name)} × ${item.quantity}</span><span style="font-weight:600;">${money(item.price * item.quantity)}</span>
       </div>`).join('');
    document.getElementById('payView').style.display = 'none';
    document.getElementById('receiptBox').classList.add('show');
  }

  async function addCurrent() {
    if (!currentProductId) return;
    await shopping.addToCart(String(currentProductId), 1);
    updateBadge();
    toast('已加入购物车');
  }

  async function changeQty(productId, delta) {
    const item = shopping.getCart().items.find(x => x.productId === productId);
    const next = (item?.quantity || 0) + delta;
    if (next <= 0) await shopping.updateCartQuantity(productId, 0);
    else await shopping.updateCartQuantity(productId, next);
    updateBadge();
    renderCart();
  }

  async function removeItem(productId) {
    await shopping.updateCartQuantity(productId, 0);
    updateBadge();
    renderCart();
  }

  function openCart() {
    document.getElementById('listView').classList.add('hide');
    document.getElementById('detailView').classList.remove('show');
    document.getElementById('cartView').style.display = 'block';
    renderCart();
    window.scrollTo(0, 0);
  }

  function checkout() {
    const cart = shopping.getCart();
    if (!cart.items.length) return toast('购物车是空的');
    document.getElementById('payAmount').textContent = money(cart.total);
    document.getElementById('payTotal').textContent = money(cart.total);
    document.getElementById('payMethods').innerHTML = `
      <div style="padding:14px;border-radius:14px;border:1.5px solid #111;display:flex;justify-content:space-between;align-items:center;">
        <div><div style="font-size:.875rem;font-weight:600;">日常账户</div>
        <div style="font-size:.688rem;color:#999;margin-top:4px;">钱包余额实时扣款 · 幂等支付</div></div>
        <div style="width:18px;height:18px;border-radius:50%;background:#111;"></div>
      </div>`;
    document.getElementById('cartView').style.display = 'none';
    document.getElementById('payView').style.display = 'block';
    window.scrollTo(0, 0);
  }

  async function pay() {
    if (paying) return;
    const cart = shopping.getCart();
    if (!cart.items.length) return toast('购物车是空的');
    paying = true;
    const btn = document.querySelector('#payView .buy-btn');
    if (btn) { btn.disabled = true; btn.textContent = '支付中…'; }
    try {
      const result = await shopping.checkout({ accountId: assets.accountId });
      updateBadge();
      showReceipt(result.order);
    } catch (error) {
      toast(error.message || '支付失败，购物车已保留');
      const orders = shopping.listOrders({ status: 'payment_failed' });
      if (orders[0]) {
        document.getElementById('payMethods').insertAdjacentHTML('beforeend',
          `<button onclick="window.shopLifeRetry('${esc(orders[0].id)}')" style="width:100%;margin-top:10px;padding:13px;border-radius:22px;background:#111;color:#fff;border:none;">重试支付</button>`);
      }
    } finally {
      paying = false;
      if (btn) { btn.disabled = false; btn.textContent = '确认支付'; }
    }
  }

  async function retryOrder(orderId) {
    try {
      const result = await shopping.payOrder(orderId, { accountId: assets.accountId });
      updateBadge();
      showReceipt(result.order);
    } catch (error) {
      toast(error.message || '支付仍未完成');
    }
  }

  function openOrders() {
    document.getElementById('listView').classList.add('hide');
    document.getElementById('cartView').style.display = 'none';
    document.getElementById('payView').style.display = 'none';
    document.getElementById('doneView').style.display = 'none';
    document.getElementById('ordersView').style.display = 'block';
    renderOrders();
  }

  function renderOrders() {
    const box = document.getElementById('ordersList');
    if (!box) return;
    const orders = shopping.listOrders();
    if (!orders.length) {
      box.innerHTML = '<div style="text-align:center;padding:60px 20px;color:#999;font-size:.875rem;">还没有订单</div>';
      return;
    }
    box.innerHTML = orders.map(order => {
      const names = (order.items || []).map(it => `${esc(it.name)} × ${it.quantity}`).join('、');
      return `
        <div style="background:#fff;border:1px solid #ECECEF;border-radius:14px;padding:14px;margin-bottom:10px;cursor:pointer;" onclick="window.shopLifeDetail('${esc(order.id)}')">
          <div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:8px;">
            <b style="font-size:.813rem;">我的订单</b>
            <span style="font-size:.688rem;color:#666;border:1px solid #ddd;border-radius:10px;padding:3px 10px;">${statusLabel(order.status)}</span>
          </div>
          <div style="font-size:.78rem;color:#666;">${names}</div>
          <div style="display:flex;justify-content:space-between;margin-top:8px;font-weight:700;font-size:.875rem;">
            <span>${money(order.total)}</span><span style="color:#999;font-size:.688rem;">订单详情 ›</span>
          </div>
        </div>`;
    }).join('');
  }

  function orderDetail(orderId) {
    const order = shopping.getOrder(orderId);
    if (!order) return;
    const box = document.getElementById('orderDetailBody');
    const rows = (order.items || []).map(it => `
      <div class="order-item-row">
        <div style="flex:1;"><div style="font-size:.813rem;font-weight:600;">${esc(it.name)} × ${it.quantity}</div></div>
        <div class="oi-price">${money(it.price * it.quantity)}</div>
      </div>`).join('');
    const canRefund = ['paid', 'shipped', 'completed'].includes(order.status);
    const canPay = order.status === 'payment_failed' || order.status === 'payment_pending';
    box.innerHTML = `
      <div class="logi-card">
        <div class="logi-latest">${statusLabel(order.status)}</div>
        <div class="logi-time">${new Date(order.updatedAt || order.createdAt).toLocaleString('zh-CN')}</div>
      </div>
      <div class="logi-card">${rows}
        <div style="display:flex;justify-content:space-between;margin-top:10px;padding-top:10px;border-top:1px solid #F2F2F4;">
          <span>合计</span><b>${money(order.total)}</b>
        </div>
      </div>
      <div style="margin:0 20px;color:#bbb;font-size:.688rem;">订单号 ${esc(order.id)}</div>
      ${canPay ? '<button onclick="window.shopLifeRetry(\'' + esc(order.id) + '\')" style="margin:16px 20px 0;width:calc(100% - 40px);padding:14px;border:0;border-radius:24px;background:#111;color:#fff;">继续支付</button>' : ''}
      ${canRefund ? '<button onclick="window.shopLifeRefund(\'' + esc(order.id) + '\')" style="margin:12px 20px 0;width:calc(100% - 40px);padding:14px;border:1px solid #111;border-radius:24px;background:#fff;color:#111;">申请退款</button>' : ''}`;
    document.getElementById('ordersView').style.display = 'none';
    document.getElementById('orderDetailView').style.display = 'block';
  }

  async function refund(orderId) {
    try {
      await shopping.refundOrder(orderId, { accountId: assets.accountId });
      toast('退款已按原支付订单退回钱包');
      orderDetail(orderId);
    } catch (error) {
      toast(error.message || '退款失败');
    }
  }

  window.shopLifeQty = changeQty;
  window.shopLifeRemove = removeItem;
  window.shopLifeRetry = retryOrder;
  window.shopLifeDetail = orderDetail;
  window.shopLifeRefund = refund;

  const originalOpenDetail = window.openDetail;
  window.openDetail = function (id) {
    currentProductId = String(id);
    if (typeof originalOpenDetail === 'function') originalOpenDetail(id);
    ensureFavoriteButton();
    renderFavorite();
  };
  window.addCart = addCurrent;
  window.openCart = openCart;
  window.checkout = checkout;
  window.doPay = pay;
  window.openOrders = openOrders;
  window.renderOrders = renderOrders;
  window.openOrderDetail = orderDetail;

  window.MaoShopLife = {
    ready: false,
    roleId: scope.roleId,
    shopping,
    assets,
    timeline,
    timelineError
  };

  seedProducts().then(() => {
    updateBadge();
    if (document.getElementById('ordersView')?.style.display === 'block') renderOrders();
    window.MaoShopLife.ready = true;
  }).catch(error => {
    console.error('[MaoShopLife] 初始化失败', error);
    toast('生活购物服务初始化失败，旧版购物功能仍可使用');
  });
})();
