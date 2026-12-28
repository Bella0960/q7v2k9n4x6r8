// Round2 closeout: r21 live-surface wiring (batch-1/4 parity).
// IME guard state machine, stop generation, late-response isolation,
// group auto-round policy availability + bounded auto chain on r21.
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
  sandbox.document={hidden:false,getElementById:()=>null,querySelector:()=>null,addEventListener(){}};
  sandbox.dispatchEvent = () => true;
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
  sandbox.MAOMAOChatService = { sendTurnStream: streamImpl };
  store.set('ai_custom_characters', JSON.stringify([
    { id: 'c1', name: '角色甲' }, { id: 'c2', name: '角色乙' }]));
  store.set('phone_groups', JSON.stringify([
    { id: 'g1', name: '测试群', groupName: '测试群',
      members: [{ id: 'c1', name: '角色甲' }, { id: 'c2', name: '角色乙' }] }]));
  store.set('api_settings', JSON.stringify({ apiKey: 'test-key' }));
  vm.createContext(sandbox);
  vm.runInContext(read("shared/js/phone/chat-context-policy.js"), sandbox);
  vm.runInContext(read("shared/js/phone/chat-role-context.js"), sandbox);
  // Keep the synthetic saved protocol, but exercise real social and reply policies.
  sandbox.MAOMAOChatRoleContext = { ...sandbox.MAOMAOChatRoleContext,
    buildSavedSourceEnvelope: () => ({ ok: true, expandedProtocol: "protocol" }) };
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
  assert.equal(result.ok, true,result.code);
  assert.ok(history(h, 'c1').some(m => m.text === '迟到回复'),
    'reply persisted under origin history');
  assert.equal(history(h, 'c2').length, 0,
    'nothing leaks into the newly opened conversation');
});

// Extract the real bridge sendMsg/v19GenerateReply and drive them with a
// stub runtime: STOP is the submit button, so a STOP click arrives as a
// form submit into sendMsg whatever the draft contains.
function makeBridgeSend(runtime, input) {
  const start = bridge.indexOf('window.sendMsg = async function (event) {');
  assert.ok(start > 0, 'bridge must define window.sendMsg');
  const end = bridge.indexOf('\n    window.sendMoney', start);
  assert.ok(end > start);
  const toasts = [];
  input.addEventListener = input.removeEventListener = () => {};
  const win = { toast: m => toasts.push(m) };
  const doc = { getElementById: id => (id === 'messageInput' ? input : null) };
  const install = new Function(
    'window', 'document', 'runtime', 'quoteSnapshot', 'reportChatError',
    'syncStopControl',
    "const activeConversationId=()=> 'c1',sendingByConversation={},draftInCommit={};" + bridge.slice(start, end) + '\nreturn window;');
  const api = install(win, doc, runtime, () => null, () => {}, () => {});
  return { api, toasts };
}
const submitEvent = () => ({ prevented: false,
  preventDefault() { this.prevented = true; } });
// Fail fast instead of hanging the suite if STOP regresses to a no-op.
const withTimeout = p => Promise.race([p, new Promise((_, reject) =>
  setTimeout(() => reject(new Error('generation never settled: STOP was a no-op')), 2000))]);

test('STOP with empty input stops generation (review P1)', async () => {
  let stops = 0, sends = 0;
  const runtime = {
    isBusy: () => true,
    stopGeneration: () => { stops++; return true; },
    sendText: async () => { sends++; return { ok: true }; },
  };
  const input = { value: '', style: {} };
  const { api } = makeBridgeSend(runtime, input);
  const event = submitEvent();
  await api.sendMsg(event);
  assert.equal(event.prevented, true);
  assert.equal(stops, 1, 'empty draft must not swallow the STOP click');
  assert.equal(sends, 0, 'STOP click never sends');
});

test('STOP during GEN-triggered generation (empty input) stops, one toast', async () => {
  // GEN leaves the input empty; generation resolves GENERATION_STOPPED
  // (nothing received) once stopGeneration is called.
  let busy = false, stops = 0, release;
  const runtime = {
    isBusy: () => busy,
    stopGeneration: () => { stops++; release(); return true; },
    generate: () => { busy = true; return new Promise(resolve => {
      release = () => { busy = false;
        resolve({ ok: false, code: 'GENERATION_STOPPED' }); };
    }); },
    sendText: async () => ({ ok: true }),
  };
  const input = { value: '', style: {} };
  const { api, toasts } = makeBridgeSend(runtime, input);
  const realStop=runtime.stopGeneration;
  runtime.stopGeneration=()=>{const stopped=realStop();if(stopped)toasts.push('已停止生成');return stopped;};
  const generating = api.v19GenerateReply();
  assert.equal(busy, true);
  await api.sendMsg(submitEvent()); // STOP click, input still empty
  await withTimeout(generating);
  assert.equal(stops, 1, 'STOP reaches runtime during GEN generation');
  assert.deepEqual(toasts, ['已停止生成'],
    'exactly one stop toast (no bridge+runtime double toast)');
});

test('STOP with partial reply kept: bridge adds no second toast', async () => {
  // Partial-kept path: runtime itself toasts 已停止生成，以上为已收到的回复
  // (asserted in the runtime harness test above); the bridge must not
  // stack its own toast on top.
  let busy = false, release;
  const runtime = {
    isBusy: () => busy,
    stopGeneration: () => { release(); return true; },
    generate: () => { busy = true; return new Promise(resolve => {
      release = () => { busy = false; resolve({ ok: true, reply: {} }); };
    }); },
    sendText: async () => ({ ok: true }),
  };
  const { api, toasts } = makeBridgeSend(runtime, { value: '', style: {} });
  const generating = api.v19GenerateReply();
  await api.sendMsg(submitEvent());
  await withTimeout(generating);
  assert.deepEqual(toasts, [], 'runtime partial toast is the only one');
});

test('sendMsg order: idle empty is a no-op, idle text sends, busy draft kept', async () => {
  let stops = 0; const sent = [];
  let busy = false;
  const runtime = {
    isBusy: () => busy,
    stopGeneration: () => { stops++; return true; },
    sendText: async text => { sent.push(text); return { ok: true, persisted: true }; },
  };
  const input = { value: '   ', style: {} };
  const { api, toasts } = makeBridgeSend(runtime, input);
  await api.sendMsg(submitEvent());
  assert.deepEqual(sent, [], 'idle empty submit sends nothing');
  assert.equal(stops, 0);
  input.value = '你好';
  await api.sendMsg(submitEvent());
  assert.deepEqual(sent, ['你好'], 'idle non-empty still sends');
  assert.equal(input.value, '', 'sent text clears the input');
  busy = true;
  input.value = '生成中写的新草稿';
  await api.sendMsg(submitEvent());
  assert.equal(stops, 1, 'busy submit is STOP even with a draft');
  assert.equal(input.value, '生成中写的新草稿', 'draft survives the stop');
  assert.deepEqual(toasts, []);
});

test('group chat on r21: policy available, 3-round cap, bounded auto chain', async () => {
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
  // Unscoped synthetic fixture cannot schedule background turns.
  // Current R21 also has a bounded follow-up chain for scoped accounts.
  h.api.open({ id: 'g1', type: 'group', name: '测试群' });
  const result = await h.api.sendText('@角色甲 @角色乙 大家好');
  assert.equal(result.ok, true,result.code);
  assert.equal(calls, 1, 'exactly one generation per group send');
  assert.equal(history(h, 'g1').filter(m => m.role === 'assistant').length, 1);
  assert.match(runtimeSrc, /GROUP_AUTO_TOTAL_HARD_LIMIT = 3/);
  assert.match(runtimeSrc, /depth < GROUP_AUTO_TOTAL_HARD_LIMIT/);
});
