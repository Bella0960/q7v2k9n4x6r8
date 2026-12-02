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
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => readFileSync(resolve(root, rel), 'utf8');

/** 从源码里按花括号配对提取具名函数 */
function extractFunction(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, `missing function ${name}`);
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

/* ================= 二、亲属卡 mid 必须区分每次状态转换 ================= */

test('R40-M1 pause→resume→pause 三次通知得到三个不同 mid', () => {
  const src = read('wallet/family-cards.html');
  const stampStmt = src.match(/var transitionStamp = Math\.max\.apply\([\s\S]*?\]\);/);
  assert.ok(stampStmt, '未找到 transitionStamp 计算');
  const midExprMatch = src.match(/'family_card_' \+ String\(id\) \+ '_' \+ String\(action\) \+ '_' \+ transitionStamp/);
  assert.ok(midExprMatch, 'mid 未拼接 transitionStamp');

  const build = new Function('card', 'id', 'action',
    `${stampStmt[0]}\n return ${midExprMatch[0]};`);

  const first = build({ id: 'c1', pausedAt: 1000 }, 'c1', 'pause');
  const resumed = build({ id: 'c1', pausedAt: 1000, resumedAt: 2000 }, 'c1', 'resume');
  const secondPause = build({ id: 'c1', pausedAt: 3000, resumedAt: 2000 }, 'c1', 'pause');

  assert.equal(first, 'family_card_c1_pause_1000');
  assert.equal(resumed, 'family_card_c1_resume_2000');
  assert.equal(secondPause, 'family_card_c1_pause_3000');
  assert.notEqual(secondPause, first, '第二次 pause 不得与第一次同 mid');
  assert.notEqual(resumed, first);
  assert.equal(new Set([first, resumed, secondPause]).size, 3);
});

test('R40-M2 同一状态重试得到同一 mid（保持幂等，不产生重复通知）', () => {
  const src = read('wallet/family-cards.html');
  const stampStmt = src.match(/var transitionStamp = Math\.max\.apply\([\s\S]*?\]\);/)[0];
  const midExpr = src.match(/'family_card_' \+ String\(id\) \+ '_' \+ String\(action\) \+ '_' \+ transitionStamp/)[0];
  const build = new Function('card', 'id', 'action', `${stampStmt}\n return ${midExpr};`);
  const card = { id: 'c1', pausedAt: 1000 };
  assert.equal(build(card, 'c1', 'pause'), build(card, 'c1', 'pause'),
    '同一状态的重试必须复用同一 mid');
});

test('R40-M3 不同卡片的同一操作互不冲突', () => {
  const src = read('wallet/family-cards.html');
  const stampStmt = src.match(/var transitionStamp = Math\.max\.apply\([\s\S]*?\]\);/)[0];
  const midExpr = src.match(/'family_card_' \+ String\(id\) \+ '_' \+ String\(action\) \+ '_' \+ transitionStamp/)[0];
  const build = new Function('card', 'id', 'action', `${stampStmt}\n return ${midExpr};`);
  const a = build({ id: 'c1', pausedAt: 1000 }, 'c1', 'pause');
  const b = build({ id: 'c2', pausedAt: 1000 }, 'c2', 'pause');
  assert.notEqual(a, b);
});
