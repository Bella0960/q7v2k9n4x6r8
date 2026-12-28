// Batch-3 performance regression tests (pure node, no browser needed).
// Covers: visible-list cache, VL height-index identity fast path,
// notifier tick parse caching + hidden pause, desktop clock wakeups,
// composer input layout coalescing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const detail = read('chat/chat/chat-detail.html');

function sliceBetween(src, start, end) {
  const a = src.indexOf(start); assert.ok(a >= 0, 'marker missing: ' + start);
  const b = src.indexOf(end, a); assert.ok(b > a, 'end marker missing: ' + end);
  return src.slice(a, b);
}

/* ---------- computeVisibleList raw-keyed cache ---------- */
function makeVisibleListHarness() {
  const code = sliceBetween(detail, 'const VL_THRESHOLD', '// A height index keeps DOM work');
  const baselines = new WeakMap();
  let raw = JSON.stringify([
    { role: 'user', text: '你好', time: 1, mid: 'a' },
    { role: 'assistant', text: '<think>x</think>回复', time: 2, mid: 'b' },
    { role: 'assistant', text: '隐藏', time: 3, mid: 'c', silent: true },
  ]);
  let loadCalls = 0, cleanupCalls = 0;
  const storage = { getItem: k => (k === 'chat_history_r1' ? raw : null) };
  const fn = new Function(
    'loadMessages', '_chatHistoryBaselines', '_inheritChatBaseline',
    'scheduleHistoryCleanup', 'stripInternalReasoning', 'ensureMid',
    '_chatHistoryUnreadable', 'storageKey', 'localStorage', 'window',
    'location', 'ResizeObserver',
    code + '\nreturn { computeVisibleList, vlShouldEnable };');
  const api = fn(
    () => { loadCalls++; const list = JSON.parse(raw); baselines.set(list, raw); return list; },
    baselines,
    (list, source) => { if (baselines.has(source)) baselines.set(list, baselines.get(source)); return list; },
    () => { cleanupCalls++; },
    t => t.replace(/<think>[\s\S]*?<\/think>/g, ''),
    m => { if (!m.mid) m.mid = 'x'; if (!m.time) m.time = 9; return m.mid; },
    false, 'chat_history_r1', storage, {}, { search: '' }, function () {});
  return { api, loads: () => loadCalls, cleanups: () => cleanupCalls,
           setRaw: r => { raw = r; }, getRaw: () => raw };
}

test('PERF-B3-1 computeVisibleList reuses cache while stored bytes unchanged', () => {
  const h = makeVisibleListHarness();
  const first = h.api.computeVisibleList();
  assert.equal(first.visible.length, 2, 'silent message filtered');
  assert.equal(first.visible[1].text, '回复', 'reasoning stripped');
  const second = h.api.computeVisibleList();
  assert.equal(h.loads(), 1, 'second render must not re-parse full history');
  assert.equal(second.visible, first.visible);
  assert.equal(second.raw, h.getRaw());
});

test('PERF-B3-1 computeVisibleList recomputes after append / edit / delete', () => {
  const h = makeVisibleListHarness();
  h.api.computeVisibleList();
  const list = JSON.parse(h.getRaw());
  list.push({ role: 'assistant', text: '新回复', time: 4, mid: 'd' });
  h.setRaw(JSON.stringify(list));
  assert.equal(h.api.computeVisibleList().visible.at(-1).text, '新回复');
  list[1].text = '改过的回复';
  h.setRaw(JSON.stringify(list));
  assert.equal(h.api.computeVisibleList().visible[1].text, '改过的回复');
  list.splice(0, 1);
  h.setRaw(JSON.stringify(list));
  assert.equal(h.api.computeVisibleList().visible[0].mid, 'b');
});

test('PERF-B3-1 vlShouldEnable default-on above threshold, ?vl=0 fallback', () => {
  const h = makeVisibleListHarness();
  assert.equal(h.api.vlShouldEnable(2000), true);
  assert.equal(h.api.vlShouldEnable(10), false);
  assert.match(detail, /force !== '0'/, 'vl=0 rollback switch preserved');
});

/* ---------- vlSetList identity fast path ---------- */
test('PERF-B3-2 vlSetList does not JSON.stringify unchanged message objects', () => {
  const heights = sliceBetween(detail, 'class ChatHistoryHeights', 'function vlCaptureAnchor');
  const vlSet = sliceBetween(detail, 'function vlSetList', 'function vlCaptureAnchor');
  let stringifyCalls = 0;
  const fakeJSON = { stringify: v => { stringifyCalls++; return JSON.stringify(v); },
                     parse: JSON.parse };
  const fn = new Function('JSON', heights + vlSet + '\nreturn { vlSetList, ChatHistoryHeights };');
  const { vlSetList } = fn(fakeJSON);
  const msgs = Array.from({ length: 100 }, (_, i) =>
    ({ role: 'user', text: '消息' + i, time: i, mid: 'm' + i }));
  const state = { list: [], indices: new Map(), keys: [], measured: new Map(), heights: null };
  vlSetList(state, msgs);
  state.measured.set(state.keys[5], 123);
  stringifyCalls = 0;
  vlSetList(state, msgs); // same objects: pure refresh
  assert.equal(stringifyCalls, 0, 'identity refresh must not stringify every message');
  // append with same prefix objects
  vlSetList(state, [...msgs, { role: 'assistant', text: '新', time: 100, mid: 'm100' }]);
  assert.equal(state.list.length, 101);
  assert.equal(state.heights.values.length, 101);
  // edited message (new object, same mid) must drop its measured height
  const edited = state.list.slice();
  edited[5] = { ...edited[5], text: '编辑后完全不同的长文本'.repeat(10) };
  vlSetList(state, edited);
  assert.equal(state.measured.has(state.keys[5]), false, 'edited row height invalidated');
  // delete shrinks index consistently
  vlSetList(state, edited.slice(1));
  assert.equal(state.list.length, 100);
  assert.equal(state.indices.size, 100);
});

/* ---------- chat-notifier tick caching + hidden pause ---------- */
function makeNotifierHarness() {
  const store = new Map();
  const chars = Array.from({ length: 5 }, (_, c) =>
    ({ id: 'role-' + c, name: '角色' + c, avatar: 'data:image/jpeg;base64,' + 'A'.repeat(20000) }));
  store.set('ai_custom_characters', JSON.stringify(chars));
  store.set('phone_groups', '[]');
  for (let c = 0; c < 5; c++) {
    const h = Array.from({ length: 200 }, (_, i) =>
      ({ role: i % 2 ? 'assistant' : 'user', text: '历史 ' + i, time: 1700000000000 + i * 60000, mid: 'm' + c + '-' + i }));
    store.set('chat_history_role-' + c, JSON.stringify(h));
    store.set('chat_lastread_role-' + c, '1700000000000');
  }
  let histParses = 0, charParses = 0;
  const realParse = JSON.parse;
  const countingJSON = { parse: s => {
      if (typeof s === 'string' && s.length > 5000) {
        if (s.includes('"mid":"m')) histParses++;
        if (s.includes('data:image/jpeg')) charParses++;
      }
      return realParse(s);
    }, stringify: JSON.stringify };
  const intervals = [];
  const listeners = {};
  const document = {
    readyState: 'complete', visibilityState: 'visible', hidden: false,
    currentScript: null, querySelector: () => null, getElementById: () => null,
    addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); },
    createElement: () => ({ style: {}, classList: { add() {}, remove() {} },
                            addEventListener() {}, appendChild() {} }),
    head: { appendChild() {} }, body: { appendChild() {} },
  };
  const sandbox = {
    console, JSON: countingJSON, Date, Math, Object, Array, String, Number, Boolean,
    Promise, URL, URLSearchParams, setTimeout, clearTimeout,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null),
                    setItem: (k, v) => store.set(k, String(v)),
                    removeItem: k => store.delete(k) },
    sessionStorage: { getItem: () => null, setItem: () => {} },
    document, location: { pathname: '/index.html', search: '' },
    navigator: {}, requestAnimationFrame: fn => fn(),
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.addEventListener = (t, fn) => { (listeners[t] ||= []).push(fn); };
  vm.createContext(sandbox);
  vm.runInContext(read('shared/js/chat-notifier.js'), sandbox);
  return { store, intervals, listeners, document,
           counts: () => ({ histParses, charParses }),
           resetCounts: () => { histParses = 0; charParses = 0; } };
}

test('PERF-B3-3 notifier tick does not re-parse unchanged histories/characters', () => {
  const h = makeNotifierHarness();
  const poll = h.intervals.find(i => i.ms === 1500);
  assert.ok(poll, 'badge poll interval registered');
  h.resetCounts();
  poll.fn(); poll.fn();
  assert.deepEqual(h.counts(), { histParses: 0, charParses: 0 },
    'unchanged storage must be served from raw-keyed cache');
  // a landed reply in one conversation re-parses only that history
  const hist = JSON.parse(h.store.get('chat_history_role-2'));
  hist.push({ role: 'assistant', text: '新未读', time: 1800000000000, mid: 'new-1' });
  h.store.set('chat_history_role-2', JSON.stringify(hist));
  h.resetCounts();
  poll.fn();
  assert.equal(h.counts().histParses, 1, 'only changed conversation re-parsed');
});

test('PERF-B3-3 notifier tick pauses while hidden and resumes on visible', () => {
  const h = makeNotifierHarness();
  const poll = h.intervals.find(i => i.ms === 1500);
  const hist = JSON.parse(h.store.get('chat_history_role-1'));
  hist.push({ role: 'assistant', text: '后台新消息', time: 1800000000000, mid: 'bg-1' });
  h.store.set('chat_history_role-1', JSON.stringify(hist));
  h.document.visibilityState = 'hidden'; h.document.hidden = true;
  h.resetCounts();
  poll.fn();
  assert.equal(h.counts().histParses, 0, 'hidden tick must not scan histories');
  h.document.visibilityState = 'visible'; h.document.hidden = false;
  (h.listeners.visibilitychange || []).forEach(fn => fn());
  assert.equal(h.counts().histParses, 1, 'visible again: catch-up tick runs');
});

/* ---------- desktop clock + composer input ---------- */
test('PERF-B3-4 desktop clock wakes per minute, not per second', () => {
  const index = read('index.html');
  assert.ok(!/setInterval\(tick, 1000\)/.test(index), '1s clock interval removed');
  assert.match(index, /60000 - \(Date\.now\(\) % 60000\)/, 'minute-boundary alignment');
});

test('PERF-B3-5 composer input layout is rAF-coalesced', () => {
  assert.match(detail, /fitInputFrame/, 'input handler coalesces forced layout per frame');
});

/* ---------- r21 runtime: windowed history + streaming tail paint ---------- */
function makeRuntimeHarness(n = 2000) {
  const store = new Map();
  const hist = Array.from({ length: n }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user', text: '消息 ' + i,
    time: 1700000000000 + i * 60000, mid: 'm' + i }));
  store.set('chat_history_r1', JSON.stringify(hist));
  store.set('ai_custom_characters', JSON.stringify([{ id: 'r1', name: '角色一' }]));
  store.set('phone_groups', '[]');
  store.set('myProfile', JSON.stringify({ name: '我' }));
  store.set('api_settings', JSON.stringify({ apiKey: 'test-key' }));
  let histParses = 0;
  const countingJSON = { parse: s => {
      if (typeof s === 'string' && s.length > 5000 && s.includes('"mid":"m')) histParses++;
      return JSON.parse(s);
    }, stringify: JSON.stringify };
  const timers = [];
  const rows = [];
  const streamEl = {
    scrollTop: 0, scrollHeight: 100000, clientHeight: 800,
    addEventListener: () => {},
    querySelectorAll: sel => (sel === '.msg' ? rows.filter(r => r.isConnected) : []),
  };
  let renderCalls = 0, scrollCalls = 0;
  const state = { page: 'chat', contact: '角色一', messages: {} };
  const sandbox = {
    console, JSON: countingJSON, Date, Math, Object, Array, String, Number, Boolean,
    Promise, Map, Set, URL, URLSearchParams,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null),
                    setItem: (k, v) => store.set(k, String(v)),
                    removeItem: k => store.delete(k) },
    document: { hidden: false, visibilityState: 'visible',
                getElementById: id => (id === 'chatStream' ? streamEl : null),
                addEventListener: () => {} },
    crypto: { randomUUID: () => 'uuid-' + Math.random() },
    __MAO_V21_R21_STATE__: state,
    renderChat: () => {
      renderCalls++;
      rows.forEach(r => { r.isConnected = false; });
      rows.length = 0;
      (state.messages[state.contact] || []).forEach(() => {
        const body = { innerHTML: '', isConnected: true };
        rows.push({ isConnected: true, dataset: {},
                    querySelector: sel => (sel === '.msg-body' ? body : null), body });
      });
    },
    scrollChat: () => { scrollCalls++; streamEl.scrollTop = streamEl.scrollHeight; },
    ChatHistoryAtomic: {
      appendManyIf: async (id, msgs) => {
        const list = JSON.parse(store.get('chat_history_' + id));
        list.push(...msgs); store.set('chat_history_' + id, JSON.stringify(list));
        return { ok: true };
      },
      replaceIfUnchanged: async (id, expected, next) => {
        store.set('chat_history_' + id, JSON.stringify(next)); return { ok: true };
      },
    },
    MAOMAOChatRoleContext: {
      buildSavedSourceEnvelope: () => ({ ok: true, expandedProtocol: 'protocol' }),
    },
    MAOMAOChatService: {
      sendTurnStream: async opts => {
        for (let i = 1; i <= 20; i++) {
          opts.onPaint('流式回复第 ' + i + ' 段\n第二行');
          // flush the 60ms paint timer each chunk
          const t = timers.splice(0); t.forEach(x => x.fn());
        }
        return { ok: true, streamResult: { ok: true, fullText: '流式回复第 20 段\n第二行' } };
      },
    },
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('shared/js/chat-v21-chat-runtime.js'), sandbox);
  return { sandbox, store, state, rows, streamEl, timers,
           api: sandbox.MaoV21Chat,
           counts: () => ({ histParses, renderCalls, scrollCalls }),
           resetCounts: () => { histParses = 0; renderCalls = 0; scrollCalls = 0; } };
}

test('PERF-B3-6 r21 refresh windows long history to latest page', () => {
  const h = makeRuntimeHarness(2000);
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  const views = h.state.messages['角色一'];
  assert.ok(views.length <= 200, 'only latest window rendered, got ' + views.length);
  assert.equal(views.at(-1).text, '消息 1999');
  assert.equal(views[0].text, '消息 1800');
});

test('PERF-B3-6 r21 loadOlder expands window preserving order, append/edit/delete stay correct', async () => {
  const h = makeRuntimeHarness(2000);
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  assert.equal(typeof h.api.loadOlderMessages, 'function');
  h.api.loadOlderMessages();
  let views = h.state.messages['角色一'];
  assert.equal(views.length, 400);
  assert.equal(views[0].text, '消息 1600');
  assert.equal(views.at(-1).text, '消息 1999');
  // append lands at tail without losing the expanded window
  const list = JSON.parse(h.store.get('chat_history_r1'));
  list.push({ role: 'assistant', text: '新回复', time: 1800000000000, mid: 'new' });
  h.store.set('chat_history_r1', JSON.stringify(list));
  h.api.refresh();
  views = h.state.messages['角色一'];
  assert.equal(views.at(-1).text, '新回复');
  // edit + hide through runtime mutation APIs
  await h.api.editMessage('new', '改过的回复');
  assert.equal(h.state.messages['角色一'].at(-1).text, '改过的回复');
  await h.api.hideMessage('new');
  assert.notEqual(h.state.messages['角色一'].at(-1).text, '改过的回复');
});

test('PERF-B3-6 r21 refresh does not re-parse unchanged history', () => {
  const h = makeRuntimeHarness(2000);
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  h.resetCounts();
  h.api.refresh(); h.api.refresh();
  assert.equal(h.counts().histParses, 0);
});

test('PERF-B3-7 streaming paint updates tail bubble without full re-render per chunk', async () => {
  const h = makeRuntimeHarness(2000);
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  h.resetCounts();
  const result = await h.api.sendText('你好');
  assert.equal(result.ok, true);
  const { renderCalls } = h.counts();
  assert.ok(renderCalls <= 4,
    '20 stream chunks must not rebuild the list 20 times, renderChat calls=' + renderCalls);
  const views = h.state.messages['角色一'];
  assert.equal(views.at(-1).text, '流式回复第 20 段\n第二行');
});

/* ---------- review P1-2: refresh/streaming must not yank history readers ---------- */
test('PERF-B3-8 refresh follows scroll only near bottom or when forced', () => {
  const h = makeRuntimeHarness(2000);
  h.api.open({ id: 'r1', name: '角色一' });
  h.streamEl.scrollTop = 0; // reading history, far from bottom
  h.resetCounts();
  h.api.refresh(); // plain refresh (edit/hide/favorite path)
  assert.equal(h.counts().scrollCalls, 0, 'refresh while reading history must not scroll');
  assert.equal(h.streamEl.scrollTop, 0, 'reading position preserved');
  h.streamEl.scrollTop = h.streamEl.scrollHeight - h.streamEl.clientHeight - 50;
  h.api.refresh();
  assert.equal(h.counts().scrollCalls, 1, 'near bottom: refresh follows');
  h.streamEl.scrollTop = 0;
  h.api.refresh({ forceBottom: true }); // opening / own send
  assert.equal(h.counts().scrollCalls, 2, 'forceBottom scrolls from anywhere');
});

test('PERF-B3-8 streaming first frame and clearPaint do not yank history readers', async () => {
  const h = makeRuntimeHarness(2000);
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  h.streamEl.scrollTop = 0;
  h.resetCounts();
  const result = await h.api.generate(); // first paint + clearPaint refresh
  assert.equal(result.reply.text, '流式回复第 20 段\n第二行');
  assert.equal(h.counts().scrollCalls, 0,
    'streaming first frame / finish must not scroll a history reader');
  assert.equal(h.streamEl.scrollTop, 0);
  // editing while scrolled up also stays put
  await h.api.editMessage('m1999', '改过的尾条');
  assert.equal(h.counts().scrollCalls, 0, 'edit refresh must not scroll');
  // near the bottom, the same flow follows
  h.streamEl.scrollTop = h.streamEl.scrollHeight - h.streamEl.clientHeight - 10;
  await h.api.generate();
  assert.ok(h.counts().scrollCalls > 0, 'near bottom: streaming follows');
});

test('PERF-B3-8 own send forces bottom even from history', async () => {
  const h = makeRuntimeHarness(2000);
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  h.streamEl.scrollTop = 0;
  h.resetCounts();
  await h.api.sendText('我发的');
  assert.ok(h.counts().scrollCalls >= 1, 'sending own message lands at bottom');
});

test('PERF-B3-8 streaming tail paint keeps view-model text in sync', async () => {
  const h = makeRuntimeHarness(2000);
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  let midStreamText = null;
  h.sandbox.MAOMAOChatService = {
    sendTurnStream: async opts => {
      opts.onPaint('第一段');
      h.timers.splice(0).forEach(t => t.fn()); // first frame: full render
      opts.onPaint('第一段第二段');
      h.timers.splice(0).forEach(t => t.fn()); // fast path: tail bubble only
      midStreamText = h.state.messages['角色一'].at(-1).text;
      return { ok: true, streamResult: { ok: true, fullText: '第一段第二段' } };
    },
  };
  await h.api.generate();
  assert.equal(midStreamText, '第一段第二段',
    'leaving/re-entering mid-stream must not show first-frame text');
});

/* ---------- review P1-1: selection/menu keyed by mid, not window index ---------- */
function lineOf(src, marker) {
  const a = src.indexOf(marker); assert.ok(a >= 0, 'marker missing: ' + marker);
  return src.slice(a, src.indexOf('\n', a));
}
function makeSelectionHarness() {
  const h = makeRuntimeHarness(2000);
  const r21 = read('chat/v21/r21.html');
  const bridge = read('shared/js/chat-v21-bridge.js');
  const sb = h.sandbox;
  let archiveRows = [];
  const selectionBar = { hidden: true, innerHTML: '' };
  sb.state = h.state;
  sb.$ = sel => (sel === '#chatSelection' ? selectionBar : { textContent: '' });
  sb.$$ = () => archiveRows;
  // Downstream effect boundaries, captured so forwarded menu actions can
  // be asserted on the message they actually landed on.
  const captures = { overlays: [], toasts: [], clipboard: [], quote: null,
                     translate: null, forward: null, innerVoice: null };
  const viewMidAt = i => (h.state.messages[h.state.contact] || [])[i]?.mid ?? null;
  sb.showOverlay = html => { captures.overlays.push(String(html)); };
  sb.closeOverlay = () => {};
  sb.toast = t => { captures.toasts.push(String(t)); };
  sb.esc = s => String(s); sb.closeBtn = '';
  sb.navigator = { clipboard: { writeText: t => {
    captures.clipboard.push(String(t)); return Promise.resolve(); } } };
  sb.setChatQuote = m => { captures.quote = m; };
  sb.translateChatMessage = i => { captures.translate = viewMidAt(i); };
  sb.r3Forward = i => { captures.forward = viewMidAt(i); };
  sb.showInnerVoice = i => { captures.innerVoice = viewMidAt(i); };
  sb.r12Allowed = () => true; sb.r12FavoriteIndex = () => -1;
  sb.confirmAction = (title, desc, cb) => cb();
  sb.reportChatError = () => {}; sb.syncFavorites = async () => {};
  sb.runtime = h.api;
  sb.document = {
    hidden: false, visibilityState: 'visible',
    getElementById: id => (id === 'chatStream' ? h.streamEl
      : id === 'editMessage' ? sb.__editInput : null),
    querySelectorAll: () => archiveRows.filter(r => r.dataset.selected === 'true'),
    addEventListener: () => {},
  };
  sb.__editInput = { value: '' };
  sb.renderChat = () => {
    archiveRows = (h.state.messages[h.state.contact] || []).map((m, i) => ({
      dataset: { archiveMessage: String(i) }, addEventListener: () => {},
    }));
    if (typeof sb.bindArchiveMessages === 'function') sb.bindArchiveMessages();
  };
  sb.scrollChat = () => { h.streamEl.scrollTop = h.streamEl.scrollHeight; };
  // Real r21 selection/menu code, extracted verbatim — including the real
  // messageAction/extraMessageAction the bridge forwards to.
  vm.runInContext([
    sliceBetween(r21, 'function messageMenu(i)', 'function saveMessage(i)'),
    sliceBetween(r21, 'const selectionKeyOf', 'function extraMatrixAction'),
    sliceBetween(r21, 'function extraMessageAction(i,a)', 'function forwardDemo'),
    lineOf(r21, 'function clearSelection'),
    lineOf(r21, 'function bindArchiveMessages'),
    lineOf(r21, 'function deleteSelected'),
  ].join('\n'), sb);
  sb.saveMessage = () => {};
  // Real bridge wrappers (saveMessage/messageAction/extra/deleteSelected).
  // The bridge is a 'use strict' IIFE in production, so the extraction must
  // carry strict mode too: in sloppy mode `arguments` aliases the parameters
  // and a wrapper that reassigns `index` but forwards `arguments` looks
  // correct here while landing on the stale index in production
  // (REVIEW-ROUND2 P1-1 residual).
  vm.runInContext("'use strict';\n" +
    sliceBetween(bridge, 'function activeViewMessage', 'var favoriteRecords'), sb);
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  const stored = () => JSON.parse(h.store.get('chat_history_r1'));
  return { h, sb, rows: () => archiveRows, stored, captures,
           views: () => h.state.messages['角色一'] };
}

test('PERF-B3-9 multi-select survives window expansion: delete hits chosen mid', async () => {
  const { h, sb, rows, stored, views } = makeSelectionHarness();
  assert.equal(views()[199].mid, 'm1999');
  sb.extraMessageAction(199, 7); // enter multi-select with m1999 chosen
  assert.equal(rows()[199].dataset.selected, 'true');
  h.api.loadOlderMessages(); // window expands: every index shifts by 200
  assert.equal(views().length, 400);
  assert.equal(views()[199].mid, 'm1799', 'index 199 now points elsewhere');
  assert.equal(rows()[199].dataset.selected, 'false',
    'selection must not re-point at m1799');
  assert.equal(rows()[399].dataset.selected, 'true', 'm1999 stays selected');
  sb.deleteSelected();
  await new Promise(r => setImmediate(r));
  const list = stored();
  assert.equal(list.find(m => m.mid === 'm1999').hiddenInV21, true,
    'chosen message hidden');
  assert.notEqual(list.find(m => m.mid === 'm1799').hiddenInV21, true,
    'message that drifted into the old index must not be hidden');
});

test('PERF-B3-9 multi-select survives append shift: delete hits chosen mid', async () => {
  const { h, sb, rows, stored, views } = makeSelectionHarness();
  sb.extraMessageAction(199, 7); // choose m1999, window full at 200
  const list = stored();
  list.push({ role: 'assistant', text: '新消息', time: 1800000000000, mid: 'm2000' });
  h.store.set('chat_history_r1', JSON.stringify(list));
  h.api.refresh(); // window slides: indices shift by -1
  assert.equal(views()[199].mid, 'm2000');
  assert.equal(rows()[199].dataset.selected, 'false');
  assert.equal(rows()[198].dataset.selected, 'true', 'm1999 still selected');
  sb.deleteSelected();
  await new Promise(r => setImmediate(r));
  const after = stored();
  assert.equal(after.find(m => m.mid === 'm1999').hiddenInV21, true);
  assert.notEqual(after.find(m => m.mid === 'm2000').hiddenInV21, true);
});

test('PERF-B3-9 menu action after window expansion hits captured mid', async () => {
  const { h, sb, stored, views } = makeSelectionHarness();
  sb.messageMenu(199); // menu opened on m1999
  h.api.loadOlderMessages(); // indices shift while menu is open
  assert.equal(views()[199].mid, 'm1799');
  sb.messageAction(199, 3); // DELETE from the stale-index menu
  await new Promise(r => setImmediate(r));
  const list = stored();
  assert.equal(list.find(m => m.mid === 'm1999').hiddenInV21, true,
    'menu delete hides the message the menu was opened on');
  assert.notEqual(list.find(m => m.mid === 'm1799').hiddenInV21, true);
});

test('PERF-B3-9 edit save after window expansion edits captured mid', async () => {
  const { h, sb, stored } = makeSelectionHarness();
  sb.messageMenu(199);
  h.api.loadOlderMessages();
  sb.__editInput.value = '编辑后的尾条';
  await sb.saveMessage(199);
  const list = stored();
  assert.equal(list.find(m => m.mid === 'm1999').text, '编辑后的尾条');
  assert.equal(list.find(m => m.mid === 'm1799').text, '消息 1799');
});

// REVIEW-ROUND2 P1-1 residual: actions the bridge forwards to the original
// r21 functions (everything except hide/recall/favorite-sync) must receive
// the re-located index, not the stale menu index. Each case opens the menu
// on m1999 at index 199, expands the window (+200, index 199 becomes
// m1799, m1999 moves to 399), then fires the action with the stale index.
function driftedMenuHarness() {
  const ctx = makeSelectionHarness();
  assert.equal(ctx.views()[199].mid, 'm1999');
  ctx.sb.messageMenu(199); // menu captures m1999
  ctx.h.api.loadOlderMessages(); // window expands while the menu is open
  assert.equal(ctx.views().length, 400);
  assert.equal(ctx.views()[199].mid, 'm1799', 'stale index now points elsewhere');
  assert.equal(ctx.views()[399].mid, 'm1999');
  ctx.captures.overlays.length = 0; // drop the menu overlay itself
  return ctx;
}

test('PERF-B3-9 forwarded copy/quote/edit-open/translate after expansion hit captured mid', () => {
  { // copy (0)
    const { sb, captures } = driftedMenuHarness();
    sb.messageAction(199, 0);
    assert.deepEqual(captures.clipboard, ['消息 1999'],
      'copy must copy the message the menu was opened on');
  }
  { // quote (1)
    const { sb, captures } = driftedMenuHarness();
    sb.messageAction(199, 1);
    assert.equal(captures.quote?.mid, 'm1999', 'quote must reference m1999');
  }
  { // edit open (2): editor loads captured text and saves by relocated index
    const { sb, captures } = driftedMenuHarness();
    sb.messageAction(199, 2);
    const html = captures.overlays.at(-1) || '';
    assert.ok(html.includes('消息 1999'), 'edit box loads m1999 text, got: ' + html);
    assert.ok(!html.includes('消息 1799'), 'edit box must not load m1799 text');
    assert.ok(html.includes('saveMessage(399)'),
      'edit save targets the relocated index, got: ' + html);
  }
  { // translate (10)
    const { sb, captures } = driftedMenuHarness();
    sb.messageAction(199, 10);
    assert.equal(captures.translate, 'm1999', 'translate must target m1999');
  }
});

test('PERF-B3-9 forwarded forward/rewrite/inner-voice/multi-select after expansion hit captured mid', async () => {
  { // forward (4), via messageAction dispatch into extraMessageAction
    const { sb, captures } = driftedMenuHarness();
    sb.messageAction(199, 4);
    assert.equal(captures.forward, 'm1999', 'forward must forward m1999');
  }
  { // rewrite open (5)
    const { sb, captures } = driftedMenuHarness();
    sb.messageAction(199, 5);
    const html = captures.overlays.at(-1) || '';
    assert.ok(html.includes('消息 1999'), 'rewrite box loads m1999 text, got: ' + html);
    assert.ok(!html.includes('消息 1799'), 'rewrite box must not load m1799 text');
    assert.ok(html.includes('saveMessage(399)'),
      'rewrite save targets the relocated index, got: ' + html);
  }
  { // inner voice (9)
    const { sb, captures } = driftedMenuHarness();
    sb.messageAction(199, 9);
    assert.equal(captures.innerVoice, 'm1999', 'inner voice must target m1999');
  }
  { // multi-select entry (7) via the menu: expansion first, then enter
    // selection — the selected row must be m1999, and DELETE then hides it,
    // not the message that drifted into the stale index.
    const { sb, rows, stored } = driftedMenuHarness();
    sb.messageAction(199, 7);
    assert.equal(rows()[399].dataset.selected, 'true', 'm1999 enters selection');
    assert.equal(rows()[199].dataset.selected, 'false',
      'm1799 must not be selected via the stale index');
    sb.deleteSelected();
    await new Promise(r => setImmediate(r));
    const list = stored();
    assert.equal(list.find(m => m.mid === 'm1999').hiddenInV21, true,
      'DELETE hides the message the menu was opened on');
    assert.notEqual(list.find(m => m.mid === 'm1799').hiddenInV21, true);
  }
  { // multi-select entry (7) called directly on extraMessageAction
    const { sb, rows } = driftedMenuHarness();
    sb.extraMessageAction(199, 7);
    assert.equal(rows()[399].dataset.selected, 'true', 'm1999 enters selection');
    assert.equal(rows()[199].dataset.selected, 'false');
  }
});

test('PERF-B3-9 mid-less menu target that left the window aborts instead of hitting drifted row', () => {
  { // sample row (no mid) captured, then expansion rebuilds the views and
    // the captured object is gone: the action must abort, not fall back to
    // the stale index.
    const { h, sb, captures, views } = makeSelectionHarness();
    views()[199] = { from: 'them', text: '样机行' };
    sb.messageMenu(199);
    h.api.loadOlderMessages();
    assert.equal(views()[199].mid, 'm1799');
    sb.messageAction(199, 0); // copy
    assert.deepEqual(captures.clipboard, [],
      'copy aborts when the captured mid-less row left the window');
    sb.extraMessageAction(199, 7); // multi-select entry
    assert.equal(sb.document.querySelectorAll().length, 0,
      'multi-select entry aborts too: nothing selected');
  }
  { // positive control: the same mid-less object still in the window after
    // the shift is found by identity and acted on.
    const { h, sb, captures, views } = makeSelectionHarness();
    const sample = { from: 'them', text: '样机行' };
    views()[199] = sample;
    sb.messageMenu(199);
    h.api.loadOlderMessages();
    views()[399] = sample; // object survived the shift at its new index
    sb.messageAction(199, 0);
    assert.deepEqual(captures.clipboard, ['样机行'],
      'mid-less row still present is relocated by object identity');
  }
});

/* ---------- review P2: moments fork, cache caps, window edges, cleanup retry ---------- */
test('PERF-B3-10 failed moments write does not fork cache from storage', () => {
  const h = makeRuntimeHarness(10);
  h.store.set('moments', JSON.stringify([{ id: 'p1', likes: 3, liked: false }]));
  assert.equal(h.api.listMoments()[0].likes, 3);
  const realSet = h.sandbox.localStorage.setItem;
  h.sandbox.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.throws(() => h.api.setMomentLike('p1', true), /QuotaExceeded/);
  h.sandbox.localStorage.setItem = realSet;
  const after = h.api.listMoments()[0];
  assert.equal(after.liked, false, 'no phantom like after failed write');
  assert.equal(after.likes, 3);
  assert.equal(JSON.parse(h.store.get('moments'))[0].likes, 3, 'storage untouched');
  // and a successful write still works afterwards
  assert.equal(h.api.setMomentLike('p1', true).ok, true);
  assert.equal(h.api.listMoments()[0].likes, 4);
});

test('PERF-B3-10 parse cache evicts histories beyond the retention cap', () => {
  const h = makeRuntimeHarness(2000);
  const chars = [{ id: 'r1', name: '角色一' }];
  for (let c = 0; c < 6; c++) {
    chars.push({ id: 'rx' + c, name: '角色x' + c });
    h.store.set('chat_history_rx' + c, JSON.stringify(Array.from({ length: 200 },
      (_, i) => ({ role: 'assistant', text: '消息 x' + i, time: i, mid: 'mx' + c + '-' + i }))));
  }
  h.store.set('ai_custom_characters', JSON.stringify(chars));
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  h.resetCounts();
  h.api.refresh();
  assert.equal(h.counts().histParses, 0, 'resident history served from cache');
  h.api.search('不存在的词xyz'); // scans (loads) every conversation history
  h.resetCounts();
  h.api.refresh();
  assert.ok(h.counts().histParses >= 1,
    'search must not pin every history: r1 was evicted and re-parsed');
});

test('PERF-B3-10 non-scrollable window auto-expands; reopen resets window', () => {
  const h = makeRuntimeHarness(2000);
  h.sandbox.renderChat = () => {
    // 3px per row: latest 200 rows = 600px < 800px viewport, not scrollable
    h.streamEl.scrollHeight = (h.state.messages['角色一'] || []).length * 3;
  };
  h.api.open({ id: 'r1', name: '角色一' });
  h.api.refresh();
  assert.equal(h.api.viewWindowInfo().shown, 400,
    'window expands until the stream can scroll (older history reachable)');
  h.api.open({ id: 'r1', name: '角色一' }); // reopen same conversation
  h.sandbox.renderChat = () => { h.streamEl.scrollHeight = 100000; };
  h.api.refresh();
  assert.equal(h.api.viewWindowInfo().shown, 200,
    'reopening resets to the latest page');
});

test('PERF-B3-10 visible-list cache hit retries a failed history cleanup', () => {
  const h = makeVisibleListHarness(); // history has reasoning to strip
  h.api.computeVisibleList();
  assert.equal(h.cleanups(), 1, 'first compute schedules cleanup');
  h.api.computeVisibleList(); // cache hit, bytes unchanged (save failed)
  assert.equal(h.cleanups(), 2, 'cache hit must retry the pending cleanup');
});
