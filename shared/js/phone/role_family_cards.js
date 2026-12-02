/* RoleFamilyCards — simulated role-issued family cards for MAOMAO.
 * These are virtual in-app benefits only; no real payment provider is contacted.
 */
(function (global) {
  'use strict';

  var KEY = 'maomao_role_family_cards_v1';

  function readAll() {
    try {
      var value = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(value) ? value.filter(function (item) {
        return item && typeof item === 'object' && item.id;
      }) : [];
    } catch (e) { return []; }
  }

  function writeAll(cards) {
    try {
      localStorage.setItem(KEY, JSON.stringify(Array.isArray(cards) ? cards : []));
      return true;
    } catch (e) { return false; }
  }

  function monthKey(timestamp) {
    var date = new Date(timestamp || Date.now());
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  }

  function usedThisMonth(card, now) {
    now = now || Date.now();
    var currentMonth = monthKey(now);
    if (Array.isArray(card && card.history)) {
      return Math.round(card.history.reduce(function (sum, item) {
        if (!item) return sum;
        var time = Number(item.time) || 0;
        if (time && monthKey(time) === currentMonth) {
          return sum + Math.max(0, Number(item.amount) || 0);
        }
        return sum;
      }, 0) * 100) / 100;
    }
    return card && card.monthKey === currentMonth
      ? Math.max(0, Number(card.used) || 0) : 0;
  }

  // R43：状态转换的目标状态，用于区分「真实转换」与「同一操作的通知重试」。
  var ACTION_TARGET = {
    accept: 'active',
    reject: 'rejected',
    pause: 'paused',
    resume: 'active'
  };

  // R43：operationId 不依赖 Date.now() 单独作为唯一性依据。
  // 每张卡有独立递增序号 + 随机后缀，保证同毫秒的多次真实转换也互不相同。
  function newOperationId(card, action) {
    var seq = (Number(card.operationSeq) || 0) + 1;
    var rand = Math.random().toString(36).slice(2, 10);
    return 'op_' + String(card.id) + '_' + String(action) + '_' + seq.toString(36) + '_' + rand;
  }

  function find(cardId) {
    var id = String(cardId || '');
    return readAll().find(function (card) { return String(card.id) === id; }) || null;
  }

  function findForRole(roleId) {
    var id = String(roleId || '');
    return readAll().filter(function (card) {
      return String(card.roleId || '') === id;
    });
  }

  function canUse(card, amount) {
    amount = Number(amount);
    if (!card || card.status !== 'active' || !isFinite(amount) || amount <= 0) return false;
    var monthly = Number(card.monthlyLimit);
    var single = Number(card.singleLimit);
    if (!isFinite(monthly) || monthly <= 0 || !isFinite(single) || single <= 0) return false;
    if (amount > single + 0.000001) return false;
    return usedThisMonth(card) + amount <= monthly + 0.000001;
  }

  function createInvite(input) {
    input = input || {};
    var monthlyLimit = Math.round((Number(input.monthlyLimit) || 0) * 100) / 100;
    var singleLimit = Math.round((Number(input.singleLimit) || 0) * 100) / 100;
    if (!input.roleId || monthlyLimit <= 0 || singleLimit <= 0) return null;

    var cards = readAll();
    var stamp = Date.now();
    var id = 'rfc_' + stamp.toString(36) + '_' + Math.random().toString(36).slice(2, 9);
    var card = {
      id: id,
      roleId: String(input.roleId),
      roleName: String(input.roleName || '角色').slice(0, 40),
      kind: input.kind === 'intimate' ? 'intimate' : 'family',
      monthlyLimit: monthlyLimit,
      singleLimit: Math.min(singleLimit, monthlyLimit),
      note: String(input.note || '').slice(0, 160),
      status: 'pending',
      createdAt: stamp,
      acceptedAt: 0,
      history: []
    };
    cards.unshift(card);
    if (cards.length > 40) {
      while (cards.length > 40) {
        var removeIndex = -1;
        for (var ri = cards.length - 1; ri >= 0; ri--) {
          if (['rejected', 'revoked'].indexOf(cards[ri].status) !== -1) { removeIndex = ri; break; }
        }
        if (removeIndex < 0) removeIndex = cards.length - 1;
        cards.splice(removeIndex, 1);
      }
    }
    if (!writeAll(cards)) return null;
    return card;
  }

  // R44：待补发通知队列。R43 的单条 pendingNotice 会丢失通知：
  // pause 失败未补发就 resume 成功时会清空， resume 失败时会覆盖。
  // 队列按 mid 幂等入队；补发逐条进行，只有成功项才出队。
  var PENDING_KEY = 'pendingNotices';

  function normalizeNotice(item) {
    if (!item || typeof item !== 'object') return null;
    var mid = String(item.mid || '');
    if (!mid) return null;
    return {
      mid: mid,
      operationId: String(item.operationId || ''),
      action: String(item.action || ''),
      message: String(item.message || ''),
      status: String(item.status || ''),
      time: Number(item.time) || 0
    };
  }

  // 读取队列时把旧单条 pendingNotice 无损迁入（不丢 mid/message）。
  // 纯读取不写存储；迁移在 enqueue/remove 的真实写入时落盘。
  function readPendingNotices(card) {
    if (!card) return [];
    var list = Array.isArray(card[PENDING_KEY]) ? card[PENDING_KEY].map(normalizeNotice).filter(Boolean) : [];
    var seen = Object.create(null);
    list.forEach(function (item) { seen[item.mid] = true; });
    var legacy = normalizeNotice(card.pendingNotice);
    if (legacy && !seen[legacy.mid]) {
      list.push(legacy);
      seen[legacy.mid] = true;
    }
    return list;
  }

  function enqueuePendingNotice(cardId, notice) {
    var item = normalizeNotice(notice);
    if (!item) return false;
    var cards = readAll();
    var card = cards.find(function (entry) { return String(entry.id) === String(cardId); });
    if (!card) return false;
    var list = readPendingNotices(card);
    var exists = list.some(function (entry) { return entry.mid === item.mid; });
    if (!exists) list.push(item);
    card[PENDING_KEY] = list;
    // 兼容旧字段：迁移完成后清除单条槽位，避免双重读取。
    if (card.pendingNotice) delete card.pendingNotice;
    return writeAll(cards);
  }

  function removePendingNotice(cardId, mid) {
    var target = String(mid || '');
    if (!target) return false;
    var cards = readAll();
    var card = cards.find(function (entry) { return String(entry.id) === String(cardId); });
    if (!card) return false;
    var list = readPendingNotices(card).filter(function (entry) { return entry.mid !== target; });
    card[PENDING_KEY] = list;
    if (card.pendingNotice) delete card.pendingNotice;
    return writeAll(cards);
  }

  // R43 兼容别名：旧调用若仍传单条对象，按 mid 入队；传 null 不再清空整队。
  function setPendingNotice(cardId, notice) {
    if (!notice) return true;
    return enqueuePendingNotice(cardId, notice);
  }

  function update(cardId, action) {
    var cards = readAll();
    var card = cards.find(function (item) { return String(item.id) === String(cardId); });
    if (!card) return { ok: false, reason: 'missing', card: null };

    // R43：同一操作重试（卡片已处于目标状态）——复用已持久化的 operationId，
    // 不再执行状态转换、不生成新 ID。旧卡片无该字段时以空串返回，调用方据此
    // 走「无可复用通知」分支，不会误造新 mid。
    if (card.status === ACTION_TARGET[action] && card.operationId) {
      return { ok: true, reason: 'retry', card: card, operationId: String(card.operationId), retried: true };
    }

    if (action === 'accept' && card.status === 'pending') {
      card.status = 'active';
      card.acceptedAt = Date.now();
    } else if (action === 'reject' && card.status === 'pending') {
      card.status = 'rejected';
      card.rejectedAt = Date.now();
    } else if (action === 'pause' && card.status === 'active') {
      card.status = 'paused';
      card.pausedAt = Date.now();
    } else if (action === 'resume' && card.status === 'paused') {
      card.status = 'active';
      card.resumedAt = Date.now();
    } else {
      return { ok: false, reason: 'invalid-state', card: card };
    }

    // R43：真实转换成功时生成并持久化独立 operationId。
    var operationId = newOperationId(card, action);
    card.operationId = operationId;
    card.operationSeq = (Number(card.operationSeq) || 0) + 1;

    return writeAll(cards)
      ? { ok: true, reason: '', card: card, operationId: operationId, retried: false }
      : { ok: false, reason: 'storage', card: card };
  }

  function applyRoleChange(roleId, change) {
    change = change || {};
    var cards = readAll();
    var matches = cards.filter(function (card) {
      return String(card.roleId || '') === String(roleId || '') &&
        (card.status === 'active' || card.status === 'pending' || card.status === 'paused');
    });
    matches.sort(function (a, b) { return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0); });
    var card = matches[0];
    if (!card) return { ok: false, reason: 'missing', card: null };

    if (change.action === 'revoke') {
      card.status = 'revoked';
      card.revokedAt = Date.now();
    } else if (change.action === 'adjust') {
      var monthly = Number(change.monthlyLimit);
      var single = Number(change.singleLimit);
      if (!isFinite(monthly) || monthly <= 0 || !isFinite(single) || single <= 0) {
        return { ok: false, reason: 'invalid-limit', card: card };
      }
      card.monthlyLimit = Math.round(monthly * 100) / 100;
      card.singleLimit = Math.round(Math.min(single, monthly) * 100) / 100;
      if (change.note) card.note = String(change.note).slice(0, 160);
      card.adjustedAt = Date.now();
    } else {
      return { ok: false, reason: 'invalid-action', card: card };
    }

    return writeAll(cards)
      ? { ok: true, reason: '', card: card }
      : { ok: false, reason: 'storage', card: card };
  }

  function consume(cardId, amount, note, appId) {
    var cards = readAll();
    var card = cards.find(function (item) { return String(item.id) === String(cardId); });
    if (!card) return { ok: false, reason: 'missing', card: null };
    if (!canUse(card, amount)) return { ok: false, reason: 'limit', card: card };
    if (!Array.isArray(card.history)) card.history = [];
    var row = {
      amount: Math.round(Number(amount) * 100) / 100,
      note: String(note || '').slice(0, 180),
      appId: String(appId || 'shop'),
      time: Date.now()
    };
    card.history.push(row);
    while (card.history.length > 80) card.history.shift();
    card.lastUsedAt = row.time;
    return writeAll(cards) ? { ok: true, reason: '', card: card, record: row }
      : { ok: false, reason: 'storage', card: card };
  }

  global.RoleFamilyCards = {
    key: KEY,
    readAll: readAll,
    writeAll: writeAll,
    monthKey: monthKey,
    usedThisMonth: usedThisMonth,
    find: find,
    findForRole: findForRole,
    canUse: canUse,
    createInvite: createInvite,
    update: update,
    readPendingNotices: readPendingNotices,
    enqueuePendingNotice: enqueuePendingNotice,
    removePendingNotice: removePendingNotice,
    setPendingNotice: setPendingNotice,
    applyRoleChange: applyRoleChange,
    consume: consume
  };
})(window);
