// Batch 2 (storage & data consistency) regression tests.
// Pure node: production phone_storage.js + conversation-repository.js run in a vm
// against an in-memory localStorage shim. No real user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = p => readFileSync(resolve(root, p), 'utf8');

function environment() {
  const data = new Map();
  const events = [];
  const localStorage = {
    get length() { return data.size; },
    key: n => [...data.keys()][n] ?? null,
    getItem: k => (data.has(String(k)) ? data.get(String(k)) : null),
    removeItem: k => data.delete(String(k)),
    setItem: (k, v) => data.set(String(k), String(v)),
  };
  class CustomEvent { constructor(type, o) { this.type = type; this.detail = o?.detail; } }
  const win = {
    navigator: { locks: { request: async (_, fn) => fn() } },
    localStorage, CustomEvent, Date, JSON, Math, Set, Map, Object, Array, String, Number, RegExp, Promise,
    console: { log() {}, warn() {}, error() {} },
    dispatchEvent(e) { events.push(e); return true; },
  };
  win.window = win;
  const ctx = vm.createContext(win);
  for (const p of ['shared/js/phone/phone_storage.js',
                   'shared/js/phone/storage/repository.js',
                   'shared/js/phone/storage/conversation-repository.js']) {
    vm.runInContext(source(p), ctx, { filename: p });
  }
  return { win, data, events, localStorage, PS: win.PhoneStorage };
}

// ---- 4. legacy save* must report success/failure (not undefined) ----
test('B2-4 legacy save* return verified boolean, quota/silent-drop => false', () => {
  const { PS, localStorage } = environment();
  assert.equal(PS.saveCharacters([{ id: 'a' }]), true);
  assert.equal(PS.saveGroups([{ id: 'g' }]), true);
  assert.equal(PS.saveWorldbooks([]), true);
  assert.equal(PS.saveMoments([]), true);
  assert.equal(PS.saveMyProfile({ name: 'me' }), true);
  assert.equal(PS.saveFinanceRecords([]), true);
  assert.equal(PS.saveApiProfiles([]), true);
  assert.equal(PS.setData('a', 'diary', { x: 1 }), true);
  assert.equal(PS.deleteData('a', 'diary'), true);
  assert.equal(PS.rawRemove('moments'), true);
  // silent drop: setItem appears to succeed but persists nothing
  const real = localStorage.setItem;
  localStorage.setItem = () => {};
  assert.equal(PS.saveCharacters([{ id: 'b' }]), false, 'silent drop must not report success');
  assert.equal(PS.result.saveGroups([{ id: 'g2' }]).ok, false, 'result rawSet must verify readback');
  localStorage.setItem = real;
  localStorage.removeItem = () => {};
  assert.equal(PS.rawRemove('phone_groups'), false, 'unverified removal must not report success');
  assert.equal(PS.result.rawRemove('phone_groups').ok, false);
});

// ---- 5. corrupt != empty: never overwrite corrupt/unreadable primaries ----
test('B2-5 corrupt primary is preserved, not overwritten as empty data', () => {
  const { PS, localStorage } = environment();
  localStorage.setItem('ai_custom_characters', '[{"id":"a"'); // truncated
  assert.equal(PS.saveCharacters([]), false);
  assert.equal(localStorage.getItem('ai_custom_characters'), '[{"id":"a"');
  const r = PS.result.saveCharacters([{ id: 'b' }]);
  assert.equal(r.ok, false); assert.equal(r.error.code, 'CORRUPT_DATA');
  assert.equal(localStorage.getItem('ai_custom_characters'), '[{"id":"a"');
  // wrong shape is also corrupt, not empty
  localStorage.setItem('phone_groups', '{"id":"g"}');
  assert.equal(PS.saveGroups([]), false);
  assert.equal(PS.result.getGroups().error.code, 'CORRUPT_DATA');
  assert.equal(localStorage.getItem('phone_groups'), '{"id":"g"}');
  // invalid payload must not be coerced to [] / {} over good data
  localStorage.setItem('ai_custom_characters', '[{"id":"keep"}]');
  assert.equal(PS.saveCharacters(null), false);
  assert.equal(PS.result.saveCharacters(undefined).ok, false);
  assert.equal(localStorage.getItem('ai_custom_characters'), '[{"id":"keep"}]');
  localStorage.setItem('myProfile', '{"name":"keep"}');
  assert.equal(PS.saveMyProfile(null), false);
  assert.equal(localStorage.getItem('myProfile'), '{"name":"keep"}');
  // corrupt phone_data_v2 root: setData must not replace whole root with {}
  localStorage.setItem('phone_data_v2', '{"a":{"diary":{"x":1}');
  assert.equal(PS.setData('b', 'diary', { y: 2 }), false);
  assert.equal(PS.result.setData('b', 'diary', { y: 2 }).ok, false);
  assert.equal(localStorage.getItem('phone_data_v2'), '{"a":{"diary":{"x":1}');
  // corrupt myProfile must not be clobbered by default-avatar bootstrap
  const env2 = environment();
  env2.localStorage.setItem('myProfile', '{"name":"keep"');
  env2.PS.ensureDefaultMyAvatar();
  assert.equal(env2.localStorage.getItem('myProfile'), '{"name":"keep"');
});

test('B2-5 result getters distinguish missing / corrupt / unavailable (memories, profile)', () => {
  const { PS, localStorage } = environment();
  assert.equal(PS.result.getMemories('a').error.code, 'NOT_FOUND');
  localStorage.setItem('phone_data_v2', JSON.stringify({ a: { memories: { items: [{ content: 'legacy' }] } } }));
  localStorage.setItem('chat_memories_a', '{"not":"array"}');
  const r = PS.result.getMemories('a');
  assert.equal(r.ok, false, 'corrupt primary must not be hidden by legacy copy');
  assert.equal(r.error.code, 'CORRUPT_DATA');
  assert.equal(PS.getData('a', 'memories'), null, 'legacy getData must not surface stale copy over corrupt primary');
  localStorage.setItem('myProfile', '["not","object"]');
  assert.equal(PS.result.getMyProfile().error.code, 'CORRUPT_DATA');
  // push helpers must not overwrite a corrupt list with a single entry
  localStorage.setItem('api_call_logs', '[{"id":1}');
  assert.equal(PS.pushApiLog({ model: 'm', status: 'ok' }), false);
  assert.equal(localStorage.getItem('api_call_logs'), '[{"id":1}');
  localStorage.setItem('moments_notifications', 'nope{');
  assert.equal(PS.pushMomentsNotification({ id: 1 }), false);
  assert.equal(localStorage.getItem('moments_notifications'), 'nope{');
});

// ---- 1. whole-table overwrite: setData merges into fresh root ----
test('B2-1 setData/deleteData merge into latest root, preserving other buckets', () => {
  const { PS, localStorage } = environment();
  localStorage.setItem('phone_data_v2', JSON.stringify({ a: { diary: { x: 1 } }, b: { diary: { y: 2 } } }));
  // Simulate another tab writing bucket c between our read and write:
  // hook JSON.stringify is too broad; instead verify sequential merge semantics
  // plus that a root replaced just before the call is fully preserved.
  assert.equal(PS.setData('a', 'music', { s: 1 }), true);
  let rootObj = JSON.parse(localStorage.getItem('phone_data_v2'));
  assert.deepEqual(rootObj.b, { diary: { y: 2 } });
  assert.deepEqual(rootObj.a.diary, { x: 1 });
  assert.deepEqual(rootObj.a.music, { s: 1 });
  assert.equal(PS.deleteData('a', 'music'), true);
  rootObj = JSON.parse(localStorage.getItem('phone_data_v2'));
  assert.deepEqual(rootObj.a, { diary: { x: 1 } });
  assert.deepEqual(rootObj.b, { diary: { y: 2 } });
  // invalid ids never create junk buckets
  assert.equal(PS.setData('', 'diary', {}), false);
  assert.equal(PS.setData('a', '', {}), false);
});

test('B2-1 appendChatHistory merges a concurrent append instead of overwriting/losing', () => {
  const { PS, localStorage } = environment();
  localStorage.setItem('chat_history_a', JSON.stringify([{ mid: 'm1', role: 'user', text: 'one' }]));
  // Concurrent writer (another tab) lands between append's snapshot read and
  // its guarded write. Model the interleaving at a storage-read boundary:
  // on the second read of the history key, the concurrent message is already
  // persisted, so the snapshot guard must conflict and append must merge-retry
  // rather than drop m2 (or erase mX with a stale whole-table write).
  const realGet = localStorage.getItem;
  let reads = 0;
  localStorage.getItem = k => {
    if (k === 'chat_history_a' && ++reads === 2) {
      localStorage.setItem(k, JSON.stringify([
        { mid: 'm1', role: 'user', text: 'one' },
        { mid: 'mX', role: 'assistant', text: 'concurrent' },
      ]));
    }
    return realGet(k);
  };
  const r = PS.result.appendChatHistory('a', { mid: 'm2', role: 'user', text: 'two' });
  localStorage.getItem = realGet;
  assert.equal(r.ok, true);
  const hist = JSON.parse(localStorage.getItem('chat_history_a'));
  assert.deepEqual(hist.map(m => m.mid), ['m1', 'mX', 'm2'], 'concurrent message must survive append');
});

// ---- 2. deletion must not resurrect from phone_data_v2 ----
test('B2-2 ConversationRepository.remove/clearScope purge legacy copy too', () => {
  const { PS, localStorage } = environment();
  localStorage.setItem('chat_history_a', JSON.stringify([{ mid: 'm1', role: 'user', text: 'hi' }]));
  localStorage.setItem('phone_data_v2', JSON.stringify({
    a: { chat: { history: [{ mid: 'm1', role: 'user', text: 'hi' }] }, diary: { x: 1 } },
    b: { chat: { history: [{ mid: 'm9', role: 'user', text: 'other' }] } },
  }));
  const repo = PS.repository.conversations();
  const r = repo.remove('a');
  assert.equal(r.ok, true);
  assert.equal(localStorage.getItem('chat_history_a'), null);
  assert.equal(PS.getChatHistory('a').length, 0, 'deleted history must not resurrect');
  assert.equal(PS.result.getChatHistory('a').error.code, 'NOT_FOUND');
  const rootObj = JSON.parse(localStorage.getItem('phone_data_v2'));
  assert.deepEqual(rootObj.a, { diary: { x: 1 } }, 'unrelated bucket data preserved');
  assert.equal(rootObj.b.chat.history.length, 1, 'other conversation untouched');
});

test('B2-2 clearConversationMemory refuses malformed legacy bucket instead of false success', () => {
  const { PS, localStorage } = environment();
  localStorage.setItem('chat_history_a', JSON.stringify([{ mid: 'm1', role: 'user', text: 'hi' }]));
  localStorage.setItem('phone_data_v2', JSON.stringify({ a: 'malformed-bucket' }));
  assert.equal(PS.clearConversationMemory('a', true), false);
  assert.ok(localStorage.getItem('chat_history_a'), 'primary preserved when cleanup cannot be proven');
});

// ---- 2/4. settings page: delete/dismiss must use atomic clear + honest failure ----
test('B2-2 chat-settings delete/dismiss do not bare-removeItem or swallow failures', () => {
  const html = source('chat/chat/chat-settings.html');
  const dismiss = html.slice(html.indexOf("getElementById('actionGpDismiss')"));
  const dismissHandler = dismiss.slice(0, dismiss.indexOf("var gpAdvancedEntry"));
  assert.match(dismissHandler, /clearConversationHistory\(roleId\)/);
  assert.doesNotMatch(dismissHandler, /clearConversationMemory/);
  assert.doesNotMatch(dismissHandler, /catch \(e\) \{\}/);
  const del = html.slice(html.indexOf("getElementById('actionDeleteChatForever')"));
  const delHandler = del.slice(0, del.indexOf('refreshBlockUI();', del.indexOf('actionDeleteForeverBtn')));
  assert.match(delHandler, /clearConversationHistory\(roleId\)/);
  assert.doesNotMatch(delHandler, /clearConversationMemory/);
  assert.match(delHandler, /回滚失败/, 'rollback failure must be surfaced, not swallowed');
  assert.doesNotMatch(delHandler, /removeItem\(storageKey\)/);
});

// ---- 3. CHAT-06 already fixed in candidate: forward must not write chatMessages_ ----
test('B2-3 forward path writes no obsolete chatMessages_ key (candidate evidence)', () => {
  const extras = source('chat/chat/js/chat-extras.js');
  assert.doesNotMatch(extras, /setItem\(\s*['"]chatMessages_/);
  assert.match(extras, /forwardMessage\(/);
  const detail = source('chat/chat/chat-detail.html');
  assert.doesNotMatch(detail, /chatMessages_/);
});

// ---- P1-1 (review): result.setData/deleteData must not erase a bucket
// that lands between the root read and the beforeRaw read ----
test('P1-1 result.setData/deleteData survive concurrent bucket landing mid-read', () => {
  for (const mode of ['set', 'delete']) {
    const { PS, localStorage } = environment();
    localStorage.setItem('phone_data_v2', JSON.stringify({
      a: { diary: { x: 1 } }, b: { diary: { y: 2 } },
    }));
    const realGet = localStorage.getItem;
    let reads = 0;
    localStorage.getItem = k => {
      if (k === 'phone_data_v2' && ++reads === 2) {
        // Concurrent tab bucket c lands exactly at the second read:
        // the old double-read code took beforeRaw from this new root
        // while merging into the stale snapshot, erasing c with ok.
        const cur = JSON.parse(realGet(k));
        cur.c = { diary: { z: 3 } };
        localStorage.setItem(k, JSON.stringify(cur));
      }
      return realGet(k);
    };
    const r = mode === 'set'
      ? PS.result.setData('b', 'music', { s: 1 })
      : PS.result.deleteData('a', 'diary');
    localStorage.getItem = realGet;
    assert.equal(r.ok, true, mode);
    const rootObj = JSON.parse(localStorage.getItem('phone_data_v2'));
    assert.deepEqual(rootObj.c, { diary: { z: 3 } }, mode + ': concurrent bucket c must survive');
    if (mode === 'set') {
      assert.deepEqual(rootObj.a, { diary: { x: 1 } });
      assert.deepEqual(rootObj.b, { diary: { y: 2 }, music: { s: 1 } });
    } else {
      assert.equal(rootObj.a, undefined);
      assert.deepEqual(rootObj.b, { diary: { y: 2 } });
    }
  }
  // Legacy setData under the same interleaving (already correct, pin it).
  const { PS, localStorage } = environment();
  localStorage.setItem('phone_data_v2', JSON.stringify({ a: { diary: { x: 1 } } }));
  const realGet = localStorage.getItem;
  let reads = 0;
  localStorage.getItem = k => {
    if (k === 'phone_data_v2' && ++reads === 2) {
      const cur = JSON.parse(realGet(k));
      cur.c = { diary: { z: 3 } };
      localStorage.setItem(k, JSON.stringify(cur));
    }
    return realGet(k);
  };
  assert.equal(PS.setData('b', 'diary', { y: 2 }), true);
  localStorage.getItem = realGet;
  assert.deepEqual(Object.keys(JSON.parse(localStorage.getItem('phone_data_v2'))).sort(), ['a', 'b', 'c']);
});

// ---- P1-2 (review): delete/dismiss/repository-remove clear history only ----
test('P1-2 remove/clearScope/clearConversationHistory preserve memories, summary cursors, archive', () => {
  const seed = localStorage => {
    localStorage.setItem('chat_history_a', JSON.stringify([{ mid: 'm1', role: 'user', text: 'hi' }]));
    localStorage.setItem('chat_memories_a', JSON.stringify([{ content: 'keep me' }]));
    localStorage.setItem('chat_summary_pending_v1_a', '{"pending":true}');
    localStorage.setItem('chat_last_summary_a', '123');
    localStorage.setItem('chat_summary_processed_a', '7');
    localStorage.setItem('chat_memory_archive_v1_a', JSON.stringify({ revision: 'r1', hidden: ['k1'] }));
    localStorage.setItem('phone_data_v2', JSON.stringify({
      a: { chat: { history: [{ mid: 'm1' }] }, memories: { items: [{ content: 'keep me' }] }, diary: { x: 1 } },
    }));
  };
  const assertPreserved = localStorage => {
    assert.equal(localStorage.getItem('chat_history_a'), null, 'primary history cleared');
    assert.deepEqual(JSON.parse(localStorage.getItem('chat_memories_a')), [{ content: 'keep me' }]);
    assert.equal(localStorage.getItem('chat_summary_pending_v1_a'), '{"pending":true}');
    assert.equal(localStorage.getItem('chat_last_summary_a'), '123');
    assert.equal(localStorage.getItem('chat_summary_processed_a'), '7');
    assert.deepEqual(JSON.parse(localStorage.getItem('chat_memory_archive_v1_a')), { revision: 'r1', hidden: ['k1'] });
    const rootObj = JSON.parse(localStorage.getItem('phone_data_v2'));
    assert.deepEqual(rootObj.a, { memories: { items: [{ content: 'keep me' }] }, diary: { x: 1 } },
      'bucket.chat removed, bucket.memories/diary preserved');
  };
  { const { PS, localStorage } = environment(); seed(localStorage);
    assert.equal(PS.repository.conversations().remove('a').ok, true); assertPreserved(localStorage); }
  { const { PS, localStorage } = environment(); seed(localStorage);
    assert.equal(PS.repository.conversations().clearScope('a').ok, true); assertPreserved(localStorage); }
  { const { PS, localStorage } = environment(); seed(localStorage);
    assert.equal(PS.clearConversationHistory('a'), true); assertPreserved(localStorage); }
  // Malformed bucket: fail closed, nothing (incl. memories) touched.
  { const { PS, localStorage } = environment(); seed(localStorage);
    localStorage.setItem('phone_data_v2', JSON.stringify({ a: 'malformed' }));
    assert.equal(PS.clearConversationHistory('a'), false);
    assert.ok(localStorage.getItem('chat_history_a'));
    assert.ok(localStorage.getItem('chat_memories_a')); }
});

// ---- P2 (review): deleteData removes null-valued entries ----
test('P2 deleteData removes null-valued bucket entries (legacy + result)', () => {
  const { PS, localStorage } = environment();
  assert.equal(PS.setData('a', 'diary', null), true);
  assert.equal(PS.deleteData('a', 'diary'), true);
  assert.deepEqual(JSON.parse(localStorage.getItem('phone_data_v2')), {});
  assert.equal(PS.result.setData('a', 'diary', null).ok, true);
  assert.equal(PS.result.deleteData('a', 'diary').ok, true);
  assert.deepEqual(JSON.parse(localStorage.getItem('phone_data_v2')), {});
});

// ---- P2 (review): failure wording / previously ignored false results ----
test('P2 post-create/profile/forum/drawer surface save failures honestly', () => {
  const post = source('forum/post-create.html');
  assert.match(post, /已有动态数据异常，已保留原数据未覆盖/);
  assert.doesNotMatch(post, /alert\('存储空间不足，请压缩图片'\)/);
  assert.match(post, /AI 评论未能保存/);
  assert.match(source('profile/profile.html'), /coverSaved/);
  assert.match(source('forum/forum-profile.html'), /头像保存失败/);
  const drawer = source('shared/js/chat-home-r34-drawer.js');
  assert.match(drawer, /signature save not persisted/);
  assert.match(drawer, /if \(saveSignature\(input\.value\)\) closeOverlay\(\)/);
});
