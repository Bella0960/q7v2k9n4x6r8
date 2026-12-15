import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

/* P0 增量 8c：MAOMAOChatService 门面第一步契约测试。
 *
 * 锁定：前置校验四关顺序与页面既有实现一致（预算→篡改→隐私→撤回）；
 * PhoneStream.chat 参数规范映射（fallback 默认规则/超时默认值/verifyDispatch
 * 传递）；意外抛错防护保持页面既有失败结果形状；门面零存储零 DOM 零持久化。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(resolve(root, 'shared/js/phone/chat-service.js'), 'utf8');

const OK_GATE = () => ({ ok: true });

function load({ phoneContextGate = OK_GATE, streamImpl = null } = {}) {
  const sandbox = {
    window: {}, Date, JSON, Array, String, Number, Object, Boolean, Promise, Error, TypeError, console
  };
  const streamCalls = [];
  sandbox.window.PhoneContext = { checkFinalMessages: phoneContextGate };
  if (streamImpl) {
    sandbox.window.PhoneStream = { chat(opts) { streamCalls.push(opts); return streamImpl(opts); } };
  }
  runInNewContext(source, sandbox);
  return { NS: sandbox.window.MAOMAOChatService, streamCalls };
}

const BASE_OPTS = (overrides = {}) => ({
  apiMessages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }],
  requestFields: { model: 'm' },
  apiConfig: { baseUrl: 'https://api.test/v1', apiKey: 'k', model: 'test-model' },
  connectMs: 1000,
  ...overrides
});

test('happy path：四关通过 → PhoneStream.chat 以规范参数调用一次，结果原样透传', async () => {
  const { NS, streamCalls } = load({ streamImpl: () => ({ ok: true, fullText: 'done' }) });
  const onPaint = () => {};
  const r = await NS.sendTurnStream(BASE_OPTS({
    fallbackAbsent: undefined,
    apiConfig: { baseUrl: 'https://api.test/v1', apiKey: 'k', model: 'test-model', temperature: 0.3, maxTokens: 99, topP: 0.9 },
    onPaint
  }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.streamResult.ok, true);
  assert.equal(r.streamResult.fullText, 'done');
  assert.equal(streamCalls.length, 1);
  const call = streamCalls[0];
  assert.deepEqual(call.messages, [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }]);
  assert.equal(call.model, 'test-model');
  assert.equal(call.temperature, 0.3);
  assert.equal(call.maxTokens, 99);
  assert.equal(call.topP, 0.9);
  assert.equal(JSON.stringify(call.fallbackModels), '[]', '非 gemini-3-flash 无 fallback');
  assert.equal(call.connectMs, 1000);
  assert.equal(call.watchdogMs, 1000);
  assert.equal(call.onPaint, onPaint);
  assert.equal(call.verifyDispatch, undefined, '未传 privacyVerify 时不得伪造 verifyDispatch');
});

test('gemini fallback 默认规则与 verifyDispatch 传递保持页面既有行为', async () => {
  const { NS, streamCalls } = load({ streamImpl: () => ({ ok: true, fullText: '' }) });
  const verify = () => {};
  await NS.sendTurnStream(BASE_OPTS({
    apiConfig: { baseUrl: 'b', apiKey: 'k', model: 'gemini-3-flash', fallbackModels: 'not-array' },
    privacyVerify: verify
  }));
  assert.equal(JSON.stringify(streamCalls[0].fallbackModels), JSON.stringify(['gemini-2.5-flash']));
  assert.equal(streamCalls[0].verifyDispatch, verify);
  await NS.sendTurnStream(BASE_OPTS({ apiConfig: { baseUrl: 'b', apiKey: 'k', model: 'gemini-3-flash', fallbackModels: ['keep-me'] } }));
  assert.equal(JSON.stringify(streamCalls[1].fallbackModels), JSON.stringify(['keep-me']), '显式数组优先于默认规则');
});

test('前置校验四关按序拦截：预算/篡改/隐私/撤回', async () => {
  const { NS } = load({ phoneContextGate: () => ({ ok: false }) });
  const budget = await NS.sendTurnStream(BASE_OPTS());
  assert.equal(budget.ok, false);
  assert.equal(budget.code, 'FINAL_PAYLOAD_BUDGET');

  const mutated = load();
  let sentinel = 0;
  const changed = await mutated.NS.sendTurnStream(BASE_OPTS({
    beforeSend: async (messages) => { sentinel = 1; messages.push({ role: 'user', content: 'injected' }); }
  }));
  assert.equal(sentinel, 1, 'beforeSend 必须被调用');
  assert.equal(changed.ok, false);
  assert.equal(changed.code, 'PAYLOAD_CHANGED');

  const privacy = load();
  const denied = await privacy.NS.sendTurnStream(BASE_OPTS({
    privacyVerify: () => { throw new Error('context changed'); }
  }));
  assert.equal(denied.ok, false);
  assert.equal(denied.code, 'PRE_DISPATCH_DENIED');
  assert.match(denied.detail, /context changed/);

  const recalled = load();
  const rec = await recalled.NS.sendTurnStream(BASE_OPTS({ historyRecallGuard: () => true }));
  assert.equal(rec.ok, false);
  assert.equal(rec.code, 'HISTORY_RECALLED');
});

test('四关失败时不发起任何流式请求', async () => {
  const { NS, streamCalls } = load({ phoneContextGate: () => ({ ok: false }), streamImpl: () => ({ ok: true }) });
  await NS.sendTurnStream(BASE_OPTS());
  assert.equal(streamCalls.length, 0);
});

test('PhoneStream 意外抛错 → 防护为失败结果对象（不 reject、保持页面既有形状）', async () => {
  const { NS } = load({ streamImpl: () => { throw new TypeError('stream exploded'); } });
  const r = await NS.sendTurnStream(BASE_OPTS({ lastPaintedStreamText: 'partial' }));
  assert.equal(r.ok, true, '防护后按结果对象继续既有错误收尾');
  assert.equal(r.streamResult.ok, false);
  assert.equal(r.streamResult.fullText, 'partial');
  assert.equal(r.streamResult.error.kind, 'network');
  assert.match(r.streamResult.error.detail, /stream exploded/);
});

test('门面不可用：缺 PhoneContext 门 / 缺 PhoneStream / 无效流结果', async () => {
  const noGate = load({ phoneContextGate: undefined });
  // 模拟 PhoneContext 缺失：重建沙箱不装 PhoneContext。
  const bare = { window: {}, Date, JSON, Array, String, Number, Object, Boolean, Promise, Error, TypeError, console };
  runInNewContext(source, bare);
  const missingGate = await bare.window.MAOMAOChatService.sendTurnStream(BASE_OPTS());
  assert.equal(missingGate.ok, false);
  assert.equal(missingGate.code, 'PAYLOAD_GATE_UNAVAILABLE');

  const noStream = load();
  const missing = await noStream.NS.sendTurnStream(BASE_OPTS());
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'STREAM_UNAVAILABLE');

  const bad = load({ streamImpl: () => 'not-an-object' });
  const invalid = await bad.NS.sendTurnStream(BASE_OPTS());
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'STREAM_INVALID_RESULT');
});

test('源码边界：门面零存储、零原始键、零 DOM、零持久化', () => {
  assert.doesNotMatch(source, /localStorage|IndexedDB|indexedDB|ai_custom_characters|chat_history_|phone_worldbooks|chat_memories_/,
    '门面不得接触存储');
  assert.doesNotMatch(source, /document\.|querySelector|innerHTML|addEventListener/,
    '门面不得操作 DOM');
  assert.doesNotMatch(source, /fetch\(/,
    '门面不直接发起网络请求（统一经 PhoneStream）');
});

/* ── markSendFailure 生命周期（增量 12 任务 01 切片）────────────────── */

test('markSendFailure：定位→标记→CAS 落库成功；失败回滚保持原状态', async () => {
  const { NS } = load({ streamImpl: () => ({ ok: true }) });
  const message = { role: 'user', text: '你好', mid: 'm1' };
  const list = [message];
  let persistCalls = 0;
  const ok = await NS.markSendFailure({
    list, reason: 'api-error',
    locate: l => l.findIndex(m => m.mid === 'm1'),
    persist: l => { persistCalls += 1; return true; }
  });
  assert.equal(ok, true);
  assert.equal(persistCalls, 1);
  assert.equal(message.sendFailed, true);
  assert.equal(message.sendFailedReason, 'api-error');

  // 落库失败：已有失败标记的回滚（恢复原 reason）。
  const prev = { role: 'user', text: 'x', sendFailed: true, sendFailedReason: 'empty-reply' };
  const list2 = [prev];
  const r2 = await NS.markSendFailure({ list: list2, reason: 'api-error',
    locate: () => 0, persist: () => false });
  assert.equal(r2, false);
  assert.equal(prev.sendFailed, true, '原失败标记保留');
  assert.equal(prev.sendFailedReason, 'empty-reply', '原 reason 恢复');

  // 落库失败：首次标记回滚（标记删除）。
  const fresh = { role: 'user', text: 'y' };
  const r3 = await NS.markSendFailure({ list: [fresh], reason: 'api-error',
    locate: () => 0, persist: () => false });
  assert.equal(r3, false);
  assert.equal(fresh.sendFailed, undefined, '未落库的标记必须回滚');
  assert.equal(fresh.sendFailedReason, undefined);
});

test('markSendFailure：定位失败 / 越界 / 无 persist 函数 → false 不落库', async () => {
  const { NS } = load({});
  const list = [{ mid: 'm1' }];
  assert.equal(await NS.markSendFailure({ list, locate: () => -1, persist: () => true }), false);
  assert.equal(await NS.markSendFailure({ list, locate: () => 5, persist: () => true }), false);
  assert.equal(await NS.markSendFailure({ list, locate: () => 0 }), false, '无 persist 不得标记');
  assert.equal(list[0].sendFailed, undefined);
  assert.equal(await NS.markSendFailure({ list: 'not-array', locate: () => 0, persist: () => true }), false);
});


test('group request opt-out suppresses explicit and implicit capacity fallbacks, single chat unchanged', async () => {
  const { NS, streamCalls } = load({ streamImpl: () => ({ ok: false, error: { kind: 'capacity' } }) });
  const apiConfig = { model: 'gemini-3-flash', fallbackModels: ['backup'] };
  await NS.sendTurnStream(BASE_OPTS({ apiConfig, disableFallback: true }));
  await NS.sendTurnStream(BASE_OPTS({ apiConfig: { model: 'gemini-3-flash' }, disableFallback: true }));
  await NS.sendTurnStream(BASE_OPTS({ apiConfig }));
  assert.equal(streamCalls.length, 3);
  assert.equal(JSON.stringify(streamCalls[0].fallbackModels), '[]');
  assert.equal(JSON.stringify(streamCalls[1].fallbackModels), '[]');
  assert.equal(JSON.stringify(streamCalls[2].fallbackModels), '["backup"]');
});
