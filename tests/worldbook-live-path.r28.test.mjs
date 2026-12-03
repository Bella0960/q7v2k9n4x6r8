/**
 * B03-03 第二十八轮：现行聊天路径（真实运行链路）的世界书缺陷复现与回归。
 *
 * 严格按 chat-detail.html 6425–6512 的实际调用顺序组装：
 *   单聊：filterBooks → selectWorldbooksForRole → buildWorldbookInjectionText
 *   群聊：read(speaker)/read(group) → allowed 过滤 → selectWorldbooksForGroupSpeaker → buildWorldbookInjectionText
 * 只调用三个真实模块，不 mock 其内部逻辑。
 *
 * 运行：node --test tests/worldbook-live-path.r28.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

const SOURCES = [
  'shared/js/phone/role-worldbook-bindings.js',
  'shared/js/phone/chat-role-context.js',
  'shared/js/phone/chat-context-policy.js'
];

function boot(store) {
  const data = new Map(Object.entries(store));
  const localStorage = {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k)
  };
  const win = {};
  const sb = { window: win, localStorage, Date, JSON, Array, String, Number, Object, console, Math };
  win.localStorage = localStorage;
  for (const s of SOURCES) runInNewContext(read(s), sb);
  return win;
}

/* ---------- 精确复刻 chat-detail.html 的两条真实路径 ---------- */

function liveSingle(win, books, { roleId, role }) {
  const bridge = win.RoleWorldbookBindings;
  const policy = win.MAOMAOChatRoleContext;
  const selected = bridge.filterBooks(roleId, books, role);          // chat-detail:6484
  if (!selected.ok) return { blocked: true, reason: selected.error }; // chat-detail:6487
  const wbList = policy.selectWorldbooksForRole(                     // chat-detail:6489
    selected.books, role, selected.ids);
  return {
    blocked: false,
    selectedIds: Array.from(selected.ids),
    selectedBooks: Array.from(wbList).map(b => String(b.id)),
    text: win.ChatContextPolicy.buildWorldbookInjectionText(wbList, {  // chat-detail:6495
      currentText: '', recentMessages: [], maxChars: 100000
    })
  };
}

function liveGroup(win, books, { groupId, speakerId, speakerRole }) {
  const bridge = win.RoleWorldbookBindings;
  const policy = win.MAOMAOChatRoleContext;
  const speakerSel = bridge.read(speakerId, speakerRole);            // chat-detail:6472
  const groupSel = bridge.read(groupId);                             // chat-detail:6473
  if (!speakerSel.ok || !groupSel.ok) return { blocked: true, reason: 'binding-read' };
  const allowed = speakerSel.ids.concat(groupSel.ids);                // chat-detail:6477
  let wbList = books.filter(b => b && allowed.indexOf(String(b.id)) !== -1); // :6478
  const mountedBookIds = groupSel.ids;                                // :6481
  wbList = policy.selectWorldbooksForGroupSpeaker(                    // :6479
    wbList, mountedBookIds, speakerRole);
  return {
    blocked: false,
    allowed,
    selectedBooks: Array.from(wbList).map(b => String(b.id)),
    text: win.ChatContextPolicy.buildWorldbookInjectionText(wbList, {
      currentText: '', recentMessages: [], maxChars: 100000
    })
  };
}

const titlesOf = text => Array.from(String(text).matchAll(/【([^·】]+) ·/g)).map(m => m[1]);

const BOOKS = [
  { id: 'la', title: 'A私设', scope: 'local', content: 'A正文' },
  { id: 'lb', title: 'B私设', scope: 'local', content: 'B正文' },
  { id: 'lc', title: 'C私设', scope: 'local', content: 'C正文' },
  { id: 'g_shared', title: '群共享', scope: 'local', content: '群正文' },
  { id: 'g_off', title: '停用书', scope: 'local', enabled: false, content: '停用正文' }
];

/* ================= 已满足项（作为回归守卫，不改） ================= */

test('已满足：单聊按角色显式挂载取书', () => {
  const win = boot({ ai_custom_characters: JSON.stringify([{ id: 'role_a', worldBookIds: ['la'] }]) });
  const r = liveSingle(win, BOOKS, { roleId: 'role_a', role: { id: 'role_a', worldBookIds: ['la'] } });
  assert.equal(r.blocked, false);
  assert.deepEqual(r.selectedBooks, ['la']);
});

test('已满足：显式清空 [] 不复活角色旧字段', () => {
  const win = boot({
    ai_custom_characters: JSON.stringify([{ id: 'role_a', worldBookIds: ['la'] }]),
    chat_worldbooks_role_a: '[]'
  });
  const r = liveSingle(win, BOOKS, { roleId: 'role_a', role: { id: 'role_a', worldBookIds: ['la'] } });
  assert.deepEqual(r.selectedBooks, [], '显式清空后不得取到任何书');
});

test('已满足：旧对象 enabled:false 是 opt-out', () => {
  const win = boot({
    ai_custom_characters: JSON.stringify([{ id: 'role_a', worldBookIds: [] }]),
    chat_worldbooks_role_a: JSON.stringify({ enabled: false, worldbookIds: ['la'] })
  });
  const r = liveSingle(win, BOOKS, { roleId: 'role_a', role: { id: 'role_a', worldBookIds: [] } });
  assert.deepEqual(r.selectedBooks, []);
});

test('已满足：损坏挂载在单聊路径阻断', () => {
  const win = boot({
    ai_custom_characters: JSON.stringify([{ id: 'role_a', worldBookIds: ['la'] }]),
    chat_worldbooks_role_a: '{broken'
  });
  const r = liveSingle(win, BOOKS, { roleId: 'role_a', role: { id: 'role_a', worldBookIds: ['la'] } });
  assert.equal(r.blocked, true);
});

/* ================= 待复现缺陷 ================= */

test('R28-D1 群发言者仅用旧键 chat_worldbooks_ 挂载时，其局部书必须进入本轮', () => {
  // 发言者 B 只在聊天设置里挂载过 lb（旧键），角色档案 worldBookIds 为空
  const win = boot({
    ai_custom_characters: JSON.stringify([{ id: 'role_b', worldBookIds: [] }]),
    chat_worldbooks_g1: JSON.stringify(['g_shared']),
    chat_worldbooks_role_b: JSON.stringify(['lb'])
  });
  const r = liveGroup(win, BOOKS, {
    groupId: 'g1', speakerId: 'role_b', speakerRole: { id: 'role_b', worldBookIds: [] }
  });
  assert.equal(r.blocked, false);
  assert.ok(r.selectedBooks.includes('lb'),
    '发言者通过旧键挂载的自己的书被丢弃了：' + JSON.stringify(r.selectedBooks));
  assert.ok(r.selectedBooks.includes('g_shared'));
  assert.ok(!r.selectedBooks.includes('la'), '不得混入其他成员私有书');
});

test('R28-D2 整库同 id 重复书只注入一次', () => {
  const dupBooks = [
    { id: 'la', title: 'A私设', scope: 'local', content: 'A正文' },
    { id: 'la', title: 'A私设副本', scope: 'local', content: 'A副本' }
  ];
  const win = boot({ ai_custom_characters: JSON.stringify([{ id: 'role_a', worldBookIds: ['la'] }]) });
  const r = liveSingle(win, dupBooks, { roleId: 'role_a', role: { id: 'role_a', worldBookIds: ['la'] } });
  const t = titlesOf(r.text);
  assert.equal(t.filter(x => x === 'A私设').length, 1, '同 id 应只出现一次：' + JSON.stringify(t));
  assert.ok(!t.includes('A私设副本'), '同 id 的副本不应额外注入：' + JSON.stringify(t));
});

test('R28-D3 禁用书不得计入上下文条数预算', () => {
  const books = [
    { id: 'la', title: 'A私设', scope: 'local', content: 'A正文' },
    { id: 'g_off', title: '停用书', scope: 'local', enabled: false, entries: [
      { name: 'e1', content: 'e1' }, { name: 'e2', content: 'e2' }, { name: 'e3', content: 'e3' }
    ] }
  ];
  const win = boot({ ai_custom_characters: JSON.stringify([{ id: 'role_a', worldBookIds: ['la', 'g_off'] }]) });
  const r = liveSingle(win, books, {
    roleId: 'role_a', role: { id: 'role_a', worldBookIds: ['la', 'g_off'] }
  });
  // 注入文本不得含停用书内容（已由 policy 保证），且 selectedBooks 不应把禁用书算作有效书
  assert.ok(!String(r.text).includes('停用正文'));
  assert.ok(!r.selectedBooks.includes('g_off'),
    '禁用书仍进入选书结果：' + JSON.stringify(r.selectedBooks));
});

test('R28-D4 群发言者与群重复挂载同一本书只注入一次', () => {
  const win = boot({
    ai_custom_characters: JSON.stringify([{ id: 'role_b', worldBookIds: ['g_shared'] }]),
    chat_worldbooks_g1: JSON.stringify(['g_shared']),
    chat_worldbooks_role_b: JSON.stringify(['g_shared'])
  });
  const r = liveGroup(win, BOOKS, {
    groupId: 'g1', speakerId: 'role_b', speakerRole: { id: 'role_b', worldBookIds: ['g_shared'] }
  });
  assert.equal(r.selectedBooks.filter(x => x === 'g_shared').length, 1,
    '重复挂载应只出现一次：' + JSON.stringify(r.selectedBooks));
});

test('R28-D5 群无发言者时不得放出任何成员私有书', () => {
  const win = boot({
    ai_custom_characters: JSON.stringify([{ id: 'role_a', worldBookIds: ['la'] }]),
    chat_worldbooks_role_a: JSON.stringify(['la'])
  });
  const policy = win.MAOMAOChatRoleContext;
  const chosen = policy.selectWorldbooksForGroup(BOOKS, []);
  assert.deepEqual(Array.from(chosen).map(b => b.id), [], '群未挂载时不得选出书');
});
