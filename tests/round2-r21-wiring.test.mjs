// Round2 closeout: r21 live-surface wiring (batch-1/4 parity).
// IME guard state machine, stop generation, late-response isolation,
// group auto-round policy availability + no auto chain on r21.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const bridge = read('shared/js/chat-v21-bridge.js');
const runtimeSrc = read('shared/js/chat-v21-chat-runtime.js');
const r21 = read('chat/v21/r21.html');

// Extract the real createImeGuard from the bridge and drive its clock.
function makeGuard() {
  const start = bridge.indexOf('function createImeGuard(now)');
  assert.ok(start > 0, 'bridge must define createImeGuard');
  const end = bridge.indexOf('\n  function syncStopControl()', start);
  assert.ok(end > start);
  let now = 1000;
  const factory = new Function('return (' + bridge.slice(start, end).trim() + ');')();
  return { guard: factory(() => now), tick: ms => { now += ms; } };
}

test('IME guard: composing Enter and implicit submit are suppressed', () => {
  const { guard } = makeGuard();
  guard.compositionStart();
  assert.equal(guard.confirming(), true);
  assert.equal(guard.suppressEnter({ key: 'Enter', isComposing: true }), true);
  assert.equal(guard.suppressEnter({ key: 'Enter', keyCode: 229 }), true);
  assert.equal(guard.suppressSubmit({}, false), true, 'implicit submit suppressed');
  assert.equal(guard.suppressSubmit({}, true), false, 'explicit SEND tap still sends');
});

test('IME guard: Safari compositionend-before-Enter timing (50ms window)', () => {
  const { guard, tick } = makeGuard();
  guard.compositionStart();
  guard.compositionEnd();
  // Safari: keydown arrives after compositionend, isComposing already false.
  assert.equal(guard.justEnded(), true);
  assert.equal(guard.suppressEnter({ key: 'Enter', isComposing: false }), true);
  assert.equal(guard.suppressSubmit({}, false), true);
  assert.equal(guard.suppressSubmit({}, true), false, 'explicit tap within window sends');
  tick(60);
  assert.equal(guard.justEnded(), false);
  assert.equal(guard.suppressEnter({ key: 'Enter' }), false, 'normal Enter sends again');
  assert.equal(guard.suppressSubmit({}, false), false);
});

test('IME guard: blur resets a wedged composition', () => {
  const { guard } = makeGuard();
  guard.compositionStart();
  guard.blur();
  assert.equal(guard.confirming(), false);
  assert.equal(guard.suppressSubmit({}, false), false);
});

test('bridge wiring: submit capture guard + explicit activation tracking + STOP sync', () => {
  assert.match(bridge, /document\.addEventListener\('compositionstart'/);
  assert.match(bridge, /document\.addEventListener\('compositionend'/);
  assert.match(bridge, /document\.addEventListener\('submit', function \(event\) \{/);
  assert.match(bridge, /explicitSubmitAt/);
  assert.match(bridge, /imeGuard\.suppressSubmit\(event, explicit\)/);
  // Stop control reuses the existing SEND button shape/styles.
  assert.match(bridge, /querySelector\('#p-chat \.send-pair \.send'\)/);
  assert.match(bridge, /btn\.textContent = 'STOP'/);
  assert.match(bridge, /btn\.setAttribute\('aria-label', '停止生成'\)/);
  assert.match(bridge, /btn\.textContent = 'SEND'/);
  assert.match(bridge, /addEventListener\('mao:v21-generation'/);
  // Busy send = stop, not a dead toast.
  assert.match(bridge, /runtime\.stopGeneration\(\)/);
  // Visual original untouched: composer markup still GEN | SEND.
  assert.match(r21, /class="gen" onclick="v19GenerateReply\(\)" aria-label="生成回复">GEN</);
  assert.match(r21, /type="submit" class="send" aria-label="发送文字">SEND</);
});

function makeHarness(streamImpl) {
  const store = new Map();
  const toasts = [];
  const sandbox = { console, setTimeout, clearTimeout, crypto: globalThis.crypto,
    AbortController: globalThis.AbortController, CustomEvent: globalThis.CustomEvent };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  sandbox.toast = m => toasts.push(m);
  sandbox.__MAO_V21_R21_STATE__ = { page: 'chat', contact: '角色甲', messages: {} };
  sandbox.renderChat = () => {};
  sandbox.MAOMAOChatRoleContext = {
    buildSavedSourceEnvelope: () => ({ ok: true, expandedProtocol: 'protocol' }),
  };
  sandbox.MAOMAOChatService = { sendTurnStream: streamImpl };
  store.set('ai_custom_characters', JSON.stringify([
    { id: 'c1', name: '角色甲' }, { id: 'c2', name: '角色乙' }]));
  store.set('phone_groups', JSON.stringify([
    { id: 'g1', name: '测试群', groupName: '测试群',
      members: [{ id: 'c1', name: '角色甲' }, { id: 'c2', name: '角色乙' }] }]));
  store.set('api_settings', JSON.stringify({ apiKey: 'test-key' }));
  vm.createContext(sandbox);
  vm.runInContext(read('shared/js/phone/group-chat-policy.js'), sandbox);
  vm.runInContext(read('shared/js/phone/chat-message-policy.js'), sandbox);
  vm.runInContext(runtimeSrc, sandbox);
  return { sandbox, store, toasts, api: sandbox.MaoV21Chat };
}
const history = (h, id) => JSON.parse(h.store.get('chat_history_' + id) || '[]');

test('stop generation: signal reaches transport, partial reply is kept', async () => {
  let seenSignal = null;
  const h = makeHarness(opts => new Promise(resolve => {
    seenSignal = opts.signal;
    opts.onPaint('已收到的片段');
    opts.signal.addEventListener('abort', () => resolve({
      ok: true,
      streamResult: { ok: false, fullText: '已收到的片段',
        error: { kind: 'abort', reason: 'caller' } },
    }));
  }));
  h.api.open({ id: 'c1', type: 'role', name: '角色甲' });
  const pending = h.api.sendText('你好');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.api.isGenerating(), true);
  assert.equal(typeof h.sandbox.stopChatGeneration, 'function');
  assert.equal(h.sandbox.stopChatGeneration(), true);
  const result = await pending;
  assert.equal(result.ok, true, 'stopped-with-partial is not an error');
  assert.ok(seenSignal && seenSignal.aborted, 'AbortSignal passed to sendTurnStream');
  assert.equal(h.api.isGenerating(), false);
  assert.equal(h.api.stopGeneration(), false, 'nothing to stop afterwards');
  const texts = history(h, 'c1').map(m => m.text);
  assert.ok(texts.includes('你好') && texts.includes('已收到的片段'),
    'user message + partial reply persisted: ' + JSON.stringify(texts));
  assert.ok(h.toasts.some(t => t.includes('已停止生成')));
});

test('stop generation with nothing received: GENERATION_STOPPED, no fake reply', async () => {
  const h = makeHarness(opts => new Promise(resolve => {
    opts.signal.addEventListener('abort', () => resolve({
      ok: true,
      streamResult: { ok: false, fullText: '',
        error: { kind: 'abort', reason: 'caller' } },
    }));
  }));
  h.api.open({ id: 'c1', type: 'role', name: '角色甲' });
  const pending = h.api.sendText('你好');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(h.api.stopGeneration(), true);
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.code, 'GENERATION_STOPPED');
  assert.equal(result.persisted, true, 'user message stays saved');
  assert.deepEqual(history(h, 'c1').map(m => m.text), ['你好']);
});

test('late response isolation: reply lands in origin conversation only', async () => {
  let release;
  const h = makeHarness(opts => new Promise(resolve => {
    release = () => resolve({ ok: true,
      streamResult: { ok: true, fullText: '迟到回复' } });
  }));
  h.api.open({ id: 'c1', type: 'role', name: '角色甲' });
  const pending = h.api.sendText('在吗');
  await new Promise(r => setTimeout(r, 20));
  // User switches conversation while the reply is still streaming.
  h.api.open({ id: 'c2', type: 'role', name: '角色乙' });
  release();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.ok(history(h, 'c1').some(m => m.text === '迟到回复'),
    'reply persisted under origin history');
  assert.equal(history(h, 'c2').length, 0,
    'nothing leaks into the newly opened conversation');
});

test('group chat on r21: policy available, 3-round cap, no auto chain', async () => {
  // Policy script is loaded by the live page before the runtime.
  assert.ok(r21.indexOf('group-chat-policy.js') > 0 &&
    r21.indexOf('group-chat-policy.js') < r21.indexOf('chat-v21-chat-runtime.js'),
    'r21 loads GroupChatPolicy before runtime');
  let calls = 0;
  const h = makeHarness(async opts => {
    calls++;
    opts.onPaint('群回复');
    return { ok: true, streamResult: { ok: true, fullText: '群回复' } };
  });
  const policy = h.sandbox.GroupChatPolicy;
  assert.equal(policy.MAX_GROUP_AUTO_ROUNDS, 3);
  const capped = policy.resolveGroupAutoRounds(
    { configuredAutoRounds: 99, groupAutoDepth: 3, pendingMentionCount: 5 });
  assert.equal(capped.canContinue, false);
  assert.equal(capped.cappedByHardLimit, true);
  assert.equal(capped.maxAutoRounds, 3);
  // One user send produces exactly one member reply: r21 has no
  // autonomous follow-up chain for the cap to gate (registered in
  // round2/closeout/REPORT.md). If a chain is added later it must call
  // resolveGroupAutoRounds before each follow-up round.
  h.api.open({ id: 'g1', type: 'group', name: '测试群' });
  const result = await h.api.sendText('@角色甲 @角色乙 大家好');
  assert.equal(result.ok, true);
  assert.equal(calls, 1, 'exactly one generation per group send');
  assert.equal(history(h, 'g1').filter(m => m.role === 'assistant').length, 1);
  assert.doesNotMatch(runtimeSrc, /groupAutoDepth|autoFollowup|followupRound/,
    'no hidden auto-followup loop in runtime');
});
