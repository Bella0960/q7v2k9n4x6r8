import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../shared/js/mao-storage-diagnostic.js', import.meta.url), 'utf8');
const ctx = { console, Date, Promise };
ctx.globalThis = ctx;
runInNewContext(source, ctx, { filename: 'mao-storage-diagnostic.js' });
const diag = ctx.MAOMAOStorageDiagnostic;
assert.ok(diag, 'diagnostic module must expose MAOMAOStorageDiagnostic');

const A = 'MAO-AAAAAAAAAAAA';
const B = 'MAO-BBBBBBBBBBBB';
const p = (id) => diag.prefixFor(id);

test('SINGLE_BLIND: only single-generation legacy data, all invisible', () => {
  const r = diag.scanNamespace({
    localStorage: { [p(A) + 'chat_history_r1']: '[{"mid":"1"}]', [p(A) + 'myProfile']: '{}' },
    indexedDB: [p(A) + 'maomao-assets']
  }, { accountId: A });
  assert.equal(r.verdict, 'SINGLE_BLIND');
  assert.equal(r.blindSingle, 2);
  assert.equal(r.blindChatHistories, 1);
  assert.equal(r.blindIndexedDB, 1);
  assert.equal(r.visibleViaProxy, 0);
});

test('DUAL_GENERATION: conflicts classified identical vs diverged, blind quantified', () => {
  const r = diag.scanNamespace({
    localStorage: {
      [p(A) + 'chat_history_r1']: 'same',
      [p(A) + p(A) + 'chat_history_r1']: 'same',
      [p(A) + 'chat_history_r2']: 'old',
      [p(A) + p(A) + 'chat_history_r2']: 'newer-longer',
      [p(A) + p(A) + 'settings_x']: '1'
    },
    indexedDB: []
  }, { accountId: A });
  assert.equal(r.verdict, 'DUAL_GENERATION');
  assert.equal(r.blindSingle, 2);
  assert.equal(r.visibleViaProxy, 3);
  const byKey = Object.fromEntries(r.conflicts.map(c => [c.logical, c.identical]));
  assert.deepEqual(byKey, { chat_history_r1: true, chat_history_r2: false });
});

test('DOUBLE_ONLY and UNSCOPED_ONLY are not flagged as blind', () => {
  const dbl = diag.scanNamespace(
    { localStorage: { [p(A) + p(A) + 'a']: '1' }, indexedDB: [] }, { accountId: A });
  assert.equal(dbl.verdict, 'DOUBLE_ONLY');
  assert.equal(dbl.blindSingle, 0);
  const empty = diag.scanNamespace({ localStorage: {}, indexedDB: [] }, { accountId: A });
  assert.equal(empty.verdict, 'UNSCOPED_ONLY');
  const admin = diag.scanNamespace(
    { localStorage: { chat_history_r1: 'x', [p(A) + 'chat_history_r2']: 'y' }, indexedDB: [] },
    { accountId: A, role: 'super_admin' });
  // super_admin seat: prefixed keys are someone else's; verdict must say so
  // instead of claiming UNSCOPED_ONLY.
  assert.equal(admin.verdict, 'FOREIGN_PRESENT');
  assert.equal(admin.counts['foreign-prefixed'], 1);
  assert.equal(admin.blindSingle, 0);
});

test('ANOMALY: over-nested keys; other-account names never reported', () => {
  const r = diag.scanNamespace({
    localStorage: {
      [p(B) + 'chat_history_secret_role']: 'private',
      [p(A) + p(A) + p(A) + 'deep']: 'x'
    },
    indexedDB: [p(B) + 'maomao-assets']
  }, { accountId: A });
  assert.equal(r.verdict, 'ANOMALY');
  assert.equal(r.counts['other-account'], 1);
  assert.equal(r.idbCounts['other-account'], 1);
  const serialized = JSON.stringify(r);
  assert.ok(!serialized.includes('secret_role'), 'other account logical names must not leak');
  assert.ok(!serialized.includes('private'), 'values must never appear in the report');
});

test('read-only: frozen snapshot does not throw and is not mutated', () => {
  const ls = Object.freeze({ [p(A) + 'chat_history_r1']: '[{"text":"你好"}]' });
  const snapshot = Object.freeze({ localStorage: ls, indexedDB: Object.freeze([]) });
  const r = diag.scanNamespace(snapshot, { accountId: A });
  assert.equal(r.verdict, 'SINGLE_BLIND');
  assert.deepEqual(Object.keys(ls), [p(A) + 'chat_history_r1']);
  assert.ok(!JSON.stringify(r).includes('你好'), 'report must not contain message content');
});

test('includeBlindValues returns only this account single-generation values', () => {
  const r = diag.scanNamespace({
    localStorage: {
      [p(A) + 'chat_history_r1']: 'blind-value',
      [p(A) + p(A) + 'chat_history_r1']: 'visible-value',
      [p(B) + 'chat_history_r9']: 'other-value',
      unscoped_key: 'unscoped-value'
    },
    indexedDB: []
  }, { accountId: A, includeBlindValues: true });
  assert.equal(JSON.stringify(r.blindValues), JSON.stringify({ chat_history_r1: 'blind-value' }));
});

test('peel handles encoded account ids and stops at non-prefix keys', () => {
  // vm realm objects: compare structurally via JSON
  assert.equal(JSON.stringify(diag.peel(p(A) + p(A) + 'k')), JSON.stringify({ layers: [A, A], logical: 'k' }));
  assert.equal(JSON.stringify(diag.peel('chat_history_x')), JSON.stringify({ layers: [], logical: 'chat_history_x' }));
  assert.equal(diag.prefixFor(A), '__mao_account_v1__' + A + '__');
});

test('M2 verdict: single-generation IndexedDB counts as blind', () => {
  // Double-generation LS + single-generation IDB: not self-consistent.
  const dual = diag.scanNamespace({
    localStorage: { [p(A) + p(A) + 'chat_history_r1']: 'visible' },
    indexedDB: [p(A) + 'maomao-assets', p(A) + 'maomao-media-store']
  }, { accountId: A });
  assert.equal(dual.verdict, 'DUAL_GENERATION');
  assert.equal(dual.blindSingle, 0);
  assert.equal(dual.blindIndexedDB, 2);
  // Only single-generation IDB: account looks empty, data invisible.
  const blind = diag.scanNamespace({
    localStorage: {},
    indexedDB: [p(A) + 'maomao-assets']
  }, { accountId: A });
  assert.equal(blind.verdict, 'SINGLE_BLIND');
  assert.equal(blind.blindIndexedDB, 1);
  // Single LS + double IDB is also dual generation.
  const mixed = diag.scanNamespace({
    localStorage: { [p(A) + 'chat_history_r1']: 'old' },
    indexedDB: [p(A) + p(A) + 'maomao-assets']
  }, { accountId: A });
  assert.equal(mixed.verdict, 'DUAL_GENERATION');
});

test('M3 super_admin report never leaks other accounts key names', () => {
  const r = diag.scanNamespace({
    localStorage: {
      [p(B) + 'chat_history_secretrole']: 'private',
      [p(B) + p(B) + 'myProfile']: '{}'
    },
    indexedDB: [p(B) + 'maomao-assets']
  }, { accountId: A, role: 'super_admin' });
  assert.equal(r.verdict, 'FOREIGN_PRESENT');
  assert.equal(r.counts['foreign-prefixed'], 2);
  assert.equal(r.idbCounts['foreign-prefixed'], 1);
  const serialized = JSON.stringify(r);
  assert.ok(!serialized.includes('secretrole'), 'logical names must not leak');
  assert.ok(!serialized.includes('myProfile'), 'logical names must not leak');
  assert.ok(!serialized.includes('maomao-assets'), 'IDB physical names must not leak');
  assert.ok(!serialized.includes(B), 'other account ids must not leak');
  assert.ok(!serialized.includes('private'), 'values must never appear');
});

test('shared-device coexistence is not ANOMALY and does not mask DUAL_GENERATION', () => {
  const r = diag.scanNamespace({
    localStorage: {
      [p(A) + 'chat_history_r1']: 'old',
      [p(A) + p(A) + 'chat_history_r1']: 'new',
      [p(B) + p(B) + 'chat_history_r9']: 'other',
      [p(B) + 'settings_x']: 'other-single'
    },
    indexedDB: [p(B) + p(B) + 'maomao-assets']
  }, { accountId: A });
  assert.equal(r.verdict, 'DUAL_GENERATION');
  assert.equal(r.otherAccountCoexistence, true);
  assert.equal(r.counts['other-account'], 2);
  // Mixed prefixes stacked on one key remain an isolation anomaly.
  const mixed = diag.scanNamespace({
    localStorage: { [p(A) + p(B) + 'chat_history_r1']: 'x' },
    indexedDB: []
  }, { accountId: A });
  assert.equal(mixed.verdict, 'ANOMALY');
});

test('M5 IDB enumeration unknown: blindIndexedDB is null, clean verdict withheld', () => {
  const r = diag.scanNamespace({
    localStorage: { [p(A) + p(A) + 'chat_history_r1']: 'visible' },
    indexedDB: null, indexedDBUnknown: true
  }, { accountId: A });
  assert.equal(r.idbEnumeration, 'unknown');
  assert.equal(r.blindIndexedDB, null);
  assert.equal(r.verdict, 'IDB_UNKNOWN');
  // A blind spot already proven by LS still reports as such.
  const blind = diag.scanNamespace({
    localStorage: { [p(A) + 'chat_history_r1']: 'old' },
    indexedDB: null, indexedDBUnknown: true
  }, { accountId: A });
  assert.equal(blind.verdict, 'SINGLE_BLIND');
  assert.equal(blind.blindIndexedDB, null);
});

test('unscoped legacy is flagged even when verdict is DOUBLE_ONLY', () => {
  const r = diag.scanNamespace({
    localStorage: { [p(A) + p(A) + 'a']: '1', legacy_key: 'x' },
    indexedDB: []
  }, { accountId: A });
  assert.equal(r.verdict, 'DOUBLE_ONLY');
  assert.equal(r.hasUnscopedLegacy, true);
  assert.equal(r.counts.unscoped, 1);
});

test('blindValues keeps a logical key literally named __proto__', () => {
  const r = diag.scanNamespace({
    localStorage: {
      [p(A) + '__proto__']: 'proto-value',
      [p(A) + 'chat_history_r1']: 'chat-value'
    },
    indexedDB: []
  }, { accountId: A, includeBlindValues: true });
  assert.equal(r.blindSingle, 2);
  assert.deepEqual(Object.keys(r.blindValues).sort(), ['__proto__', 'chat_history_r1']);
  assert.equal(r.blindValues['__proto__'], 'proto-value');
  assert.ok(JSON.stringify(r.blindValues).includes('proto-value'));
});

/* collectPhysicalSnapshot against a fake iframe document. */
function collector(win, { load = true } = {}) {
  const c = { console, Date, Promise, setTimeout, clearTimeout };
  c.globalThis = c;
  c.document = {
    body: {
      appendChild(frame) {
        frame.contentWindow = win;
        if (load) queueMicrotask(() => frame.onload && frame.onload());
      }
    },
    createElement() {
      return { style: {}, setAttribute() {}, remove() {} };
    }
  };
  runInNewContext(source, c, { filename: 'mao-storage-diagnostic.js' });
  return c.MAOMAOStorageDiagnostic;
}
const nativeLs = (entries) => ({
  length: Object.keys(entries).length,
  key: (i) => Object.keys(entries)[i] ?? null,
  getItem: (k) => entries[k] ?? null
});

test('M5 collect: databases() rejection resolves IDB-unknown, not empty', async () => {
  const d = collector({
    localStorage: nativeLs({ k1: 'v1' }),
    indexedDB: { databases: () => Promise.reject(new Error('blocked')) }
  });
  const snap = await d.collectPhysicalSnapshot();
  assert.equal(snap.indexedDB, null);
  assert.equal(snap.indexedDBUnknown, true);
  assert.equal(snap.localStorage.k1, 'v1');
  const report = d.scanNamespace(snap, { accountId: A });
  assert.equal(report.blindIndexedDB, null);
  assert.equal(report.verdict, 'IDB_UNKNOWN');
});

test('M5 collect: databases() unsupported resolves IDB-unknown', async () => {
  const d = collector({ localStorage: nativeLs({}), indexedDB: {} });
  const snap = await d.collectPhysicalSnapshot();
  assert.equal(snap.indexedDB, null);
  assert.equal(snap.indexedDBUnknown, true);
});

test('M5 collect: databases() success enumerates names', async () => {
  const d = collector({
    localStorage: nativeLs({}),
    indexedDB: { databases: () => Promise.resolve([{ name: 'db1' }, { name: 'db2' }]) }
  });
  const snap = await d.collectPhysicalSnapshot();
  assert.deepEqual([...snap.indexedDB], ['db1', 'db2']);
  assert.equal(snap.indexedDBUnknown, false);
});

test('M5 collect: frame that never loads times out instead of hanging', async () => {
  const d = collector(
    { localStorage: nativeLs({}), indexedDB: {} }, { load: false });
  await assert.rejects(
    d.collectPhysicalSnapshot({ timeoutMs: 20 }), /timed out/);
});

test('the browser diagnostic cannot export a foreign account by overriding scan options', async () => {
  const reads=[];
  const ls=nativeLs({[p(A)+'a']:'one',[p(B)+'b']:'two'});
  const get=ls.getItem;
  ls.getItem=k=>{reads.push(k);return get(k);};
  const win={__MAO_ACCOUNT_SCOPE__:{accountId:A,role:'user',ready:true},document:{
    body:{appendChild(frame){frame.contentWindow={localStorage:ls};queueMicrotask(()=>frame.onload());}},
    createElement(){return {style:{},setAttribute(){},remove(){}};}
  }};
  runInNewContext(source,{window:win,Promise,setTimeout,clearTimeout});
  const api=win.MAOMAOStorageDiagnostic;
  assert.equal(api.collectPhysicalSnapshot,undefined);
  const r=await api.scanCurrentPage({accountId:B,includeBlindValues:true});
  assert.equal(r.accountId,A);
  assert.deepEqual(reads,[p(A)+'a']);
  assert.equal(r.blindValues.b,undefined);
  win.__MAO_ACCOUNT_SCOPE__.ready=false;
  await assert.rejects(api.scanCurrentPage(),/unavailable/);
});

test('active mask diagnostic uses scoped logical storage and never opens raw cross-identity frame',async()=>{
 const scope={ready:true,accountId:'MAO-AAAAAAAAAAAA',role:'user',maskId:'new_mask',legacyMaskId:'old_mask'};
 const storage={length:1,key:()=> 'chat_history_own',getItem:()=> 'own'};
 const win={__MAO_ACCOUNT_SCOPE__:scope,localStorage:storage,indexedDB:{databases:async()=>[{name:'own_db'}]},document:{createElement(){throw Error('raw frame forbidden')}}};
 runInNewContext(source,{window:win,Date,Promise,Object,Array,Set,encodeURIComponent,decodeURIComponent});
 const report=await win.MAOMAOStorageDiagnostic.scanCurrentPage({includeBlindValues:true});
 assert.equal(report.maskScope,true);assert.equal(report.visibleViaProxy,1);assert.equal(report.blindSingle,0);
 assert.equal(report.blindValues,undefined);assert.equal(report.buckets.double[0].logical,'chat_history_own');
 scope.maskId='old_mask';
 const legacy=await win.MAOMAOStorageDiagnostic.scanCurrentPage({includeBlindValues:true});
 assert.equal(legacy.legacyBlindExcluded,true);assert.equal(legacy.blindSingle,null);assert.equal(legacy.blindIndexedDB,null);
});
