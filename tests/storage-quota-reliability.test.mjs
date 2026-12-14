// Executes the production PhoneStorage and MemoryRecall modules under quota pressure.
// No personal data or real browser storage is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = path => readFileSync(resolve(root, path), 'utf8');

function environment(quota = 1e9) {
  let allowedQuota = quota;
  const data = new Map();
  const events = [];
  const usage = () => [...data].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
  const localStorage = {
    get length() { return data.size; },
    key: n => [...data.keys()][n] ?? null,
    getItem: key => data.has(String(key)) ? data.get(String(key)) : null,
    removeItem: key => data.delete(String(key)),
    setItem(key, value) {
      key = String(key);
      value = String(value);
      const before = data.has(key) ? key.length + data.get(key).length : 0;
      if (usage() - before + key.length + value.length > allowedQuota) {
        const error = new Error('quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
      }
      data.set(key, value);
    }
  };
  class CustomEvent {
    constructor(type, options) { this.type = type; this.detail = options?.detail; }
  }
  const win = {
    navigator: {locks: {request: async (_, action) => action()}},
    localStorage, CustomEvent, Date, JSON, Math, Set, Object, Array, String, Number, RegExp,
    console: { log() {}, warn() {}, error() {} },
    dispatchEvent(event) { events.push(event); return true; }
  };
  win.window = win;
  const context = vm.createContext(win);
  for (const path of ['shared/js/phone/phone_storage.js', 'shared/js/phone/memory_recall.js']) {
    vm.runInContext(source(path), context, { filename: path });
  }
  return { win, data, events, localStorage, used: usage, setQuota: amount => { allowedQuota = amount; } };
}
const history = n => Array.from({ length: n }, (_, i) => ({
  role: 'sent', text: 'message-' + i + '-' + 'x'.repeat(60), time: i
}));

test('normal chat and memory writes succeed without warning', () => {
  const { win, events, localStorage } = environment();
  assert.equal(win.PhoneStorage.saveChatHistory('a', history(3)), true);
  assert.equal(win.MemoryRecall.saveMemories('a', [{ content: 'test' }]), true);
  assert.ok(localStorage.getItem('chat_history_a'));
  assert.ok(localStorage.getItem('chat_memories_a'));
  assert.equal(events.length, 0);
});

test('quota error never replaces the previous chat history', () => {
  const { win, events, localStorage } = environment(3000);
  assert.equal(win.PhoneStorage.saveChatHistory('a', history(5)), true);
  const previous = localStorage.getItem('chat_history_a');
  assert.equal(win.PhoneStorage.saveChatHistory('a', history(200)), false);
  assert.equal(localStorage.getItem('chat_history_a'), previous);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'phone:storage-failure');
  assert.equal(events[0].detail.key, 'chat_history_a');
  assert.equal(events[0].detail.error, 'QuotaExceededError');
  assert.equal(Object.hasOwn(events[0].detail, 'value'), false);
});

test('failed memory write returns false without creating a new key', () => {
  const { win, localStorage, used, setQuota } = environment();
  setQuota(used() + 60);
  assert.equal(win.MemoryRecall.saveMemories('a', [{ content: 'm'.repeat(700) }]), false);
  assert.equal(localStorage.getItem('chat_memories_a'), null);
});

test('failed memory upsert returns save-failed instead of a false success', () => {
  const { win, localStorage, used, setQuota } = environment();
  setQuota(used() + 60);
  const result = win.MemoryRecall.upsertMemory('a', { content: 'm'.repeat(600) });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'save-failed');
  assert.equal(localStorage.getItem('chat_memories_a'), null);
});

test('successful memory upsert remains compatible with existing role storage', () => {
  const { win } = environment();
  assert.equal(win.MemoryRecall.upsertMemory('a', { content: 'drinks green tea' }).ok, true);
  assert.equal(win.PhoneStorage.getMemories('a').length, 1);
  assert.equal(win.PhoneStorage.getMemories('b').length, 0);
});

test('quota error does not destroy the phone_data_v2 duplicate', () => {
  const { win, localStorage, used, setQuota } = environment();
  localStorage.setItem('phone_data_v2', JSON.stringify({ a: { memories: { items: [{ content: 'old' }] } } }));
  setQuota(used() + 60);
  assert.equal(win.PhoneStorage.saveMemories('a', [{ content: 'n'.repeat(600) }]), false);
  assert.equal(JSON.parse(localStorage.getItem('phone_data_v2')).a.memories.items[0].content, 'old');
});

test('silently dropped memory writes fail verification and preserve the legacy copy', () => {
  const { win, localStorage, events } = environment();
  const legacy = JSON.stringify({ a: { memories: { items: [{ content: 'old' }] } } });
  localStorage.setItem('phone_data_v2', legacy);
  const normalSet = localStorage.setItem;
  localStorage.setItem = (key, value) => {
    if (key !== 'chat_memories_a') normalSet(key, value);
  };
  assert.equal(win.PhoneStorage.saveMemories('a', [{ content: 'new' }]), false);
  assert.equal(localStorage.getItem('chat_memories_a'), null);
  assert.equal(localStorage.getItem('phone_data_v2'), legacy);
  assert.equal(events.at(-1).detail.error, 'WriteNotPersisted');
});

test('unreadable primary memory preflight blocks write and preserves legacy data', () => {
  const { win, localStorage, events } = environment();
  const legacy = JSON.stringify({ a: { memories: { items: [{ content: 'old' }] } } });
  localStorage.setItem('phone_data_v2', legacy);
  const normalGet = localStorage.getItem;
  localStorage.getItem = key => {
    if (key === 'chat_memories_a') throw new Error('primary read unavailable');
    return normalGet(key);
  };
  assert.equal(win.PhoneStorage.saveMemories('a', [{ content: 'new' }]), false);
  assert.equal(localStorage.getItem('phone_data_v2'), legacy);
  assert.equal(events.at(-1).detail.error, 'PrimaryUnavailable');
});

test('unreadable post-write memory readback blocks legacy cleanup', () => {
  const { win, localStorage, events } = environment();
  const legacy = JSON.stringify({ a: { memories: { items: [{ content: 'old' }] } } });
  localStorage.setItem('phone_data_v2', legacy);
  const normalGet = localStorage.getItem;
  let reads = 0;
  localStorage.getItem = key => {
    if (key === 'chat_memories_a' && ++reads > 1) throw new Error('readback unavailable');
    return normalGet(key);
  };
  assert.equal(win.PhoneStorage.saveMemories('a', [{ content: 'new' }]), false);
  assert.equal(localStorage.getItem('phone_data_v2'), legacy);
  assert.equal(events.at(-1).detail.error, 'ReadbackUnavailable');
});

test('corrupt primary memories are never silently overwritten', () => {
  const { win, localStorage, events } = environment();
  localStorage.setItem('chat_memories_a', '{"unfinished":');
  const broken = localStorage.getItem('chat_memories_a');
  assert.equal(win.PhoneStorage.saveMemories('a', [{ content: 'new' }]), false);
  assert.equal(localStorage.getItem('chat_memories_a'), broken);
  assert.equal(events.at(-1).detail.error, 'CorruptPrimary');
});

test('non-array primary memories remain untouched even if legacy v2 looks usable', () => {
  const { win, localStorage, events } = environment();
  localStorage.setItem('chat_memories_a', '{"old":"payload"}');
  localStorage.setItem('phone_data_v2', JSON.stringify({
    a: { memories: { items: [{ content: 'legacy' }] } }
  }));
  const previous = localStorage.getItem('phone_data_v2');
  assert.equal(win.PhoneStorage.saveMemories('a', [{ content: 'new' }]), false);
  assert.equal(localStorage.getItem('chat_memories_a'), '{"old":"payload"}');
  assert.equal(localStorage.getItem('phone_data_v2'), previous);
  assert.equal(events.at(-1).detail.error, 'CorruptPrimary');
});

test('invalid memory target or non-array input does not write new records', () => {
  const { win, localStorage } = environment();
  assert.equal(win.PhoneStorage.saveMemories('', [{ content: 'bad' }]), false);
  assert.equal(win.PhoneStorage.saveMemories('a', null), false);
  assert.equal(localStorage.getItem('chat_memories_'), null);
  assert.equal(localStorage.getItem('chat_memories_a'), null);
});

test('memory management actions do not claim success after storage failure', () => {
  // 记忆空间 V5：去重/合并的定位与快照逻辑在接入层，角色固定为 roleId，保存失败先提示后返回。
  const js = source('worldbook/memory/memory-v5-runtime.js');
  assert.match(js, /var snapshot = JSON\.stringify\(memories\(roleId\)\);/);
  assert.match(js, /if \(JSON\.stringify\(memories\(roleId\)\) !== snapshot\)/);
  assert.match(js, /if \(!saveMemories\(roleId, list\)\) \{ say\('删除失败[\s\S]*?return; \}/);
  assert.match(js, /if \(!saveMemories\(roleId, next\)\) \{ say\('记忆保存失败[\s\S]*?return; \}/);
  assert.match(js, /function doMerge\(roleId, estimate, button\)/);
  assert.match(js, /var list = memories\(roleId\);/);
  assert.match(js, /document\.dispatchEvent\(new Event\('memory-space-change'\)\)/);
});

test('failure reporting cannot itself cause a second failure', () => {
  const { win } = environment(100);
  win.dispatchEvent = undefined;
  assert.equal(win.PhoneStorage.rawSet('test', 'x'.repeat(500)), false);
});

test('chat summary cursor advances only after successful memory persistence', () => {
  const html = source('chat/chat/chat-detail.html');
  const guard = html.indexOf('if (!memSaved)');
  const commit = html.indexOf('await commitSummary(existing, endIndex, now)');
  const success = html.indexOf("var message = '本批整理", guard);
  assert.ok(commit !== -1 && guard > commit && success > guard);
  assert.doesNotMatch(html, /localStorage\.setItem\('chat_summary_processed_' \+ rid/);
  const block = html.slice(guard, success);
  // Chinese copy was refined from "没有保存" to "未保存" during UX review.
  assert.match(block, /sumToast\('本批记忆未保存/);
  assert.match(block, /return;/);
  assert.match(html, /addEventListener\('phone:storage-failure'/);
});

test('manual summary uses a stable role and does not advance after a rejected save', () => {
  const js = source('worldbook/memory/memory-v5-runtime.js');
  const start = js.indexOf('async function runSummary(roleId, slice, endIndex, button)');
  const end = js.indexOf('function archiveMessages', start);
  assert.ok(start !== -1 && end > start);
  const summary = js.slice(start, end);
  // 角色在请求前固定为参数 roleId，AI 返回后仍按该角色落库。
  assert.match(summary, /S\.beginMemorySummary\(roleId\)/, '整理必须按固定角色开启原子提交');
  assert.match(summary, /var saved = await commit\(read\.value, endIndex, Date\.now\(\)\);/);
  const guard = summary.indexOf('if (!saved)');
  const success = summary.indexOf('say(message)', guard);
  assert.ok(guard !== -1 && success > guard, '拒绝保存必须先于成功提示');
  assert.match(summary.slice(guard, success), /say\('记忆或进度保存失败[\s\S]*?return;/);
  assert.doesNotMatch(summary, /currentRoleId\(\)/, '整理期间不得回到可变的当前角色');
  assert.doesNotMatch(summary, /localStorage\.setItem\('chat_summary_processed_'/);
});

test('Result memory writes verify persistence before removing legacy backup', () => {
  const { win, localStorage } = environment();
  const legacy = JSON.stringify({ a: { memories: { items: [{ content: 'old' }] } } });
  localStorage.setItem('phone_data_v2', legacy);
  const set = localStorage.setItem;
  localStorage.setItem = (key, value) => { if (key !== 'chat_memories_a') set(key, value); };
  assert.equal(win.PhoneStorage.result.saveMemories('a', [{ content: 'new' }]).ok, false);
  assert.equal(localStorage.getItem('phone_data_v2'), legacy);
  assert.equal(localStorage.getItem('chat_memories_a'), null);
});

test('Result memory writes refuse corrupt primary and invalid input', () => {
  const { win, localStorage } = environment();
  localStorage.setItem('chat_memories_a', '{"broken":');
  assert.equal(win.PhoneStorage.result.saveMemories('a', []).ok, false);
  assert.equal(localStorage.getItem('chat_memories_a'), '{"broken":');
  assert.equal(win.PhoneStorage.result.saveMemories('b', null).ok, false);
  assert.equal(localStorage.getItem('chat_memories_b'), null);
});

test('Result raw string mode preserves exact bytes and JSON consumers remain strict', () => {
  const { win, localStorage } = environment();
  for (const value of ['', '001', 'false', 'null', '"quoted"', '[]', '  text  ']) {
    localStorage.setItem('test_string', value);
    assert.equal(win.PhoneStorage.result.rawGet('test_string', 'string').value, value);
  }
  localStorage.setItem('test_string', '001');
  assert.equal(win.PhoneStorage.result.rawGet('test_string', 'array').ok, false);
  localStorage.setItem('api_active_profile', '001');
  assert.equal(win.PhoneStorage.result.getActiveProfileId().value, '001');
});

test('verified Result write and removal reject silent storage failures', () => {
  const { win, localStorage } = environment();
  const storage = win.PhoneStorage.result;
  assert.equal(storage.rawSetVerified('test_verified', 'original').ok, true);
  const set = localStorage.setItem;
  localStorage.setItem = (key, value) => { if (key !== 'test_verified') set(key, value); };
  assert.equal(storage.rawSetVerified('test_verified', 'changed').ok, false);
  assert.equal(localStorage.getItem('test_verified'), 'original');
  const remove = localStorage.removeItem;
  localStorage.removeItem = key => { if (key !== 'test_verified') remove(key); };
  assert.equal(storage.rawRemoveVerified('test_verified').ok, false);
  assert.equal(localStorage.getItem('test_verified'), 'original');
});

test('Result active profile distinguishes missing from unavailable storage', () => {
  const { win, localStorage } = environment();
  assert.equal(win.PhoneStorage.result.getActiveProfileId().meta.found, false);
  const get = localStorage.getItem;
  localStorage.getItem = key => { if (key === 'api_active_profile') throw new Error('unavailable'); return get(key); };
  assert.equal(win.PhoneStorage.result.getActiveProfileId().ok, false);
});

test('summary reads preserve legacy-only memories and reject corrupt primary', () => {
  const { win, localStorage } = environment();
  const old = {id:'old',content:'old',status:'fixed',importance:5};
  localStorage.setItem('phone_data_v2', JSON.stringify({ a: { memories: { items: [old] }, other:{keep:true} } }));
  const read = win.MemoryRecall.readSummaryMemories('a');
  assert.equal(read.ok,true);
  assert.equal(read.value.length,1);
  const merged = win.MemoryRecall.mergeSummaryItems(read.value,[{content:'new',importance:4}],{
    now:1000,roleId:'a',source:'auto-summary',startIndex:0,endIndex:3
  });
  assert.equal(merged.confirmed,1);
  assert.equal(win.MemoryRecall.saveMemories('a',read.value),true);
  const stored = JSON.parse(localStorage.getItem('chat_memories_a'));
  assert.equal(stored[0].id,'old');
  assert.equal(stored[1].sourceEndIndex,2);
  assert.equal(JSON.parse(localStorage.getItem('phone_data_v2')).a.other.keep,true);
  localStorage.setItem('chat_memories_a','{"broken":');
  assert.equal(win.MemoryRecall.readSummaryMemories('a').ok,false);
  assert.equal(localStorage.getItem('chat_memories_a'),'{"broken":');
});

test('summary merge keeps manual and automatic source metadata distinct', () => {
  const { win } = environment();
  for (const source of ['manual-summary','auto-summary']) {
    const list = [{id:'keep',content:'tea',status:'fixed',importance:5,reinforcementCount:1}];
    const result = win.MemoryRecall.mergeSummaryItems(list,[
      {content:'TEA',importance:2}, {content:'new',category:'detail',importance:3}
    ],{now:1000,roleId:'a',source,startIndex:4,endIndex:7,messageCount:8});
    assert.equal(result.reinforced,1);
    assert.equal(result.pending,1);
    assert.equal(list[0].status,'fixed');
    assert.equal(list[0].importance,5);
    assert.equal(list[1].source,source);
    assert.equal(list[1].sourceRoleId,'a');
    if (source === 'auto-summary') {
      assert.equal(list[0].sourceStartIndex,4);
      assert.equal(list[1].sourceEndIndex,6);
    } else {
      assert.equal(list[1].sourceMessageCount,8);
      assert.equal(Object.hasOwn(list[0],'sourceStartIndex'),false);
    }
  }
});

test('summary write failure at any key preserves the complete previous batch and legacy sources', async () => {
  for (const failure of ['chat_memories_a', 'chat_summary_processed_a', 'chat_last_summary_a']) {
    for (const mode of ['drop', 'throw', 'after-write']) {
      const { win, data, localStorage } = environment();
      localStorage.setItem('phone_data_v2', JSON.stringify({a: {memories: {items: [{content:'old'}]}}}));
      localStorage.setItem('chat_summary_processed_a', '1');
      localStorage.setItem('chat_last_summary_a', '42');
      localStorage.setItem('chat_memories_b', '[]');
      const original = [...data];
      const set = localStorage.setItem;
      let fail = true;
      localStorage.setItem = (key, value) => {
        if (key !== failure || !fail) return set(key, value);
        fail = false;
        if (mode === 'drop') return;
        if (mode === 'after-write') set(key, value);
        throw new Error('quota');
      };
      const save = win.PhoneStorage.beginMemorySummary('a');
      const list = [{content: 'old'}, {content: 'new', reinforcementCount: 1}];
      assert.equal(await save(list, 2, 100), false);
      assert.deepEqual([...data], original, failure + '/' + mode);
      assert.equal(await save(list, 2, 101), true);
      assert.equal(await save(list, 2, 102), false, 'an old completion must not commit twice');
      assert.deepEqual(JSON.parse(data.get('chat_memories_a')), list);
      assert.equal(data.get('chat_summary_processed_a'), '2');
      assert.equal(data.get('chat_last_summary_a'), '101');
    }
  }
});

test('summary rejects stale tabs, scope changes and cursor races without overwriting newer values', async () => {
  for (const key of ['chat_history_a', 'chat_memories_a', 'chat_summary_processed_a', 'chat_memory_archive_v1_a', 'scope', 'account']) {
    const { win, data, localStorage } = environment();
    win.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'one' };
    localStorage.setItem('chat_memories_a', '[{"content":"saved"}]');
    const commit = win.PhoneStorage.beginMemorySummary('a');
    if (key === 'scope') win.__MAO_ACCOUNT_SCOPE__ = {ready:true, accountId:'two'};
    else if (key === 'account') win.__MAO_ACCOUNT_SCOPE__.accountId = 'two';
    else localStorage.setItem(key, '[]');
    const changed = [...data];
    assert.equal(await commit([], 10, 120), false);
    assert.deepEqual([...data], changed);
  }
  const { win, data } = environment();
  data.set('chat_summary_processed_a', '7');
  assert.equal(await win.PhoneStorage.beginMemorySummary('a')([], null, 200), true);
  assert.equal(data.get('chat_summary_processed_a'), '7');
  assert.equal(await win.PhoneStorage.beginMemorySummary('a')(null, 8, 201), true);
  assert.equal(data.get('chat_summary_processed_a'), '8');
});

test('recover interrupted summary before retry, keep completed and conflicting writes', async () => {
  for (const written of [0, 1, 2, 3, 'conflict']) {
    const {win, data} = environment();
    const pending = 'chat_summary_pending_v1_a';
    const keys = ['chat_memories_a', 'chat_summary_processed_a', 'chat_last_summary_a'];
    const rows = [[null, '[{"content":"saved"}]'], ['2', '3'], [null, '10']];
    data.set(pending, JSON.stringify(rows));
    data.set(keys[1], '2');
    for (let i = 0; i < written; i++) data.set(keys[i], rows[i][1]);
    if (written === 'conflict') data.set(keys[0], '[{"content":"edited"}]');
    const snapshot = [...data];
    assert.equal(win.PhoneStorage.beginMemorySummary('a'), null);
    assert.equal(await win.PhoneStorage.recoverMemorySummary('a'), written !== 'conflict');
    if (written === 'conflict') {
      assert.deepEqual([...data], snapshot);
      continue;
    }
    assert.equal(data.has(pending), false);
    assert.deepEqual(keys.map(key => data.get(key) ?? null), rows.map(row => row[written === 3 ? 1 : 0]));
    if (written !== 3) assert.equal(await win.PhoneStorage.beginMemorySummary('a')([{content:'saved'}], 3, 10), true);
    assert.equal(await win.PhoneStorage.recoverMemorySummary('a'), true);
    assert.equal(data.get(keys[0]), rows[0][1]);
  }
});

test('without either coordinator a summary fails closed before writing', async () => {
  const {win, data} = environment();
  win.navigator = {};
  const snapshot = [...data];
  assert.equal(await win.PhoneStorage.beginMemorySummary('a')([], 1, 10), false);
  assert.deepEqual([...data], snapshot);
});
