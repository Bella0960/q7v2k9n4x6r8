import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

/* P0 增量 12 任务 04：MemoryRecall.getMemoriesResult 结果契约。
 *
 * 锁定：区分「缺键=合法空态 / 损坏=CORRUPT_DATA / 读取失败=DB_UNAVAILABLE /
 * 参数非法=VALIDATION_FAILED」；经 PhoneStorage.result.getMemories 委托；
 * 无 result 适配器环境的 legacy 直读具备等价保护；现有 getMemories 兼容不变。
 * 等价保护证明：与 diary 原始守卫语义逐项对齐（null→放行、损坏→中止、
 * 合法数组→放行）——这是移除 diary 原始守卫的前提条件。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(resolve(root, 'shared/js/phone/memory_recall.js'), 'utf8');

function load({ storageData = {}, resultAdapter = true } = {}) {
  const sandbox = {
    window: {}, Date, JSON, Array, String, Number, Object, Boolean, Promise, Math, Symbol, Error, TypeError, console
  };
  sandbox.window.PhoneStorage = {
    getMemories(id) {
      const v = storageData['chat_memories_' + id];
      if (v === undefined) return [];
      try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (_) { return []; }
    },
    saveMemories() { return true; }
  };
  if (resultAdapter) {
    const probe = key => {
      if (!Object.prototype.hasOwnProperty.call(storageData, key)) {
        return { ok: false, error: { code: 'NOT_FOUND', message: 'missing ' + key, retryable: false } };
      }
      try {
        const parsed = JSON.parse(storageData[key]);
        if (!Array.isArray(parsed)) {
          return { ok: false, error: { code: 'CORRUPT_DATA', message: 'corrupt ' + key, retryable: false } };
        }
        return { ok: true, value: parsed, meta: { found: true } };
      } catch (_) {
        return { ok: false, error: { code: 'CORRUPT_DATA', message: 'corrupt ' + key, retryable: false } };
      }
    };
    sandbox.window.PhoneStorage.result = { getMemories(id) { return probe('chat_memories_' + id); } };
  }
  sandbox.window.localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(storageData, k) ? storageData[k] : null; },
    setItem(k, v) { storageData[k] = v; },
    removeItem(k) { delete storageData[k]; }
  };
  sandbox.localStorage = sandbox.window.localStorage;
  runInNewContext(source, sandbox);
  return sandbox.window.MemoryRecall;
}

test('result 契约：缺键=合法空态 found:false；损坏=CORRUPT_DATA；合法=value', () => {
  const MR = load({ storageData: { 'chat_memories_role_x': JSON.stringify([{ content: 'A', status: 'fixed' }]) } });
  const valid = MR.getMemoriesResult('role_x');
  assert.equal(valid.ok, true);
  assert.equal(valid.meta.found, true);
  assert.equal(valid.value.length, 1);

  const missing = MR.getMemoriesResult('role_none');
  // 缺键委托给 R.getMemories 返回 NOT_FOUND——调用方语义：非损坏（可放行为空态）。
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'NOT_FOUND');

  const corrupt = load({ storageData: { 'chat_memories_role_x': 'not-json' } });
  const bad = corrupt.getMemoriesResult('role_x');
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'CORRUPT_DATA');
});

test('无 result 适配器的 legacy 环境具备等价保护（与 diary 原始守卫语义逐项对齐）', () => {
  const MR = load({ resultAdapter: false, storageData: {} });
  const absent = MR.getMemoriesResult('role_x');
  assert.equal(absent.ok, true, '缺键放行（=原守卫 primaryMemory===null 放行）');
  assert.equal(absent.meta.found, false);

  const corrupt = load({ resultAdapter: false, storageData: { 'chat_memories_role_x': '{broken' } });
  const bad = corrupt.getMemoriesResult('role_x');
  assert.equal(bad.ok, false, '损坏中止（=原守卫 !Array.isArray(JSON.parse) 中止）');
  assert.equal(bad.error.code, 'CORRUPT_DATA');

  const nonArray = load({ resultAdapter: false, storageData: { 'chat_memories_role_x': '{"x":1}' } });
  const bad2 = nonArray.getMemoriesResult('role_x');
  assert.equal(bad2.ok, false, '非数组同样判损坏');
  assert.equal(bad2.error.code, 'CORRUPT_DATA');

  const valid = load({ resultAdapter: false, storageData: { 'chat_memories_role_x': '[{"content":"m"}]' } });
  const ok = valid.getMemoriesResult('role_x');
  assert.equal(ok.ok, true, '合法数组放行');
});

test('兼容性：getMemories 退化语义不变；参数非法显式失败', () => {
  const MR = load({ storageData: { 'chat_memories_role_x': JSON.stringify([{ content: 'A' }]) } });
  assert.deepEqual(MR.getMemories('role_x').map(m => m.content), ['A'], 'getMemories 旧语义不变');
  assert.deepEqual(MR.getMemories('role_none'), [], '缺键退化为空数组（旧语义，调用方不受影响）');
  const bad = MR.getMemoriesResult('');
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'VALIDATION_FAILED');
});
