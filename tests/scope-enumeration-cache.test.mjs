import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Historic dual-prefix data stays readable with one canonical runtime; old URL marker is compatibility only.
// Verifies the enumeration cache: correctness under mutation + scan count.
const accountSource = readFileSync(new URL('../account/account-scope.js', import.meta.url), 'utf8');
const sharedSource = readFileSync(new URL('../shared/js/mao-account-scope.js', import.meta.url), 'utf8');
const A = 'MAO-AAAAAAAAAAAA';
const P = '__mao_account_v1__' + A + '__';

function countingStorage(seed) {
  const values = new Map(Object.entries(seed));
  const stats = { keyCalls: 0 };
  return {
    stats,
    get length() { return values.size; },
    key(i) { stats.keyCalls++; return [...values.keys()][i] ?? null; },
    getItem(k) { return values.has(String(k)) ? values.get(String(k)) : null; },
    setItem(k, v) { values.set(String(k), String(v)); },
    removeItem(k) { values.delete(String(k)); },
    clear() { values.clear(); },
    raw: values
  };
}

function doubleWrapped(seed,canonicalOnly=false) {
  const local = countingStorage(seed);
  const session = countingStorage({});
  const listeners = {};
  const win = {
    localStorage: local,
    sessionStorage: session,
    indexedDB: { open: () => ({}), deleteDatabase: () => ({}), databases: () => Promise.resolve([]) },
    caches: { open: async () => ({}), delete: async () => true, has: async () => false, keys: async () => [], match: async () => null },
    location: { origin: 'https://example.test', href: 'https://example.test/', replace() {} },
    fetch: () => Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ account: { id: A, role: 'user', status: 'active' } })
    }),
    Headers: globalThis.Headers,
    URL: globalThis.URL,
    AbortController: globalThis.AbortController,
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout, clearTimeout,
    addEventListener: (name, fn) => { (listeners[name] ||= []).push(fn); },
    stop() {}
  };
  win.window = win;
  const document = {
    querySelector(sel) {
      if (sel.includes('mao-account-id')) return { content: A };
      if (sel.includes('mao-account-role')) return { content: 'user' };
      if (canonicalOnly && sel.includes('mao-storage-generation')) return { content: 'dual-v1' };
      return null;
    },
    addEventListener() {},
    open() {}, write() {}, close() {}
  };
  const ctx = { window: win, document, console, Promise, Symbol, Proxy, Reflect, Object, Array, String, Number, JSON, Error, Date };
  ctx.globalThis = win;
  if(!canonicalOnly)runInNewContext(accountSource, ctx, { filename: 'account-scope.js' });
  runInNewContext(sharedSource, ctx, { filename: 'mao-account-scope.js' });
  return { win, local, listeners };
}

function seed(n) {
  const out = {};
  for (let i = 0; i < n; i++) out[P + P + 'key_' + i] = 'v' + i;
  out[P + 'chat_history_legacy'] = 'blind';       // single generation: invisible
  out['unscoped'] = 'x';
  return out;
}

test('double wrap: enumeration sees double generation only, legacy stays blind', () => {
  const { win } = doubleWrapped(seed(5));
  assert.equal(win.localStorage.length, 5);
  assert.equal(win.localStorage.getItem('chat_history_legacy'), null);
  assert.equal(win.localStorage.getItem('key_3'), 'v3');
  assert.deepEqual(Object.keys(win.localStorage).sort(),
    ['key_0', 'key_1', 'key_2', 'key_3', 'key_4']);
});

test('enumeration is cached: repeated length/key/Object.keys do not rescan', () => {
  const { win, local } = doubleWrapped(seed(200));
  Object.keys(win.localStorage); // warm both layers
  const warm = local.stats.keyCalls;
  for (let round = 0; round < 5; round++) {
    assert.equal(win.localStorage.length, 200);
    for (let i = 0; i < 200; i++) win.localStorage.key(i);
    Object.keys(win.localStorage);
  }
  assert.equal(local.stats.keyCalls, warm, 'cached enumeration must not call native key() again');
});

test('cache invalidation: add/remove/clear/value-write/storage-event', () => {
  const { win, local, listeners } = doubleWrapped(seed(3));
  const ls = win.localStorage;
  assert.equal(ls.length, 3);
  ls.setItem('key_new', 'n');
  assert.equal(ls.length, 4);
  assert.ok(Object.keys(ls).includes('key_new'));
  ls.setItem('key_new', 'n2'); // value-only write
  assert.equal(ls.getItem('key_new'), 'n2');
  assert.equal(ls.length, 4);
  ls.removeItem('key_new');
  assert.equal(ls.length, 3);
  assert.equal(ls.getItem('key_new'), null);
  // Other tab adds a key (same native length change + storage event).
  local.raw.set(P + P + 'key_other_tab', 't');
  (listeners.storage || []).forEach(fn => fn({
    storageArea: local, key: P + P + 'key_other_tab', stopImmediatePropagation() {}
  }));
  assert.equal(ls.length, 4);
  assert.equal(ls.getItem('key_other_tab'), 't');
  // Same-count swap in another tab: length guard alone would miss it,
  // the storage event bust must catch it.
  local.raw.delete(P + P + 'key_other_tab');
  local.raw.set(P + P + 'key_swapped', 's');
  (listeners.storage || []).forEach(fn => fn({
    storageArea: local, key: P + P + 'key_swapped', stopImmediatePropagation() {}
  }));
  assert.ok(Object.keys(ls).includes('key_swapped'));
  assert.ok(!Object.keys(ls).includes('key_other_tab'));
  ls.clear();
  assert.equal(ls.length, 0);
  // clear() only removes this account's visible generation; legacy blind
  // data and unscoped keys are untouched (no silent destruction).
  assert.equal(local.raw.get(P + 'chat_history_legacy'), 'blind');
  assert.equal(local.raw.get('unscoped'), 'x');
});

test('single canonical runtime preserves the exact deployed dual physical generation; single-generation evidence remains intact',()=>{
  const {win,local}=doubleWrapped(seed(4),true);
  assert.deepEqual(Object.keys(win.localStorage).sort(),['key_0','key_1','key_2','key_3']);
  assert.equal(win.localStorage.getItem('key_1'),'v1');
  assert.equal(win.localStorage.getItem('chat_history_legacy'),null);
  win.localStorage.setItem('chat_history_role','history');
  assert.equal(local.raw.get(P+P+'chat_history_role'),'history');
  assert.equal(local.raw.get(P+'chat_history_legacy'),'blind','previously invisible generation remains untouched, no silent merge');
  win.localStorage.removeItem('chat_history_role');assert.equal(local.raw.has(P+P+'chat_history_role'),false);
  assert.equal(local.raw.get('unscoped'),'x');
});
