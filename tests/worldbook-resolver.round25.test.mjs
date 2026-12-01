import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MODE = 'repo';
const source = readFileSync(resolve(root, 'shared/js/phone/worldbook-resolver.js'), 'utf8');

function createResolver(storageData = {}, opts = {}) {
  const data = new Map(Object.entries(storageData));
  const storage = {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); }
  };
  if (opts.throwOnGet) storage.getItem = () => { throw new Error('storage-read-error'); };
  const sandbox = { window: {}, Date, JSON, Array, String, Number, Object, console };
  sandbox.window.localStorage = storage;
  runInNewContext(source, sandbox);
  return { resolver: sandbox.window.WorldbookResolver, data, storage };
}

const idOf = (r) => Array.from(r.books).filter(b => b && typeof b === 'object').map(b => String(b.id));
const j = JSON.stringify;

const G = { id: 'g', title: 'global', scope: 'global', content: 'common' };
const LEGACY = { id: 'legacy', title: 'legacy-no-scope', content: 'old' };
const LA = { id: 'la', title: 'local-A', scope: 'local', content: 'A private' };
const LB = { id: 'lb', title: 'local-B', scope: 'local', content: 'B private' };
const LIB = [G, LEGACY, LA, LB];

/* ---------- 派工列出的核心场景（现有基线已覆盖的回归） ---------- */

test('global + legacy-no-scope always apply', () => {
  const { resolver } = createResolver();
  const r = resolver.resolve({ books: LIB, contactId: 'role_a' });
  assert.deepEqual(idOf(r), ['g', 'legacy']);
});

test('local book never leaks to a role that did not mount it', () => {
  const { resolver } = createResolver({ 'chat_worldbooks_role_a': j(['la']) });
  assert.ok(!idOf(resolver.resolve({ books: LIB, contactId: 'role_b' })).includes('la'));
});

test('mounted local injected; corrupt / empty / object forms', () => {
  const a = createResolver({ 'chat_worldbooks_role_a': j(['la']) });
  assert.deepEqual(idOf(a.resolver.resolve({ books: LIB, contactId: 'role_a' })), ['g', 'legacy', 'la']);
  const b = createResolver({ 'chat_worldbooks_role_a': '[]' });
  assert.deepEqual(idOf(b.resolver.resolve({ books: LIB, contactId: 'role_a' })), ['g', 'legacy']);
  const c = createResolver({ 'chat_worldbooks_role_a': j({ worldbookIds: ['la'] }) });
  assert.deepEqual(idOf(c.resolver.resolve({ books: LIB, contactId: 'role_a' })), ['g', 'legacy', 'la']);
  const d = createResolver({ 'chat_worldbooks_role_a': 'not-json{' });
  assert.deepEqual(idOf(d.resolver.resolve({ books: LIB, contactId: 'role_a' })), ['g', 'legacy']);
});

test('group speaker isolation: only speaking member own local book merges', () => {
  const { resolver } = createResolver({
    'chat_worldbooks_g1': j(['la']),
    'chat_worldbooks_role_c': j(['lb'])
  });
  const r = resolver.resolve({ books: LIB, contactId: 'g1', speakerContactId: 'role_c' });
  assert.deepEqual(idOf(r), ['g', 'legacy', 'la', 'lb']);
  assert.equal(r.diagnostics.boundBy, 'both');
});

/* ---------- 本轮实际修复目标：基线失败场景 ---------- */

test('R25-01 disabled global book (enabled:false) must NOT be injected', () => {
  const disabled = { id: 'disabled_global', title: 'off', scope: 'global', enabled: false, content: 'hidden' };
  const { resolver } = createResolver();
  const r = resolver.resolve({ books: [G, disabled], contactId: 'role_a' });
  assert.ok(!idOf(r).includes('disabled_global'), 'enabled:false 的书不得进入注入');
  assert.deepEqual(idOf(r), ['g']);
});

test('R25-02 disabled local book (enabled:false) must NOT be injected even if mounted', () => {
  const disabled = { id: 'disabled_local', title: 'off-local', scope: 'local', enabled: false, content: 'hidden' };
  const { resolver } = createResolver({ 'chat_worldbooks_role_a': j(['disabled_local']) });
  const r = resolver.resolve({ books: [G, disabled], contactId: 'role_a' });
  assert.ok(!idOf(r).includes('disabled_local'));
});

test('R25-03 object-form mount with enabled:false is explicit opt-out (match RoleWorldbookBindings)', () => {
  const { resolver } = createResolver({
    'chat_worldbooks_role_a': j({ enabled: false, worldbookIds: ['la'] })
  });
  const r = resolver.resolve({ books: [G, LA], contactId: 'role_a' });
  assert.ok(!idOf(r).includes('la'), '显式禁用的 legacy 挂载对象不得放出局部书');
  assert.deepEqual(idOf(r), ['g']);
});

test('R25-04 duplicate book ids in the library injected only once', () => {
  const dup = { id: 'g', title: 'global-copy', scope: 'global', content: 'dup' };
  const { resolver } = createResolver();
  const r = resolver.resolve({ books: [G, dup, LA], contactId: 'role_a' });
  assert.equal(idOf(r).filter(id => id === 'g').length, 1, '同一 id 的重复书只注入一次');
});

test('R25-05 readBindings throwing must fail closed to global-only (no throw)', () => {
  const { resolver } = createResolver({}, { throwOnGet: true });
  let r;
  assert.doesNotThrow(() => { r = resolver.resolve({ books: LIB, contactId: 'role_a' }); });
  assert.deepEqual(idOf(r), ['g', 'legacy']);
  assert.equal(r.diagnostics.bindingState, 'corrupt');
});

test('R25-06 readBindings returning a Promise (async late result) fails closed', () => {
  const { resolver } = createResolver();
  const r = resolver.resolve({
    books: LIB,
    contactId: 'role_a',
    readBindings: () => Promise.resolve({ state: 'bound', ids: ['la'] })
  });
  assert.deepEqual(idOf(r), ['g', 'legacy'], '异步迟到结果不得当作已挂载');
});

test('R25-07 switch role / account on same resolver instance stays isolated', () => {
  const { resolver } = createResolver({
    'chat_worldbooks_role_a': j(['la']),
    'chat_worldbooks_role_b': j(['lb'])
  });
  const a = resolver.resolve({ books: LIB, contactId: 'role_a' });
  const b = resolver.resolve({ books: LIB, contactId: 'role_b' });
  const aAgain = resolver.resolve({ books: LIB, contactId: 'role_a' });
  assert.deepEqual(idOf(a), ['g', 'legacy', 'la']);
  assert.deepEqual(idOf(b), ['g', 'legacy', 'lb']);
  assert.deepEqual(idOf(aAgain), ['g', 'legacy', 'la'], '切换角色后旧挂载不得残留');
});

test('R25-08 no identity inference from display name', () => {
  // Two roles share the same display name; only the exact contactId binding counts.
  const { resolver } = createResolver({ 'chat_worldbooks_id_b': j(['lb']) });
  const r = resolver.resolve({
    books: [G, LA, LB],
    contactId: 'id_a',
    readBindings: (cid) => cid === 'id_b' ? { state: 'bound', ids: ['lb'] }
      : (cid === 'id_a' ? { state: 'missing', ids: [] } : { state: 'corrupt', ids: [] })
  });
  assert.ok(!idOf(r).includes('lb'), '不得按显示名推断身份而读取其他 id 的挂载');
});

test('R25-09 unchanged input library is not mutated', () => {
  const lib = LIB.slice();
  const before = j(lib);
  const { resolver } = createResolver({ 'chat_worldbooks_role_a': j(['la']) });
  resolver.resolve({ books: lib, contactId: 'role_a' });
  assert.equal(j(lib), before, '解析不得改写原始世界书数据');
});
