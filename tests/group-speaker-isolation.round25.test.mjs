import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(resolve(root, 'shared/js/phone/worldbook-resolver.js'), 'utf8');

function createResolver(storageData = {}) {
  const data = new Map(Object.entries(storageData));
  const storage = {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); }
  };
  const sandbox = { window: {}, Date, JSON, Array, String, Number, Object, console };
  sandbox.window.localStorage = storage;
  runInNewContext(source, sandbox);
  return { resolver: sandbox.window.WorldbookResolver, data };
}

const ids = (r) => Array.from(r.books).map(b => String(b.id));
const j = JSON.stringify;

// 一个群 + 三个普通角色，各自有私有局部书，另有一本全局书。
const BOOKS = [
  { id: 'g_common', title: '公共', scope: 'global', content: '公共背景' },
  { id: 'la', title: 'A私有', scope: 'local', content: 'A的秘密' },
  { id: 'lb', title: 'B私有', scope: 'local', content: 'B的秘密' },
  { id: 'lc', title: 'C私有', scope: 'local', content: 'C的秘密' },
  { id: 'g_shared', title: '群共享', scope: 'local', content: '群内共享设定' }
];

test('G1 群成员轮流发言：每轮只带入该发言者自己的局部书', () => {
  const { resolver } = createResolver({
    chat_worldbooks_g1: j(['g_shared']),
    chat_worldbooks_role_a: j(['la']),
    chat_worldbooks_role_b: j(['lb']),
    chat_worldbooks_role_c: j(['lc'])
  });
  const turnA = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'role_a' });
  const turnB = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'role_b' });
  const turnC = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'role_c' });

  /* R54 起统一为「显式挂载」契约：global 书与 local 书一样，未挂载就不注入。
     群挂载 g_shared，本轮发言者额外带入自己的局部书。 */
  assert.deepEqual(ids(turnA), ['la', 'g_shared']);
  assert.deepEqual(ids(turnB), ['lb', 'g_shared']);
  assert.deepEqual(ids(turnC), ['lc', 'g_shared']);

  // 关键隔离断言：任何一轮都不得出现其他成员的私有书
  for (const [turn, own, others] of [
    [turnA, 'la', ['lb', 'lc']],
    [turnB, 'lb', ['la', 'lc']],
    [turnC, 'lc', ['la', 'lb']]
  ]) {
    assert.ok(ids(turn).includes(own), '发言者自己的书必须在场');
    for (const other of others) {
      assert.ok(!ids(turn).includes(other), `其他成员的书 ${other} 不得进入本轮`);
    }
  }
});

test('G2 连续轮换不残留：上一轮发言者的书不会带到下一轮', () => {
  const { resolver } = createResolver({
    chat_worldbooks_g1: '[]',
    chat_worldbooks_role_a: j(['la']),
    chat_worldbooks_role_b: j(['lb'])
  });
  const first = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'role_a' });
  const second = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'role_b' });
  const backToA = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'role_a' });
  assert.deepEqual(ids(first), ['la']);
  assert.deepEqual(ids(second), ['lb']);
  assert.deepEqual(ids(backToA), ['la']);
  assert.ok(!ids(second).includes('la'), '切换发言者后不得残留上一个角色的私有书');
});

test('G3 群挂载为空时，未发言成员不能借群聊读到任何局部书', () => {
  // 群没有任何挂载；三个成员各自有私有书，但本轮未指定发言者。
  const { resolver } = createResolver({
    chat_worldbooks_role_a: j(['la']),
    chat_worldbooks_role_b: j(['lb'])
  });
  const noSpeaker = resolver.resolve({ books: BOOKS, contactId: 'g1' });
  assert.deepEqual(ids(noSpeaker), [], '群与成员都未显式挂载时，任何书（含 global）都不得注入');
  assert.equal(noSpeaker.diagnostics.source, 'none');
});

test('G4 发言者挂载记录损坏：整轮拒绝注入（fail-closed），不污染群与全局', () => {
  const { resolver } = createResolver({
    chat_worldbooks_g1: j(['g_shared']),
    chat_worldbooks_role_a: '{broken'
  });
  const turn = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'role_a' });
  /* R54 契约（与 worldbook-binding-scope / worldbook-resolver.round25 一致）：
     任一被读取的挂载记录损坏时整轮拒绝，绝不用猜测的挂载集合继续请求。 */
  assert.equal(turn.ok, false);
  assert.deepEqual(ids(turn), [], '损坏时不得注入任何书');
  assert.equal(turn.diagnostics.speakerBindingState, 'corrupt');
  assert.equal(turn.diagnostics.bindingState, 'bound', '群挂载本身仍正常，不被成员错误牵连');
});

test('G5 成员与群重复挂载同一本书：只注入一次', () => {
  const { resolver } = createResolver({
    chat_worldbooks_g1: j(['g_shared', 'la']),
    chat_worldbooks_role_a: j(['la', 'g_shared'])
  });
  const turn = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'role_a' });
  assert.equal(ids(turn).filter(id => id === 'la').length, 1);
  assert.equal(ids(turn).filter(id => id === 'g_shared').length, 1);
  assert.deepEqual(Array.from(turn.diagnostics.speakerOnlyIds), []);
});

test('G6 发言者 id 与群 id 相同：不重复读取、不重复注入', () => {
  const { resolver } = createResolver({ chat_worldbooks_g1: j(['g_shared']) });
  const turn = resolver.resolve({ books: BOOKS, contactId: 'g1', speakerContactId: 'g1' });
  assert.deepEqual(ids(turn), ['g_shared']);
  assert.equal(turn.diagnostics.speakerBindingState, 'not_provided');
  assert.equal(ids(turn).filter(id => id === 'g_shared').length, 1);
});

test('G7 禁用的书即使被群和成员同时挂载也不注入', () => {
  const books = [
    { id: 'g_common', title: '公共', scope: 'global', content: 'x' },
    { id: 'off', title: '停用', scope: 'local', enabled: false, content: 'y' },
    { id: 'la', title: 'A私有', scope: 'local', content: 'z' }
  ];
  const { resolver } = createResolver({
    chat_worldbooks_g1: j(['off']),
    chat_worldbooks_role_a: j(['off', 'la'])
  });
  const turn = resolver.resolve({ books, contactId: 'g1', speakerContactId: 'role_a' });
  assert.deepEqual(ids(turn), ['la']);
});

test('G8 解析不修改任何存储与输入对象（只读）', () => {
  const mountRaw = j(['la']);
  const { resolver, data } = createResolver({
    chat_worldbooks_g1: j(['g_shared']),
    chat_worldbooks_role_a: mountRaw
  });
  const booksCopy = JSON.parse(JSON.stringify(BOOKS));
  const before = JSON.stringify(Array.from(data.entries()));
  resolver.resolve({ books: booksCopy, contactId: 'g1', speakerContactId: 'role_a' });
  assert.equal(JSON.stringify(Array.from(data.entries())), before, '不得改写挂载记录');
  assert.equal(JSON.stringify(booksCopy), JSON.stringify(BOOKS), '不得改写世界书数据');
});
