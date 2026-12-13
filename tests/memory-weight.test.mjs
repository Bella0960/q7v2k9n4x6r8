import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

/* ARCH-DOMAIN-BOUNDARIES-20261212 增量 4：记忆权重/淘汰算法抽离 chat-detail。
 * 模块 shared/js/phone/memory-weight.js 必须与页面原实现逐字段等价：
 *  - 权重 = 重要性(1–5→0.2–1) × 类别基数 × 半衰期指数衰减 × 强化加成(≤1.45)；
 *  - 淘汰：fixed（钉住）永不剔除，预算 = max - 钉住数，按权重保留最高的；
 *  - 模块缺失时页面按「无记忆/不淘汰」失败闭口，不伪造数据。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(resolve(root, 'shared/js/phone/memory-weight.js'), 'utf8');
const sandbox = { window: {}, Date, Math, isNaN, Number };
sandbox.window = sandbox;
vm.runInNewContext(source, sandbox);
const mw = sandbox.window.MemoryWeight;
assert.ok(mw && typeof mw.memoryWeight === 'function', 'MemoryWeight.memoryWeight 必须存在');
assert.ok(typeof mw.trimMemoriesByWeight === 'function', 'MemoryWeight.trimMemoriesByWeight 必须存在');

test('权重公式与页面原实现逐字段一致（重要性/类别基数/衰减/强化加成）', () => {
  const now = Date.now();
  const fresh = { category: 'plot', importance: 3, createdAt: now };
  // imp=3→0.6, base plot=0.45, days=0 → 0.6*0.45*1*1 = 0.27
  const w = mw.memoryWeight({ ...fresh, lastReinforcedAt: now });
  assert.ok(Math.abs(w - 0.27) < 1e-9, 'fresh plot importance=3 权重应为 0.27，实际 ' + w);
  // 重要性缺失 → 默认 3（与旧实现 isNaN→3 一致）
  assert.equal(mw.memoryWeight({ category: 'key', importance: undefined, lastReinforcedAt: now }),
    mw.memoryWeight({ category: 'key', importance: 3, lastReinforcedAt: now }));
  // 重要性钳制：0 → 1/5=0.2；9 → 5/5=1
  const base = mw.memoryWeight({ category: 'key', importance: 3, lastReinforcedAt: now }) / 0.6;
  assert.ok(Math.abs(mw.memoryWeight({ category: 'key', importance: 9, lastReinforcedAt: now }) / (base * 1.0) - 1) < 1e-9);
  // 强化加成上限 1.45：repeats 很大不再增长
  const big = mw.memoryWeight({ category: 'plot', importance: 3, lastReinforcedAt: now, reinforcementCount: 100 });
  assert.ok(Math.abs(big - 0.27 * 1.45) < 1e-9, '强化加成应封顶 1.45');
  // 衰减：half=21 的 plot，30 天后权重低于 15 天后
  const d30 = mw.memoryWeight({ category: 'plot', importance: 3, createdAt: now - 30 * 86400000 });
  const d15 = mw.memoryWeight({ category: 'plot', importance: 3, createdAt: now - 15 * 86400000 });
  assert.ok(d30 < d15, '衰减必须随天数单调下降');
});

test('淘汰：fixed 钉住永不剔除，预算=max-钉住数，按权重保高剔低', () => {
  const now = 1700000000000;
  const mk = (id, category, importance, status, createdAt) =>
    ({ id, category, importance, status, createdAt: createdAt ?? now });
  const arr = [];
  for (let i = 0; i < 12; i++) arr.push(mk('m' + i, 'detail', 1, '', now - i * 86400000));
  arr.push(mk('pinned', 'detail', 5, 'fixed'));
  const out = mw.trimMemoriesByWeight(arr, 6);
  assert.equal(out.length, 6, '应裁剪到 max 条');
  assert.ok(out.some(m => m.id === 'pinned'), 'fixed 必须保留');
  assert.ok(!out.some(m => m.id === 'm11'), '最旧的低权重记录应被淘汰');
  // 全部钉住超过预算时：预算不为负，钉住全保留
  const pinnedOnly = [mk('p1', 'key', 5, 'fixed'), mk('p2', 'key', 5, 'fixed'), mk('p3', 'key', 5, 'fixed')];
  assert.equal(mw.trimMemoriesByWeight(pinnedOnly, 2).length, 3, '钉住数超过 max 时预算不为负，钉住全保留');
  // 少于上限时内容原样返回（filter(Boolean) 语义：返回过滤副本，与旧实现一致）
  const small = [mk('a', 'plot', 3)];
  const smallOut = mw.trimMemoriesByWeight(small, 300);
  assert.deepEqual(smallOut, small);
  assert.notEqual(smallOut, small, 'filter(Boolean) 返回副本，与旧实现一致');
  // 非法输入失败闭口（vm 跨 realm 数组：用长度与 Array.isArray 断言）
  const nullOut = mw.trimMemoriesByWeight(null, 5);
  assert.equal(nullOut.length, 0, 'null 输入必须失败闭口为空数组');
  assert.ok(Array.isArray(nullOut), 'null 输入必须返回数组');
  const undefOut = mw.trimMemoriesByWeight(undefined, 5);
  assert.equal(undefOut.length, 0, 'undefined 输入必须失败闭口为空数组');
});

test('chat-detail 不再内联权重算法，经共享模块委托且失败闭口', () => {
  const detail = readFileSync(resolve(root, 'chat/chat/chat-detail.html'), 'utf8');
  assert.doesNotMatch(detail, /const MEM_HALF_LIFE\s*=/, '半衰期表必须移出页面');
  assert.doesNotMatch(detail, /function memoryWeight\s*\(/, '权重函数必须移出页面');
  assert.doesNotMatch(detail, /function trimMemoriesByWeight\s*\(/, '淘汰函数必须移出页面');
  assert.match(detail, /memory-weight\.js/, '页面必须引入 memory-weight.js 域模块');
  assert.match(detail, /window\.MemoryWeight\.memoryWeight/, '页面必须委托共享模块');
  // sw precache 必须包含新模块（离线 PWA）
  const sw = readFileSync(resolve(root, 'sw.js'), 'utf8');
  assert.match(sw, /shared\/js\/phone\/memory-weight\.js/, 'sw.js 必须预缓存 memory-weight.js');
});
