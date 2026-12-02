/**
 * B02-03 R40：钱包三入口聊天通知的两项缺陷回归
 *
 * 覆盖总控确认的两个真实缺陷：
 *   1. ChatHistoryAtomic 缺失或返回 LOCK_UNAVAILABLE 时，原先会退回
 *      「读整份历史→追加→覆盖整份」的无锁路径，覆盖并发写入。
 *      现在必须 fail-closed，且不伪报通知已保存。
 *   2. 亲属卡通知 mid 只用 cardId+action，pause→resume→pause 的第二次
 *      pause 与第一次同 ID，被幂等去重丢弃。现在必须带每次状态转换的
 *      唯一标识：同一状态重试同 ID，不同时间的再次转换不同 ID。
 *
 * 实现方式：切片执行三个页面里的真实函数源码（不是复制一份逻辑），
 * 与 tests/role-worldbook-bindings.test.mjs 的既有做法一致。
 *
 * 运行：node --test tests/wallet-chat-notice.r40.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(resolve(root, rel), 'utf8');

/** 从源码里按花括号配对提取具名函数 */
function extractFunction(source, name) {
  let start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, `missing function ${name}`);
  // 保留前置 async：漏掉它会把 async 函数提取成普通函数，await 直接语法错误
  if (source.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
  let i = source.indexOf('{', start);
  let depth = 0;
  let end = -1;
  for (; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) { end = i + 1; break; }
    }
  }
  assert.ok(end > start, `unterminated function ${name}`);
  return source.slice(start, end);
}

/** 在沙箱里执行页面函数，注入依赖 */
function buildCallable(fnSource, deps, callArgs) {
  const names = Object.keys(deps);
  // 注意：new Function 的 arguments 会包含依赖参数，必须显式使用 callArgs
  const body = `return (${fnSource}).apply(null, callArgs);`;
  const factory = new Function(...names, 'callArgs', body);
  return (...args) => factory(...names.map(n => deps[n]), args);
}

const atomicOk = {
  appendManyIf: async () => ({ ok: true, meta: {} })
};
const atomicLockUnavailable = {
  appendManyIf: async () => ({ ok: false, error: { code: 'LOCK_UNAVAILABLE' } })
};
const atomicCorrupt = {
  appendManyIf: async () => ({ ok: false, error: { code: 'CORRUPT_HISTORY' } })
};

/* ================= 一、无锁覆盖回退必须被移除 ================= */

test('R40-W1 三个入口不再有「读整份→覆盖整份」的 legacy 回退函数', () => {
  for (const rel of ['wallet/shop.html', 'wallet/takeout.html', 'wallet/family-cards.html']) {
    const src = read(rel);
    assert.ok(!/function\s+append\w*Legacy\s*\(/.test(src),
      `${rel} 仍定义 legacy 覆盖函数`);
    assert.ok(!/Legacy\s*\(/.test(src), `${rel} 仍有 legacy 调用`);
  }
});

test('R40-W2 atomic 引擎缺失时 fail-closed，不写历史', async () => {
  const cases = [
    ['wallet/shop.html', 'appendChatHistoryMessage', 'role_a'],
    ['wallet/takeout.html', 'appendChatHistoryMessage', 'role_a'],
    ['wallet/family-cards.html', 'appendRoleNotice', { roleId: 'role_a' }]
  ];
  for (const [rel, fnName, firstArg] of cases) {
    const src = read(rel);
    const fn = extractFunction(src, fnName);
    let touched = 0;
    let legacyCalled = 0;
    const deps = {
      window: {}, console: { error() {} },
      localStorage: {
        getItem: () => { touched += 1; return null; },
        setItem: () => { touched += 1; },
        removeItem: () => { touched += 1; }
      }
    };
    deps.appendChatHistoryMessageLegacy = () => { legacyCalled += 1; return true; };
    deps.appendRoleNoticeLegacy = () => { legacyCalled += 1; return true; };
    const call = buildCallable(fn, deps);
    const result = await call(firstArg, { text: 'hi', time: 1 }, 'mid_1');
    assert.equal(result, false, `${rel} 引擎缺失时必须返回失败`);
    assert.equal(legacyCalled, 0, `${rel} 引擎缺失时不得调用无锁覆盖回退`);
    assert.equal(touched, 0, `${rel} 引擎缺失时不得读取或覆盖历史存储`);
  }
});

test('R40-W3 LOCK_UNAVAILABLE 时 fail-closed，不退回无锁覆盖', async () => {
  const cases = [
    ['wallet/shop.html', 'appendChatHistoryMessage', 'role_a'],
    ['wallet/takeout.html', 'appendChatHistoryMessage', 'role_a'],
    ['wallet/family-cards.html', 'appendRoleNotice', { roleId: 'role_a' }]
  ];
  for (const [rel, fnName, firstArg] of cases) {
    const src = read(rel);
    const fn = extractFunction(src, fnName);
    let touched = 0;
    let legacyCalled = 0;
    const deps = {
      window: { ChatHistoryAtomic: atomicLockUnavailable },
      console: { error() {} },
      localStorage: {
        getItem: () => { touched += 1; return null; },
        setItem: () => { touched += 1; },
        removeItem: () => { touched += 1; }
      }
    };
    // 原版会调用这个无锁覆盖函数；桩让它可观测而不是抛 ReferenceError 被吞掉
    deps.appendChatHistoryMessageLegacy = () => { legacyCalled += 1; return true; };
    deps.appendRoleNoticeLegacy = () => { legacyCalled += 1; return true; };
    const call = buildCallable(fn, deps);
    const result = await call(firstArg, { text: 'hi', time: 1 }, 'mid_1');
    assert.equal(result, false, `${rel} 锁不可用时必须返回失败，不能伪报已保存`);
    assert.equal(legacyCalled, 0, `${rel} 锁不可用时不得调用无锁覆盖回退`);
    assert.equal(touched, 0, `${rel} 锁不可用时不得读取或覆盖历史存储`);
  }
});

test('R40-W4 其它错误码同样 fail-closed', async () => {
  const src = read('wallet/family-cards.html');
  const fn = extractFunction(src, 'appendRoleNotice');
  const call = buildCallable(fn, {
    window: { ChatHistoryAtomic: atomicCorrupt },
    console: { error() {} }
  });
  const result = await call({ roleId: 'role_a' }, { text: 'hi', time: 1 }, 'mid_1');
  assert.equal(result, false);
});

test('R40-W5 原子写入成功时返回 true 且把 mid 带进消息', async () => {
  let captured = null;
  const atomic = {
    appendManyIf: async (roleId, list) => { captured = { roleId, list }; return { ok: true, meta: {} }; }
  };
  const src = read('wallet/family-cards.html');
  const fn = extractFunction(src, 'appendRoleNotice');
  const call = buildCallable(fn, { window: { ChatHistoryAtomic: atomic }, console: { error() {} } });
  const ok = await call({ roleId: 'role_a' }, { text: 'hi', time: 1 }, 'mid_abc');
  assert.equal(ok, true);
  assert.equal(captured.roleId, 'role_a');
  assert.equal(captured.list.length, 1);
  assert.equal(captured.list[0].mid, 'mid_abc');
});

/* ================= 二、亲属卡 mid 必须区分每次真实状态转换（R43 operationId 契约） ================= */
function loadRoleFamilyCards() {
  const src = read('shared/js/phone/role_family_cards.js');
  const store = new Map();
  const sandbox = {
    window: {}, Date, Math, JSON, console,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return { api: sandbox.window.RoleFamilyCards, store };
}
function seedActiveCard(api, id) {
  const card = api.createInvite({ roleId: 'role_' + id, monthlyLimit: 100, singleLimit: 50 });
  card.status = 'active';
  api.writeAll([card]);
  return card;
}
function noticeMid(cardId, operationId) {
  return 'family_card_' + String(cardId) + '_' + String(operationId);
}

test('R43-M1 pause→resume→pause 三次真实转换得到三个不同 operationId/mid', () => {
  const { api } = loadRoleFamilyCards();
  const card = seedActiveCard(api, 'c1');
  const ids = [];
  for (const action of ['pause', 'resume', 'pause']) {
    const result = api.update(card.id, action);
    assert.equal(result.ok, true, action + ' 应成功');
    assert.equal(result.retried, false, action + ' 应为真实转换');
    assert.ok(result.operationId, action + ' 应返回 operationId');
    ids.push(result.operationId);
  }
  const mids = ids.map(op => noticeMid(card.id, op));
  assert.equal(new Set(ids).size, 3, '三次真实转换 operationId 必须互不相同');
  assert.equal(new Set(mids).size, 3, '三条消息 mid 必须互不相同');
  assert.equal(api.find(card.id).operationId, ids[2], '最后一次 operationId 必须持久化在卡片上');
});

test('R43-M2 同一状态转换重试复用原 operationId，且不二次改状态', () => {
  const { api } = loadRoleFamilyCards();
  const card = seedActiveCard(api, 'c1');
  const first = api.update(card.id, 'pause');
  const retry = api.update(card.id, 'pause');
  assert.equal(retry.ok, true);
  assert.equal(retry.retried, true, '重复操作应识别为重试，不是新转换');
  assert.equal(retry.operationId, first.operationId, '重试必须复用原 operationId');
  assert.equal(noticeMid(card.id, retry.operationId), noticeMid(card.id, first.operationId),
    '重试 mid 必须相同（幂等去重，聊天历史只保留一条）');
  assert.equal(api.find(card.id).status, 'paused', '重试不得改变卡片状态');
  assert.equal(api.find(card.id).operationSeq, 1, '重试不得递增 operationSeq');
});

test('R43-M3 不同卡片的同一操作互不冲突', () => {
  const { api } = loadRoleFamilyCards();
  const a = seedActiveCard(api, 'c1');
  const b = seedActiveCard(api, 'c2');
  const ra = api.update(a.id, 'pause');
  const rb = api.update(b.id, 'pause');
  assert.notEqual(ra.operationId, rb.operationId);
  assert.notEqual(noticeMid(a.id, ra.operationId), noticeMid(b.id, rb.operationId));
});

test('R43-M4 兼容旧卡片：无 operationId 字段仍可读可操作，重试不造新 mid', () => {
  const { api } = loadRoleFamilyCards();
  const legacy = { id: 'legacy_1', roleId: 'role_a', status: 'active', monthlyLimit: 100, singleLimit: 50, history: [] };
  api.writeAll([legacy]);
  const card = api.find('legacy_1');
  assert.equal(card.status, 'active');
  const changed = api.update('legacy_1', 'pause');
  assert.equal(changed.ok, true, '旧卡片仍可执行真实转换');
  assert.ok(changed.operationId, '旧卡片转换后应有 operationId');
  assert.equal(api.find('legacy_1').status, 'paused');
  // 另一张尚未转换的旧卡片，重复其当前状态不得生成 operationId
  api.writeAll([{ id: 'legacy_2', roleId: 'role_b', status: 'paused', monthlyLimit: 100, singleLimit: 50, history: [] }]);
  const retryLegacy = api.update('legacy_2', 'pause');
  assert.equal(retryLegacy.ok, false, '旧卡片重复当前状态应安全失败（状态机拒绝），不伪造成功');
  assert.equal(retryLegacy.operationId, undefined, '旧卡片重试无 operationId 时不得伪造 mid');
  assert.equal(api.find('legacy_2').operationId, undefined, '旧卡片重试不得凭空写入 operationId');
});

test('R44-M5 待补发队列：按 mid 幂等、逐条出队、成功项才删除', () => {
  const { api } = loadRoleFamilyCards();
  const card = seedActiveCard(api, 'c1');
  const a = { mid: 'm_a', operationId: 'op_a', action: 'pause', message: '暂停' };
  const b = { mid: 'm_b', operationId: 'op_b', action: 'resume', message: '恢复' };
  assert.equal(api.enqueuePendingNotice(card.id, a), true);
  assert.equal(api.enqueuePendingNotice(card.id, a), true, '相同 mid 重复入队幂等');
  assert.equal(api.enqueuePendingNotice(card.id, b), true);
  assert.equal(api.readPendingNotices(api.find(card.id)).length, 2, '两条通知独立保留');
  assert.equal(api.removePendingNotice(card.id, 'm_a'), true);
  const rest = api.readPendingNotices(api.find(card.id));
  assert.equal(rest.length, 1);
  assert.equal(rest[0].mid, 'm_b', '只删除成功的 mid，其他项保留');
  assert.equal(api.removePendingNotice(card.id, 'not_exist'), true, '删除不存在的 mid 不报错');
  assert.equal(api.readPendingNotices(api.find(card.id)).length, 1);
});

test('R44-M6 旧单条 pendingNotice 无损迁入队列', () => {
  const { api } = loadRoleFamilyCards();
  const card = seedActiveCard(api, 'c1');
  // 模拟 R43 已写入的旧卡片数据
  const cards = api.readAll();
  cards[0].pendingNotice = { mid: 'legacy_mid', operationId: 'legacy_op', action: 'pause', message: '旧通知' };
  api.writeAll(cards);
  const migrated = api.readPendingNotices(api.find(card.id));
  assert.equal(migrated.length, 1, '读取时旧单条字段进入队列视图');
  assert.equal(migrated[0].mid, 'legacy_mid');
  assert.equal(migrated[0].message, '旧通知');
  // 真实入队其他项时把旧字段落盘迁入队列
  assert.equal(api.enqueuePendingNotice(card.id, { mid: 'new_mid', message: '新通知' }), true);
  const after = api.find(card.id);
  assert.equal(after.pendingNotice, undefined, '迁移后旧单条槽位清除');
  assert.equal(api.readPendingNotices(after).length, 2);
  assert.deepEqual(api.readPendingNotices(after).map(x => x.mid).sort(), ['legacy_mid', 'new_mid']);
});
