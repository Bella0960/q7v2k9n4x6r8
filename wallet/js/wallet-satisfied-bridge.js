/* MAOMAO × 钱包满意版桥接层。
 * 视觉与交互母版保持原样；余额和流水只信任 WalletLedger + workData。
 * 银行卡外观偏好等非账务状态单独保存，不形成第二套财务账本。
 */
(function () {
  'use strict';

  var LEDGER_LOCK = 'maomao-wallet-workData-v1';
  var UI_PREFS_KEY = 'mao_wallet_ios_ui_v1';
  var txnIds = { charge: null, withdraw: null, quickSpend: null, quickIncome: null };
  var submitting = false;

  function system() { return window.walletSystem; }

  function safeText(value, fallback) {
    var text = String(value == null ? '' : value).trim();
    return text || fallback;
  }

  function formatTime(ts) {
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function categoryLabel(row) {
    var category = String(row.category || row.kind || '');
    var map = {
      charge: '充值',
      recharge: '充值',
      withdraw: '提现',
      spend: '消费',
      refund: '退款',
      redpacket: '红包',
      transfer: '转账',
      close_pay: '亲密付',
      family_card: '亲属卡'
    };
    if (map[category]) return map[category];
    if (category && /[\u4e00-\u9fa5]/.test(category)) return category;
    return safeText(row.title, '交易');
  }

  function readUiPrefs() {
    try {
      var raw = localStorage.getItem(UI_PREFS_KEY);
      var prefs = raw ? JSON.parse(raw) : {};
      return prefs && typeof prefs === 'object' ? prefs : {};
    } catch (_) {
      return {};
    }
  }

  function persistUiPrefs() {
    var w = system();
    if (!w || !w.state) return;
    try {
      localStorage.setItem(UI_PREFS_KEY, JSON.stringify({
        cards: Array.isArray(w.state.cards) ? w.state.cards : [],
        isHidden: !!w.state.isHidden,
        quickType: w.state.quickType === 'income' ? 'income' : 'expense',
        billFilter: ['all', 'income', 'expense'].indexOf(w.state.billFilter) >= 0 ? w.state.billFilter : 'all'
      }));
    } catch (_) {}
  }

  function applyUiPrefs() {
    var w = system();
    var prefs = readUiPrefs();
    if (!w || !w.state) return;
    if (Array.isArray(prefs.cards)) w.state.cards = prefs.cards;
    if (typeof prefs.isHidden === 'boolean') w.state.isHidden = prefs.isHidden;
    if (prefs.quickType) w.state.quickType = prefs.quickType;
    if (prefs.billFilter) w.state.billFilter = prefs.billFilter;
  }

  function mapHistory(history) {
    if (!Array.isArray(history)) return [];
    return history.filter(function (row) {
      return row && isFinite(Number(row.amount)) && Number(row.amount) !== 0;
    }).map(function (row, index) {
      var amount = Math.abs(Number(row.amount));
      var income = row.type === 'income' || row.type === '收入' ||
        (!(row.type === 'expense' || row.type === '支出') && Number(row.amount) > 0);
      var ts = Number(row.time);
      var title = safeText(row.title, categoryLabel(row));
      return {
        id: String(row.transactionId || row.paymentId || row.id || ('row-' + index + '-' + ts)),
        timestamp: isFinite(ts) ? ts : null,
        time: isFinite(ts) ? formatTime(ts) : safeText(row.time, ''),
        type: categoryLabel(row),
        target: title,
        note: safeText(row.note, ''),
        amount: income ? amount : -amount
      };
    });
  }

  function readWallet() {
    if (!window.WalletLedger || typeof window.WalletLedger.read !== 'function') {
      throw new Error('ledger-unavailable');
    }
    var wallet = window.WalletLedger.read(localStorage);
    if (!wallet) throw new Error('wallet-unreadable');
    return wallet;
  }

  function hydrate() {
    var w = system();
    if (!w) return false;
    try {
      applyUiPrefs();
      var wallet = readWallet();
      w.state.balance = Number(wallet.balance) || 0;
      w.state.bills = mapHistory(wallet.history);
      if (typeof w.syncAll === 'function') w.syncAll();
      if (document.getElementById('bill-detail-page')?.classList.contains('active') &&
          typeof w.renderBillList === 'function') {
        w.renderBillList();
      }
      return true;
    } catch (error) {
      if (typeof w.showToast === 'function') {
        w.showToast('钱包账本暂不可用，请不要重复提交');
      }
      return false;
    }
  }

  function monthStats() {
    var now = new Date();
    var month = now.getMonth();
    var year = now.getFullYear();
    var expense = 0;
    var income = 0;
    (system()?.state?.bills || []).forEach(function (bill) {
      var d = bill.timestamp ? new Date(bill.timestamp) : new Date(bill.time);
      if (isNaN(d.getTime()) || d.getMonth() !== month || d.getFullYear() !== year) return;
      if (bill.amount < 0) expense += Math.abs(bill.amount);
      else income += bill.amount;
    });
    return { expense: expense, income: income };
  }

  function billIcon(type) {
    var text = String(type || '');
    if (text.indexOf('充值') >= 0) return '💰';
    if (text.indexOf('提现') >= 0) return '🏧';
    if (text.indexOf('红包') >= 0) return '🧧';
    if (text.indexOf('转账') >= 0) return '💸';
    if (text.indexOf('退款') >= 0) return '↩️';
    if (text.indexOf('亲密付') >= 0) return '💳';
    return text.indexOf('收入') >= 0 ? '＋' : '−';
  }

  function renderBillList() {
    var w = system();
    var list = document.getElementById('bill-list');
    if (!w || !list) return;
    var filter = w.state.billFilter || 'all';
    var bills = (w.state.bills || []).filter(function (bill) {
      if (filter === 'income') return bill.amount > 0;
      if (filter === 'expense') return bill.amount < 0;
      return true;
    });
    list.textContent = '';

    if (!bills.length) {
      var empty = document.createElement('div');
      empty.style.cssText = 'text-align:center;color:#c7c7cc;padding:40px;';
      empty.textContent = '暂无交易记录';
      list.appendChild(empty);
      return;
    }

    bills.forEach(function (bill) {
      var income = bill.amount > 0;
      var item = document.createElement('div');
      item.className = 'bill-item';

      var iconBox = document.createElement('div');
      iconBox.className = 'bill-icon-box';
      iconBox.style.background = income ? '#e8f5e9' : '#fff0f0';
      iconBox.textContent = billIcon(bill.type);

      var info = document.createElement('div');
      info.className = 'bill-info';
      var name = document.createElement('div');
      name.className = 'bill-name';
      name.textContent = bill.target || bill.type || '交易';
      var time = document.createElement('div');
      time.className = 'bill-time';
      time.textContent = bill.time || '';
      info.appendChild(name);
      if (bill.note && bill.note !== bill.target) {
        var note = document.createElement('div');
        note.className = 'bill-time';
        note.textContent = bill.note;
        info.appendChild(note);
      }
      info.appendChild(time);

      var amount = document.createElement('div');
      amount.className = 'bill-amount ' + (income ? 'plus' : 'minus');
      amount.textContent = (income ? '+' : '') + Math.abs(bill.amount).toFixed(2);

      item.appendChild(iconBox);
      item.appendChild(info);
      item.appendChild(amount);
      list.appendChild(item);
    });
  }

  function makeTxn(kind, amount, title, category, note) {
    if (!window.WalletLedger || typeof window.WalletLedger.transactUnderLock !== 'function') {
      return Promise.resolve({ ok: false, code: 'ledger-unavailable' });
    }
    var active = window.WalletLedger.captureSession ? window.WalletLedger.captureSession() : function () { return true; };
    return Promise.resolve().then(function () {
      if (!navigator.locks || typeof navigator.locks.request !== 'function') {
        return { ok: false, code: 'no-lock' };
      }
      return navigator.locks.request(LEDGER_LOCK, { mode: 'exclusive' }, function () {
        if (!active()) return { ok: false, code: 'account-changed' };
        return window.WalletLedger.transactUnderLock(localStorage, {
          id: txnIds[kind],
          kind: kind === 'quickIncome' ? 'refund' : (kind === 'quickSpend' ? 'spend' : kind),
          amount: amount,
          now: Date.now(),
          category: category,
          title: title,
          note: note || ''
        });
      });
    });
  }

  function errorText(code, fallback) {
    if (code === 'insufficient-balance') return '余额不足';
    if (code === 'no-lock') return '当前浏览器无法安全锁定钱包，操作未执行';
    if (code === 'account-changed') return '账号状态已变化，请刷新后重试';
    if (code === 'invalid-transaction') return '金额无效';
    return fallback || '保存失败，请核对钱包记录后重试';
  }

  function setBusy(button, busy) {
    submitting = busy;
    if (button) button.disabled = busy;
  }

  function amountFromInput(inputId) {
    var input = document.getElementById(inputId);
    var raw = input ? String(input.value || '').trim() : '';
    var amount = Number(raw);
    if (!raw || !isFinite(amount) || amount <= 0) return null;
    return Math.round(amount * 100) / 100;
  }

  function runAmountAction(options) {
    if (submitting) return;
    var w = system();
    var amount = amountFromInput(options.inputId);
    if (amount === null) {
      w.showToast('请输入有效金额');
      return;
    }
    if (!txnIds[options.idKey]) {
      txnIds[options.idKey] = options.kind + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
    }
    var button = document.querySelector(options.confirmSelector);
    setBusy(button, true);
    makeTxn(options.kind, amount, options.title, options.category)
      .then(function (result) {
        if (!result || result.ok !== true) {
          w.showToast(errorText(result && result.code));
          return;
        }
        txnIds[options.idKey] = null;
        hydrate();
        if (typeof options.close === 'function') options.close();
        w.showToast(options.success(amount));
      })
      .catch(function () {
        w.showToast('钱包操作未完成，请检查交易记录后重试');
      })
      .finally(function () { setBusy(button, false); });
  }

  function safeGoHome() {
    var referrer = document.referrer;
    var canBack = false;
    try {
      if (referrer) {
        var ref = new URL(referrer);
        canBack = ref.origin === location.origin && ref.pathname !== location.pathname;
      }
    } catch (_) { canBack = false; }
    if (canBack && history.length > 1) history.back();
    else location.href = '../index.html';
  }

  function bindQuickType() {
    var toggle = document.getElementById('quick-type-toggle');
    if (!toggle || toggle.dataset.maoBound === '1') return;
    toggle.dataset.maoBound = '1';
    toggle.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-type]');
      var w = system();
      if (!button || !w) return;
      w.state.quickType = button.dataset.type;
      toggle.querySelectorAll('button').forEach(function (item) {
        item.classList.toggle('active', item === button);
      });
      persistUiPrefs();
    });
  }

  function bindAdvancedLinks() {
    var closePay = document.getElementById('maoClosePay');
    var family = document.getElementById('maoFamilyCards');
    if (closePay) closePay.addEventListener('click', function () {
      if (window.MaoRoleLinks) window.MaoRoleLinks.go('close-pay.html');
      else location.href = 'close-pay.html';
    });
    if (family) family.addEventListener('click', function () {
      if (window.MaoRoleLinks) window.MaoRoleLinks.go('family-cards.html');
      else location.href = 'family-cards.html';
    });
    try {
      if (window.RoleFamilyCards) {
        var cards = window.RoleFamilyCards.readAll() || [];
        var active = cards.filter(function (card) { return card.status === 'active'; }).length;
        var pending = cards.filter(function (card) { return card.status === 'pending'; }).length;
        var summary = document.getElementById('maoFamilySummary');
        if (summary && (active || pending)) {
          summary.textContent = active + ' 张可用 · ' + pending + ' 张待领取';
        }
      }
    } catch (_) {}
  }

  function install() {
    var w = system();
    if (!w || w.__maoLedgerBridge) return;
    w.__maoLedgerBridge = true;

    var originalInit = w.init;
    var baseOpenRecharge = w.openRecharge;
    var baseOpenWithdraw = w.openWithdraw;
    w.init = function () {
      var result = !window.MaoWalletScope?.scoped && originalInit ? originalInit.apply(this, arguments) : undefined;
      hydrate();
      return result;
    };
    w.save = persistUiPrefs;
    w.getMonthStats = monthStats;
    w.renderBillList = renderBillList;
    w.close = safeGoHome;

    w.openRecharge = function () {
      txnIds.charge = null;
      if (baseOpenRecharge) baseOpenRecharge.call(w);
    };
    w.openWithdraw = function () {
      txnIds.withdraw = null;
      if (baseOpenWithdraw) baseOpenWithdraw.call(w);
    };
    w.confirmRecharge = function () {
      runAmountAction({
        idKey: 'charge', kind: 'charge', inputId: 'recharge-amount',
        confirmSelector: '.recharge-confirm', title: '充值', category: 'charge',
        close: function () { w.closeRechargeModal(); },
        success: function (amount) { return '已充值 ¥' + amount.toFixed(2); }
      });
    };
    w.confirmWithdraw = function () {
      runAmountAction({
        idKey: 'withdraw', kind: 'withdraw', inputId: 'withdraw-amount',
        confirmSelector: '.withdraw-confirm', title: '提现', category: 'withdraw',
        close: function () { w.closeWithdrawModal(); },
        success: function (amount) { return '已提现 ¥' + amount.toFixed(2); }
      });
    };
    w.confirmQuickAdd = function () {
      if (submitting) return;
      var amount = amountFromInput('quick-amount');
      var noteInput = document.getElementById('quick-note');
      var note = noteInput ? noteInput.value.trim() : '';
      var type = w.state.quickType === 'income' ? 'quickIncome' : 'quickSpend';
      if (amount === null) {
        w.showToast('请输入有效金额');
        return;
      }
      var title = note || (type === 'quickIncome' ? '自定义收入' : '自定义支出');
      if (!txnIds[type]) {
        txnIds[type] = type + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
      }
      setBusy(document.querySelector('#quick-add-sheet .btn-confirm'), true);
      makeTxn(type, amount, title, type === 'quickSpend' ? 'spend' : 'refund', note)
        .then(function (result) {
          if (!result || result.ok !== true) {
            w.showToast(errorText(result && result.code));
            return;
          }
          txnIds[type] = null;
          hydrate();
          w.closeQuickAdd();
          var amountEl = document.getElementById('quick-amount');
          if (amountEl) amountEl.value = '';
          if (noteInput) noteInput.value = '';
          w.showToast(type === 'quickIncome' ? ('到账 +' + amount.toFixed(2)) : ('已支出 ¥' + amount.toFixed(2)));
        })
        .catch(function () { w.showToast('记账未完成，请稍后重试'); })
        .finally(function () { setBusy(document.querySelector('#quick-add-sheet .btn-confirm'), false); });
    };

    bindQuickType();
    bindAdvancedLinks();
    hydrate();
    window.addEventListener('pageshow', hydrate);
  }

  if (window.walletSystem) {
    install();
  } else {
    window.addEventListener('DOMContentLoaded', install);
  }
})();
