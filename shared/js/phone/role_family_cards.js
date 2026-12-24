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

  // R21 puts an authenticated role action in chat before projecting it into
  // the wallet. A replay of the same action must not reset any card state.
  function recordChatInvite(input) {
    if (!input || typeof input.id !== 'string' || !input.id.startsWith('rfc_r21:') ||
        !input.roleId || !Number.isFinite(input.amount) || input.amount <= 0 ||
        input.amount > 200000 || !Number.isFinite(input.createdAt) || input.createdAt <= 0) return null;
    var cards;
    try {
      cards = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(cards)) return null;
    } catch (_) { return null; }
    var prior = cards.find(function (card) { return card && card.id === input.id; });
    if (prior) return prior.roleId === input.roleId && prior.kind === 'family' ? prior : null;
    var card = {
      id: input.id, roleId: input.roleId, roleName: String(input.roleName || '角色').slice(0, 40),
      kind: 'family', monthlyLimit: input.amount, singleLimit: input.amount,
      note: '', status: 'pending', createdAt: input.createdAt, acceptedAt: 0, history: []
    };
    cards.unshift(card);
    if (!writeAll(cards)) return null;
    try { return localStorage.getItem(KEY) === JSON.stringify(cards) ? card : null; }
    catch (_) { return null; }
  }

  // Recover only a formally linked role message already persisted in this
  // account. Never infer a financial record from a legacy display amount.
  function recordLinkedMessage(roleId, message) {
    roleId = String(roleId || '');
    if (!roleId || !message || message.role !== 'assistant' || message.type !== 'family' ||
        message.hiddenInV21 || message.recalled || message.deleted || message.mode === 'date' ||
        typeof message.actionId !== 'string' || !message.actionId || !message.familyWallet ||
        message.familyWallet.id !== 'rfc_r21:' + JSON.stringify([roleId, message.actionId])) return null;
    return recordChatInvite({
      id:message.familyWallet.id, roleId:roleId, roleName:message.senderName,
      amount:message.familyWallet.amount, createdAt:message.time
    });
  }

  // Legacy chat-detail already saved actual wallet cards before writing a
  // role_family_card reference. Resolve exact card ID, never mint from text.
  function linkedCard(roleId, message) {
    if (!roleId || !message || message.role !== 'assistant' || message.hiddenInV21 ||
        message.deleted || message.recalled || message.mode === 'date') return null;
    var id = message.type === 'role_family_card' ? message.cardId
      : (message.type === 'family' && message.familyWallet && typeof message.actionId === 'string' &&
         message.familyWallet.id === 'rfc_r21:' + JSON.stringify([String(roleId), message.actionId])
        ? message.familyWallet.id : null);
    if (typeof id !== 'string' || !id) return null;
    var card = find(id);
    return card && String(card.roleId) === String(roleId) &&
        (card.kind === 'family' || card.kind === 'intimate') ? card : null;
  }

  function update(cardId, action) {
    var cards = readAll();
    var card = cards.find(function (item) { return String(item.id) === String(cardId); });
    if (!card) return { ok: false, reason: 'missing', card: null };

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

    return writeAll(cards)
      ? { ok: true, reason: '', card: card }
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

  function consume(cardId, amount, note, appId, txnId) {
    var cards = readAll();
    var card = cards.find(function (item) { return String(item.id) === String(cardId); });
    if (!card) return { ok: false, reason: 'missing', card: null };
    if (txnId && Array.isArray(card.history)) {
      var prior = card.history.find(item => item && item.txnId === txnId);
      if (prior) return prior.appId === appId && prior.amount === amount
        ? {ok:true, card:card, record:prior} : {ok:false, reason:'conflict'};
    }
    if (!canUse(card, amount)) return { ok: false, reason: 'limit', card: card };
    if (!Array.isArray(card.history)) card.history = [];
    var row = {
      amount: Math.round(Number(amount) * 100) / 100,
      note: String(note || '').slice(0, 180),
      appId: String(appId || 'shop'),
      time: Date.now()
    };
    if (txnId) row.txnId = txnId;
    card.history.push(row);
    while (card.history.length > 80) card.history.shift();
    card.lastUsedAt = row.time;
    return writeAll(cards) && (!txnId || localStorage.getItem(KEY) === JSON.stringify(cards)) ? { ok: true, reason: '', card: card, record: row }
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
    recordChatInvite: recordChatInvite,
    recordLinkedMessage: recordLinkedMessage,
    linkedCard: linkedCard,
    update: update,
    applyRoleChange: applyRoleChange,
    consume: consume
  };
})(window);
