import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(resolve(root, relativePath), 'utf8');

const chatBeautySource = read('shared/js/chat-beauty.js');
const chatPageSource = read('chat/chat/chat.html');
const activeCoverSource = read('shared/js/chat-v21-p0.js');
const activeBridgeSource = read('shared/js/chat-v21-bridge.js');
const chatDetailSource = read('chat/chat/chat-detail.html');
const datePageSource = read('chat/date/date.html');
const forumDetailSource = read('forum/forum-detail.html');
const callPageSource = read('chat/call/call.html');
const atomicCallSource = read('shared/js/phone/chat-history-atomic.js');
const couplePageSource = read('couple/couple.html');
const coupleAdapterSource = read('couple/couple-adapter.js');
const shopPageSource = read('wallet/shop.html');
const takeoutPageSource = read('wallet/takeout.html');
const familyCardsPageSource = read('wallet/family-cards.html');
const journeyPageSource = read('chat/date/journey.html');
const shakePageSource = read('chat/shake/shake.html');

/* ---------- 真实源码函数提取（行为级执行，不做字符串存在性断言） ---------- */

function extractFunction(source, name) {
  const marker = 'function ' + name + '(';
  const start = source.indexOf(marker);
  if (start < 0) throw new Error('未找到函数：' + name);
  let depth = 0;
  let started = false;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
      started = true;
    } else if (ch === '}') {
      depth -= 1;
      if (started && depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error('函数未闭合：' + name);
}

/* ---------- 最小 localStorage 模拟（保持键可被 Object.keys 枚举） ---------- */

function createLocalStorage(seed = {}) {
  const store = Object.assign({}, seed);
  Object.defineProperties(store, {
    getItem: {
      enumerable: false,
      value(key) {
        return Object.prototype.hasOwnProperty.call(this, key) ? this[key] : null;
      }
    },
    setItem: {
      enumerable: false,
      value(key, value) {
        this[key] = String(value);
      }
    },
    removeItem: {
      enumerable: false,
      value(key) {
        delete this[key];
      }
    }
  });
  return store;
}

/* ---------- ChatBeauty：真实执行 shared/js/chat-beauty.js ---------- */

function createWallpaperStore(images, localStorage) {
  return {
    getByKey(key) {
      if (Object.prototype.hasOwnProperty.call(images, key) && images[key]) {
        return Promise.resolve(images[key]);
      }
      // 与 shared/js/wallpaper-store.js 一致：IDB 缺失时回退 localStorage 旧值。
      return Promise.resolve(localStorage.getItem(key) || '');
    }
  };
}

function loadChatBeauty(localStorage, images = {}) {
  const win = { MAOMAOWallpaperStore: createWallpaperStore(images, localStorage) };
  const sandbox = {
    window: win,
    globalThis: win,
    localStorage,
    console,
    setTimeout,
    clearTimeout,
    Promise
  };
  runInNewContext(chatBeautySource, sandbox, { filename: 'shared/js/chat-beauty.js' });
  assert.ok(win.ChatBeauty, 'ChatBeauty 未加载');
  return win.ChatBeauty;
}

function createRoot() {
  const css = new Map();
  const style = {
    setProperty(name, value) { css.set(name, String(value)); },
    getPropertyValue(name) { return css.has(name) ? css.get(name) : ''; },
    removeProperty(name) { css.delete(name); }
  };
  const rootEl = {
    style,
    closest() { return null; },
    querySelectorAll() { return []; },
    matches() { return false; },
    setAttribute() {},
    removeAttribute() {}
  };
  return { rootEl, css };
}

async function flushPromises() {
  for (let i = 0; i < 3; i++) {
    await new Promise((done) => setTimeout(done, 0));
  }
}

function globalBeautySeed() {
  return JSON.stringify({
    v: 1,
    updatedAt: 1,
    vars: { chatBg: 'idb-image:beauty_chat_bg_global' }
  });
}

function resolveGlobalToken(localStorage) {
  const cfg = JSON.parse(localStorage.getItem('beauty_chat_global_v1') || '{}');
  return cfg && cfg.vars ? cfg.vars.chatBg : '';
}

test('ChatBeauty：角色背景只写入自己的作用域，不泄漏给其他角色', () => {
  const localStorage = createLocalStorage();
  const cb = loadChatBeauty(localStorage);
  assert.equal(cb.save('roleA', { chatBg: 'data:image/png;base64,ROLEA' }), true);
  assert.match(localStorage.getItem('beauty_chat_roleA'), /ROLEA/);
  assert.equal(localStorage.getItem('beauty_chat_roleB'), null);
  assert.equal(localStorage.getItem('beauty_chat_global_v1'), null);
  assert.equal(cb.resolve('roleA').chatBg, 'data:image/png;base64,ROLEA');
  assert.equal(cb.resolve('roleB').chatBg, '');
});

test('ChatBeauty：无角色配置时全局 IndexedDB 背景对两个角色都生效', async () => {
  const localStorage = createLocalStorage({
    beauty_chat_global_v1: globalBeautySeed()
  });
  const images = { beauty_chat_bg_global: 'data:image/png;base64,GLOBALIMG' };
  const cb = loadChatBeauty(localStorage, images);

  const rootA = createRoot();
  cb.apply('roleA', rootA.rootEl);
  await flushPromises();
  assert.match(rootA.css.get('--chat-bg-image'), /GLOBALIMG/);

  const rootB = createRoot();
  cb.apply('roleB', rootB.rootEl);
  await flushPromises();
  assert.match(rootB.css.get('--chat-bg-image'), /GLOBALIMG/);
});

test('ChatBeauty：角色背景覆盖全局，其他角色仍显示全局（不串图）', async () => {
  const localStorage = createLocalStorage({
    beauty_chat_global_v1: globalBeautySeed()
  });
  const images = {
    beauty_chat_bg_global: 'data:image/png;base64,GLOBALIMG',
    beauty_chat_bg_role_roleA: 'data:image/png;base64,ROLEAIMG'
  };
  const cb = loadChatBeauty(localStorage, images);
  assert.equal(cb.save('roleA', { chatBg: 'idb-image:beauty_chat_bg_role_roleA' }), true);

  const rootA = createRoot();
  cb.apply('roleA', rootA.rootEl);
  await flushPromises();
  assert.match(rootA.css.get('--chat-bg-image'), /ROLEAIMG/);
  assert.doesNotMatch(rootA.css.get('--chat-bg-image'), /GLOBALIMG/);

  const rootB = createRoot();
  cb.apply('roleB', rootB.rootEl);
  await flushPromises();
  assert.match(rootB.css.get('--chat-bg-image'), /GLOBALIMG/);
  assert.doesNotMatch(rootB.css.get('--chat-bg-image'), /ROLEAIMG/);
});

test('ChatBeauty：reset 角色后恢复继承全局设置且不删除全局资产', async () => {
  const localStorage = createLocalStorage({
    beauty_chat_global_v1: globalBeautySeed()
  });
  const images = {
    beauty_chat_bg_global: 'data:image/png;base64,GLOBALIMG',
    beauty_chat_bg_role_roleA: 'data:image/png;base64,ROLEAIMG'
  };
  const cb = loadChatBeauty(localStorage, images);
  cb.save('roleA', { chatBg: 'idb-image:beauty_chat_bg_role_roleA' });

  cb.reset('roleA');
  assert.equal(localStorage.getItem('beauty_chat_roleA'), null);
  assert.equal(resolveGlobalToken(localStorage), 'idb-image:beauty_chat_bg_global');

  const rootA = createRoot();
  cb.apply('roleA', rootA.rootEl);
  await flushPromises();
  assert.match(rootA.css.get('--chat-bg-image'), /GLOBALIMG/);
  assert.equal(images.beauty_chat_bg_role_roleA, 'data:image/png;base64,ROLEAIMG');
});

test('ChatBeauty：save(chatBg:null) 清除角色覆盖并恢复全局', async () => {
  const localStorage = createLocalStorage({
    beauty_chat_global_v1: globalBeautySeed()
  });
  const images = {
    beauty_chat_bg_global: 'data:image/png;base64,GLOBALIMG',
    beauty_chat_bg_role_roleA: 'data:image/png;base64,ROLEAIMG'
  };
  const cb = loadChatBeauty(localStorage, images);
  cb.save('roleA', { chatBg: 'idb-image:beauty_chat_bg_role_roleA' });
  assert.equal(cb.save('roleA', { chatBg: null }), true);

  const roleCfg = JSON.parse(localStorage.getItem('beauty_chat_roleA') || '{}');
  assert.equal(roleCfg.vars.chatBg, undefined);
  assert.equal(cb.resolve('roleA').chatBg, 'idb-image:beauty_chat_bg_global');

  const rootA = createRoot();
  cb.apply('roleA', rootA.rootEl);
  await flushPromises();
  assert.match(rootA.css.get('--chat-bg-image'), /GLOBALIMG/);
});

test('ChatBeauty：旧 chat_bg_<roleId> 仍按角色回落，不串到其他角色', async () => {
  const localStorage = createLocalStorage({
    chat_bg_roleA: 'data:image/png;base64,LEGACYA'
  });
  const cb = loadChatBeauty(localStorage);

  const rootA = createRoot();
  cb.apply('roleA', rootA.rootEl);
  await flushPromises();
  assert.match(rootA.css.get('--chat-bg-image') || '', /LEGACYA/);

  const rootB = createRoot();
  cb.apply('roleB', rootB.rootEl);
  await flushPromises();
  assert.equal(rootB.css.get('--chat-bg-image') || '', '');
});

test('ChatBeauty：保存或重置一个角色不影响其他角色与全局配置', () => {
  const localStorage = createLocalStorage({
    beauty_chat_global_v1: globalBeautySeed(),
    beauty_chat_roleB: JSON.stringify({ v: 1, updatedAt: 1, vars: { chatBg: 'data:image/png;base64,ROLEB' } })
  });
  const cb = loadChatBeauty(localStorage);
  const beforeGlobal = localStorage.getItem('beauty_chat_global_v1');
  const beforeRoleB = localStorage.getItem('beauty_chat_roleB');

  cb.save('roleA', { chatBg: 'data:image/png;base64,ROLEA' });
  cb.reset('roleA');

  assert.equal(localStorage.getItem('beauty_chat_global_v1'), beforeGlobal);
  assert.equal(localStorage.getItem('beauty_chat_roleB'), beforeRoleB);
});

/* ---------- 封面：真实执行 chat.html / my-moments.html 的读写函数 ---------- */

function loadChatCoverFunctions(localStorage) {
  const sandbox = {
    localStorage,
    console,
    _storage: undefined,
    PROFILE_KEY: 'myProfile',
    CHAT_LIST_COVER_KEY: 'chat_list_cover_v1',
    CHAT_LIST_COVER_MIGRATED_KEY: 'chat_list_cover_migrated_v1',
    alert() {}
  };
  const code = ['loadProfile', 'loadChatListCover', 'saveChatListCover']
    .map((name) => extractFunction(chatPageSource, name))
    .join('\n');
  runInNewContext(code, sandbox, { filename: 'chat/chat/chat.html#cover' });
  return {
    load: () => sandbox.loadChatListCover(),
    save: (value) => sandbox.saveChatListCover(value)
  };
}

function loadMyHomeCoverFunctions(localStorage) {
  // Execute the actual current R21 persistence code with the legacy local
  // fallback store (not an unreachable page's obsolete cover functions).
  const sandbox={localStorage,Promise,store:()=>null,nextBackgroundRevision:()=>1};
  const code=['lsGet','readKey','writeKey'].map(name=>extractFunction(activeCoverSource,name)).join('\n');
  runInNewContext(code,sandbox,{filename:'shared/js/chat-v21-p0.js#cover'});
  return {load:()=>sandbox.readKey('moments_cover_bg'),save:value=>sandbox.writeKey('moments_cover_bg',value)};
}

function paintLegacyPersonalCover(localStorage){
  // Exercise the exact scoped read-only fallback in the active route.
  const start=activeBridgeSource.indexOf("var personalCover = document.querySelector('#p-moments .moment-cover>.photo');");
  const end=activeBridgeSource.indexOf('var chatId = window.__MAO_V21_CHAT_ID__',start);
  assert.ok(start>=0&&end>start);
  const photo={style:{backgroundImage:''}};
  const document={querySelector(selector){assert.equal(selector,'#p-moments .moment-cover>.photo');return photo;}};
  runInNewContext(activeBridgeSource.slice(start,end),{document,localStorage},{filename:'shared/js/chat-v21-bridge.js#legacy-cover'});
  return photo.style.backgroundImage;
}

test('封面：聊天列表封面只从 myProfile.cover 迁移一次', () => {
  const localStorage = createLocalStorage({
    myProfile: JSON.stringify({ cover: 'profile.png' })
  });
  const chatCover = loadChatCoverFunctions(localStorage);

  assert.equal(chatCover.load(), 'profile.png');
  assert.equal(localStorage.getItem('chat_list_cover_migrated_v1'), '1');

  localStorage.setItem('myProfile', JSON.stringify({ cover: 'profile-changed.png' }));
  assert.equal(chatCover.load(), 'profile.png');
});

test('封面：显式保存聊天列表封面后，myProfile.cover 编辑不能替换它', () => {
  const localStorage = createLocalStorage({
    myProfile: JSON.stringify({ cover: 'profile.png' })
  });
  const chatCover = loadChatCoverFunctions(localStorage);

  assert.equal(chatCover.save('chat.png'), true);
  localStorage.setItem('myProfile', JSON.stringify({ cover: 'profile-changed.png' }));
  assert.equal(chatCover.load(), 'chat.png');
});

test('封面：清空聊天列表封面后不会被 myProfile.cover 再次迁移覆盖', () => {
  const localStorage = createLocalStorage({
    myProfile: JSON.stringify({ cover: 'profile.png' })
  });
  const chatCover = loadChatCoverFunctions(localStorage);

  assert.equal(chatCover.save(''), true);
  assert.equal(localStorage.getItem('chat_list_cover_migrated_v1'), '1');
  assert.equal(chatCover.load(), '');
});

test('封面：聊天列表封面与我的主页封面互不覆盖', async () => {
  const localStorage = createLocalStorage({
    myProfile: JSON.stringify({ cover: 'profile.png' })
  });
  const chatCover = loadChatCoverFunctions(localStorage);
  const homeCover = loadMyHomeCoverFunctions(localStorage);

  chatCover.save('chat.png');
  assert.equal(await homeCover.save('home.png'),true);
  assert.equal(chatCover.load(), 'chat.png');
  assert.equal(await homeCover.load(), 'home.png');

  localStorage.setItem('myProfile', JSON.stringify({ cover: 'profile-new.png' }));
  assert.equal(chatCover.load(), 'chat.png');
  assert.equal(await homeCover.load(), 'home.png');
});

test('封面：我的主页封面清空后保持为空，不回落到共享 myProfile.cover', async () => {
  const localStorage = createLocalStorage({
    myProfile: JSON.stringify({ cover: 'profile.png' })
  });
  const homeCover = loadMyHomeCoverFunctions(localStorage);

  assert.equal(await homeCover.save(''), true);
  assert.equal(localStorage.getItem('r4bg_moments_cover_bg'), '');
  assert.equal(await homeCover.load(), '');
  assert.equal(paintLegacyPersonalCover(localStorage),'');
});

test('封面：两套独立封面都存在时，编辑 myProfile.cover 不改变任何一套', async () => {
  const localStorage = createLocalStorage({
    myProfile: JSON.stringify({ cover: 'profile.png' }),
    chat_list_cover_v1: 'chat.png',
    chat_list_cover_migrated_v1: '1',
    r4bg_moments_cover_bg: 'home.png',
    my_home_cover_v1: 'data:image/png;base64,SE9NRQ==',
    my_home_cover_migrated_v1: '1'
  });
  const chatCover = loadChatCoverFunctions(localStorage);
  const homeCover = loadMyHomeCoverFunctions(localStorage);

  localStorage.setItem('myProfile', JSON.stringify({ cover: 'profile-edited.png' }));
  assert.equal(chatCover.load(), 'chat.png');
  assert.equal(await homeCover.load(), 'home.png');
});

test('封面：旧主页图片仍被新版只读恢复，且不覆盖聊天列表或个人资料数据',()=>{
 const storage=createLocalStorage({my_home_cover_v1:'data:image/png;base64,SE9NRQ==',my_home_cover_migrated_v1:'1',chat_list_cover_v1:'chat.png',myProfile:JSON.stringify({cover:'profile.png'})});
 const before=JSON.stringify(storage);
 assert.equal(paintLegacyPersonalCover(storage),'url("data:image/png;base64,SE9NRQ==")');
 assert.equal(JSON.stringify(storage),before);
 storage.setItem('my_home_cover_v1','javascript:alert(1)');
 assert.equal(paintLegacyPersonalCover(storage),'');
});

/* ---------- 名片：真实执行 chat-detail.html 的历史读写函数 ---------- */

function loadHistoryFunctions(storageSlots, contactId = 'roleA', sharedStorage) {
  const warnings = [];
  // Real chat pages bind storageKey to the role opened at page load. A role
  // switch requires a new page; changing the global role must never reroute
  // reads or writes to a different conversation.
  const localStorage = sharedStorage || createLocalStorage();
  for (const [id, history] of Object.entries(storageSlots)) {
    const key = 'chat_history_' + id;
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify(history));
    }
  }
  const sandbox = {
    isGroupChat: false,
    singleChatTurnSnapshots: new WeakMap(),
    _chatHistoryUnreadable: false,
    console: { ...console, warn(message, ...args) { warnings.push([message, ...args]); } },
    warnings,
    localStorage,
    currentCharacter: { id: contactId },
    storageKey: 'chat_history_' + contactId,
    removeLegacyStickerCaptions: (list, raw) => sandbox._rememberChatBaseline(list, raw),
    getInitialMessages: () => [],
    _resetWarnCooldown() {},
    _shouldWarnAgain: () => false,
    _chatHistoryUnreadable: false,
    showToast() {},
    _storage: {
      getChatHistory(id) {
        const raw = localStorage.getItem('chat_history_' + id);
        if (raw === null) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) throw new Error('chat history is not an array');
        return parsed;
      },
      saveChatHistory(id, list) {
        // Simulate the real PhoneStorage contract: persist to the authoritative
        // per-role key so chat-detail can independently verify the readback.
        if (typeof id !== 'string' || !id || !Array.isArray(list)) return false;
        const key = 'chat_history_' + id;
        const before = localStorage.getItem(key);
        if (before !== null && !Array.isArray(JSON.parse(before))) return false;
        const bytes = JSON.stringify(list);
        localStorage.setItem(key, bytes);
        if (localStorage.getItem(key) !== bytes) return false;
        storageSlots[id] = JSON.parse(bytes);
        return true;
      }
    }
  };
  sandbox.ensureChatHistoryReady = (initial) => {
    const key = 'chat_history_' + sandbox.currentCharacter.id;
    if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(initial ?? []));
  };
  const code = 'var _chatHistoryBaselines = new WeakMap();\n' +
    ['_rememberChatBaseline', '_inheritChatBaseline', '_messageIdentity', '_readBackHistory', '_verifyHistoryRoundTrip', 'loadMessages', 'saveMessages']
    .map((name) => extractFunction(chatDetailSource, name))
    .join('\n');
  runInNewContext(code, sandbox, { filename: 'chat/chat/chat-detail.html#history' });
  return sandbox;
}

test('名片：卡片快照只写入当前会话历史，不在其他会话出现', () => {
  const slots = {};
  const shared = createLocalStorage();
  const roleA = loadHistoryFunctions(slots, 'roleA', shared);
  const card = {
    role: 'user',
    type: 'card',
    card: { id: 'card-1', name: '卡片甲', avatar: '' },
    time: 1,
    mid: 'm1'
  };

  roleA.loadMessages(); // allow fixture initialization before taking the write snapshot
  const listA = roleA.loadMessages();
  listA.push(card);
  assert.equal(roleA.saveMessages(listA), true);
  assert.deepEqual(JSON.parse(JSON.stringify(roleA.loadMessages())), [card]);
  assert.match(JSON.stringify(slots.roleA), /卡片甲/);
  assert.match(shared.getItem('chat_history_roleA'), /卡片甲/);

  const roleB = loadHistoryFunctions(slots, 'roleB', shared);
  assert.deepEqual(JSON.parse(JSON.stringify(roleB.loadMessages())), []);
  assert.equal(JSON.stringify(slots.roleB || []).includes('卡片甲'), false);
  assert.equal((shared.getItem('chat_history_roleB') || '').includes('卡片甲'), false);
});

test('名片：刷新后仍只从所属会话读回，不与其他角色共享存储槽', () => {
  const slots = {
    roleA: [{ role: 'user', type: 'card', card: { id: 'card-1', name: '卡片甲', avatar: '' }, time: 1, mid: 'm1' }],
    roleB: [{ role: 'received', text: 'B 的普通消息', time: 2, mid: 'm2' }]
  };
  const shared = createLocalStorage();
  const roleA = loadHistoryFunctions(slots, 'roleA', shared);
  const reloadedA = roleA.loadMessages();
  assert.equal(reloadedA.length, 1);
  assert.equal(reloadedA[0].card.name, '卡片甲');

  const roleB = loadHistoryFunctions(slots, 'roleB', shared);
  const reloadedB = roleB.loadMessages();
  assert.equal(reloadedB.length, 1);
  assert.equal(reloadedB[0].text, 'B 的普通消息');
  assert.equal(reloadedB.some((msg) => msg.type === 'card'), false);
});

test('名片：页面打开后角色 ID 变化不能将名片写入另一会话', () => {
  const slots = { roleB: [{ role: 'received', text: '原角色 B 的消息', mid: 'b1' }] };
  const shared = createLocalStorage();
  const roleA = loadHistoryFunctions(slots, 'roleA', shared);
  roleA.loadMessages();
  const originalB = shared.getItem('chat_history_roleB');
  roleA.currentCharacter = { id: 'roleB' };
  assert.deepEqual(JSON.parse(JSON.stringify(roleA.loadMessages())), []);
  assert.equal(roleA.saveMessages([
    { role: 'user', type: 'card', card: { name: '不应串写的名片' }, mid: 'm2' }
  ]), false);
  assert.equal(shared.getItem('chat_history_roleB'), originalB);
  assert.equal(JSON.stringify(slots.roleB).includes('不应串写的名片'), false);
  assert.ok(roleA.warnings.some(([message]) => String(message).includes('聊天角色标识发生变化')), 'role switch must emit the isolation warning');
});


/* ---------- 跨页面写入：失败必须显式反馈，且不留下未保存的内存状态 ---------- */

function loadDateSaveHistory(storage, localStorage = createLocalStorage(), storyLife = null) {
  const toasts = [];
  const sandbox = {
    window: { ChatHistoryAtomic: storage },
    historyMutationPending: false,
    storyLife,
    roleId: 'roleA',
    HISTORY_KEY: 'chat_history_roleA',
    localStorage,
    toast: (message) => toasts.push(message),
    console: { error() {} }
  };
  runInNewContext('async ' + extractFunction(datePageSource, 'saveHistory'), sandbox, {
    filename: 'chat/date/date.html#saveHistory'
  });
  return { save: sandbox.saveHistory, toasts, localStorage };
}

// Keep the historical regression identity for the replacement atomic storage implementation.
test('赴约历史：PhoneStorage 写入失败时回滚本次变更并提示，不冒充成功', async () => {
  const original = [{ role: 'user', text: '旧内容', time: 1 }];
  const candidate = original.slice();
  candidate.push({ role: 'user', text: '新内容', time: 2 });
  const sandbox = loadDateSaveHistory({
    replaceIfUnchanged: async () => ({ ok: false, error: { code: 'QUOTA_EXCEEDED' } })
  });

  assert.equal(await sandbox.save(candidate, original), false);
  assert.deepEqual(candidate, original, '失败时必须恢复原数组，避免 UI 将未保存消息留作已完成状态');
  assert.equal(sandbox.toasts.length, 1);
  assert.match(sandbox.toasts[0], /保存失败/);
});

// Keep the historical regression identity for the replacement atomic storage implementation.
test('赴约历史：写入返回成功但读回内容不一致时仍判失败并回滚', async () => {
  const original = [{ role: 'assistant', text: '旧回复', time: 1 }];
  const candidate = original.slice();
  candidate.push({ role: 'user', text: '待保存', time: 2 });
  const sandbox = loadDateSaveHistory({
    replaceIfUnchanged: async () => ({ ok: false, error: { code: 'VERIFY_FAILED' } })
  });

  assert.equal(await sandbox.save(candidate, original), false);
  assert.deepEqual(candidate, original);
  assert.match(sandbox.toasts[0], /保存失败/);
});

test('赴约历史：读回数组长度相同但本次变更内容被改写时仍判失败', async () => {
  const key = 'chat_history_roleA';
  const original = [{ role: 'assistant', text: '旧回复', time: 1 }];
  const candidate = original.concat([{ role: 'user', text: '待保存', time: 2, mode: 'date' }]);
  const expectedLength = candidate.length;
  const storage = createLocalStorage({ [key]: JSON.stringify(original) });
  let attemptedWrites = 0;
  const adapter = {
    getItem: key => storage.getItem(key),
    setItem(key, raw) {
      attemptedWrites++;
      const list = JSON.parse(raw);
      assert.equal(list.length, expectedLength);
      list[list.length - 1].text = '被错误改写的内容';
      storage.setItem(key, JSON.stringify(list));
    }
  };
  const win = {
    localStorage: adapter,
    navigator: { locks: { request: async (_name, _opts, callback) => callback() } }
  };
  runInNewContext(atomicCallSource, { window: win }, {
    filename: 'shared/js/phone/chat-history-atomic.js'
  });
  const sandbox = loadDateSaveHistory(win.ChatHistoryAtomic, adapter);
  assert.equal(await sandbox.save(candidate, original), false,
    'the real atomic writer must reject equal-length altered readback');
  assert.deepEqual(candidate, original, 'restore only the in-memory candidate');
  assert.equal(attemptedWrites, 1, 'do not overwrite uncertain persisted data');
  const readback = JSON.parse(storage.getItem(key));
  assert.equal(readback.length, expectedLength);
  assert.equal(readback[1].text, '被错误改写的内容');
  assert.match(sandbox.toasts[0], /保存失败/);
});

test('赴约历史：其他标签页修改历史时回滚本次写入', async () => {
  const original = [{ role: 'assistant', text: '旧回复', time: 1 }];
  const candidate = original.slice();
  candidate.push({ role: 'user', text: '我刚发送的内容', time: 2, mode: 'date' });
  const sandbox = loadDateSaveHistory({
    replaceIfUnchanged: async () => ({ ok: false, error: { code: 'CONFLICT' } })
  });

  assert.equal(await sandbox.save(candidate, original), false);
  assert.deepEqual(candidate, original);
  assert.match(sandbox.toasts[0], /其他窗口更新/);
});

test('赴约历史：成功写入后必须完整读回同一数组才返回成功', async () => {
  let persisted = [];
  const candidate = [{ role: 'user', text: '新消息', time: 2, mode: 'date', scene: '咖啡馆' }];
  const sandbox = loadDateSaveHistory({
    replaceIfUnchanged: async (id, expected, list, initial) => {
      assert.equal(id, 'roleA');
      assert.equal(expected.length, 0);
      assert.equal(initial.length, 0);
      persisted = JSON.parse(JSON.stringify(list));
      return { ok: true };
    }
  });

  assert.equal(await sandbox.save(candidate, []), true);
  assert.deepEqual(persisted, candidate);
  assert.deepEqual(sandbox.toasts, []);
});

test('赴约历史：剧情已结束或归属变化时保持写入保护并回滚', async () => {
  const original = [{ role: 'assistant', text: '旧内容', time: 1 }];
  const candidate = original.concat([{ role: 'user', text: '不可保存', time: 2 }]);
  let writes = 0;
  const sandbox = loadDateSaveHistory({ replaceIfUnchanged: async () => { writes++; return { ok: true }; } }, createLocalStorage(), {
    guardedHistory: async () => null
  });
  assert.equal(await sandbox.save(candidate, original), false);
  assert.equal(writes, 0);
  assert.deepEqual(candidate, original);
  assert.match(sandbox.toasts[0], /保存失败/);
});

test('赴约历史：有效剧情通过生命周期守卫调用原子写入', async () => {
  const candidate = [{ role: 'user', text: '新消息', time: 2 }];
  let guards = 0, writes = 0;
  const sandbox = loadDateSaveHistory({ replaceIfUnchanged: async () => { writes++; return { ok: true }; } }, createLocalStorage(), {
    guardedHistory: async commit => { guards++; return commit(); }
  });
  assert.equal(await sandbox.save(candidate, []), true);
  assert.equal(guards, 1);
  assert.equal(writes, 1);
  assert.deepEqual(sandbox.toasts, []);
});

// Keep the historical regression identity for the replacement atomic storage implementation.
test('赴约历史：没有 PhoneStorage 时 localStorage 写入异常也会回滚', async () => {
  const original = [{ role: 'assistant', text: '旧内容', time: 1 }];
  const candidate = original.slice();
  candidate.push({ role: 'user', text: '新内容', time: 2 });
  const localStorage = {
    getItem() { return null; },
    setItem() { throw new Error('quota exceeded'); }
  };
  const sandbox = loadDateSaveHistory(null, localStorage);

  assert.equal(await sandbox.save(candidate, original), false);
  assert.deepEqual(candidate, original);
  assert.match(sandbox.toasts[0], /保存失败/);
});

function loadForumSharePost(atomic, localStorage = createLocalStorage()) {
  const alerts = [];
  const sandbox = {
    window: { ChatHistoryAtomic: atomic },
    localStorage,
    alert: (message) => alerts.push(message),
    console: { warn() {}, error() {} },
    postBody: () => '测试帖子正文',
    postTitle: () => '测试帖子标题'
  };
  runInNewContext('async ' + extractFunction(forumDetailSource, 'sharePost'), sandbox, {
    filename: 'forum/forum-detail.html#sharePost'
  });
  localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'roleA', name: '角色甲' }]));
  return { share: sandbox.sharePost, alerts, localStorage };
}

test('论坛分享：PhoneStorage 保存失败时不显示分享成功', async () => {
  const sandbox = loadForumSharePost({
    appendIf: async () => ({ ok: false })
  });

  await sandbox.share();
  assert.equal(sandbox.alerts.length, 1);
  assert.match(sandbox.alerts[0], /分享失败/);
  assert.doesNotMatch(sandbox.alerts[0], /已分享给/);
});

test('论坛分享：保存并读回目标角色消息后才显示成功', async () => {
  let persisted = [];
  const sandbox = loadForumSharePost({
    appendIf: async (id, message) => {
      assert.equal(id, 'roleA');
      persisted.push(message);
      return { ok: true };
    }
  });

  await sandbox.share();
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].role, 'user');
  assert.match(persisted[0].text, /测试帖子正文/);
  assert.equal(sandbox.alerts.length, 1);
  assert.match(sandbox.alerts[0], /已分享给 角色甲/);
});


function loadGroupCallEndCall(options = {}) {
  const alerts = [];
  const sessionValues = {};
  const original = options.history || [{ mid: 'saved', type: 'image', assetId: 'old-photo' }];
  const localStorage = createLocalStorage({
    chat_history_groupA: JSON.stringify(original)
  });
  const callWindow = {
    localStorage,
    navigator: options.withLocks === false ? {} : {
      locks: { request: async (_name, _opts, callback) => callback() }
    },
    location: { href: '' }
  };
  runInNewContext(atomicCallSource, { window: callWindow }, {
    filename: 'shared/js/phone/chat-history-atomic.js'
  });
  const hangup = { disabled: false };
  const sandbox = {
    connectTimer: null,
    tickTimer: null,
    clearTimeout() {},
    clearInterval() {},
    document: { getElementById: () => hangup },
    sessionStorage: {
      setItem(key, value) { sessionValues[key] = String(value); }
    },
    roleId: 'groupA',
    callType: 'voice',
    connected: true,
    seconds: 65,
    isGroupCall: true,
    currentGroup: { members: [{ nickname: '成员甲' }] },
    window: callWindow,
    localStorage,
    formatTime: (seconds) => String(seconds),
    alert: (message) => alerts.push(message),
    console: { error() {} },
    encodeURIComponent
  };
  // endCall is now async; extractFunction handles the body but not the prefix.
  runInNewContext('var endingCall=false;\nasync ' +
    extractFunction(callPageSource, 'endCall'), sandbox, {
    filename: 'chat/call/call.html#endCall'
  });
  return {
    endCall: sandbox.endCall, alerts, sessionValues, window: callWindow,
    hangup, history: () => JSON.parse(localStorage.getItem('chat_history_groupA'))
  };
}

// Keep the historical regression identity for the replacement atomic storage implementation.
test('群通话：保存并读回通话卡片后才视为聊天记录已保存', async () => {
  const sandbox = loadGroupCallEndCall();
  await sandbox.endCall();
  const history = sandbox.history();
  assert.equal(history.length, 2);
  assert.deepEqual(history[0], { mid: 'saved', type: 'image', assetId: 'old-photo' });
  assert.equal(history[1].type, 'call');
  assert.equal(history[1].call.title, '群语音通话');
  assert.deepEqual(Array.from(history[1].call.participants), ['成员甲']);
  assert.equal(sandbox.hangup.disabled, true);
  assert.deepEqual(sandbox.alerts, []);
  assert.match(sandbox.window.location.href, /chat-detail\.html\?id=groupA/);
});

test('群通话：重复点击挂断只产生一张通话卡片', async () => {
  const sandbox = loadGroupCallEndCall();
  await Promise.all([sandbox.endCall(), sandbox.endCall()]);
  assert.equal(sandbox.history().length, 2);
});

// Keep the historical regression identity for the replacement atomic storage implementation.
test('群通话：PhoneStorage 写入失败时明确提示，不把失败当成功', async () => {
  const sandbox = loadGroupCallEndCall({ withLocks: false });
  await sandbox.endCall();
  assert.deepEqual(sandbox.history(), [
    { mid: 'saved', type: 'image', assetId: 'old-photo' }
  ]);
  assert.equal(sandbox.alerts.length, 1);
  assert.match(sandbox.alerts[0], /群通话记录未能保存/);
  assert.match(sandbox.window.location.href, /chat-detail\.html\?id=groupA/);
});

test('情侣绑定：缺少可信邀请通道时不写聊天，只有经确认的角色邀请才能进入聊天，独立资料可保存', async () => {
  // The original signed prototype's fallback was explicitly made inert;
  // the independent hash-normalization test guards every original byte.
  const fallback = extractFunction(couplePageSource, 'transmitInvite');
  assert.match(fallback, /邀请暂不可用，未发送/);
  assert.doesNotMatch(fallback, /maomaoSendChatMessage|ChatHistoryAtomic|appendIf|localStorage|SENT TO CHAT|setTimeout/);
  assert.match(couplePageSource, /couple-ai-invitation\.js/);
  assert.match(couplePageSource, /couple-adapter\.js/);
  const start = coupleAdapterSource.indexOf('window.transmitInvite=async function(){');
  const end = coupleAdapterSource.indexOf('\n  };', start);
  assert.ok(start >= 0 && end > start);
  const handler = coupleAdapterSource.slice(start, end + '\n  };'.length);
  assert.match(handler, /邀请暂不可用，未发送/);
  assert.match(handler, /textContent='\[ RETRY \]'/);
  assert.doesNotMatch(handler, /ChatHistoryAtomic|appendIf\(|localStorage|maomaoSendChatMessage|dispatchEvent|setTimeout|SENT TO CHAT|已绑定/);
  const make = (service,existing=null)=>{
    const states={inviteStatus:{textContent:''},transmitBtn:{textContent:''}}, toasts=[], location={href:''};
    const box={window:{},roleId:'role-a',recipientRole:{id:'role-a'},invitationService:service,inviteBusy:false,activePortraitAccount:()=>true,inviteRecord:()=>existing,paintInviteState(){},renderDisplay(){},renderArchive(){},toast:t=>toasts.push(t),$:id=>states[id],chatLink:()=>'/chat/r21.html?id=role-a',location};
    runInNewContext(handler,box);return {box,states,toasts,location,run:box.window.transmitInvite};
  };
  const unavailable=make(null);await unavailable.run();
  assert.equal(unavailable.states.inviteStatus.textContent,'邀请暂不可用，未发送');
  assert.equal(unavailable.states.transmitBtn.textContent,'[ RETRY ]');
  assert.equal(unavailable.location.href,'');
  let sends=0;const pending=make({send:async id=>{assert.equal(id,'role-a');sends++;return {status:'pending'};}});
  await pending.run();assert.equal(sends,1);assert.equal(pending.location.href,'/chat/r21.html?id=role-a');
  assert.deepEqual(pending.toasts,['已发到角色聊天，尚未绑定']);
  const rejected=make({send:async()=>{throw Error('storage failed');}});
  await rejected.run();assert.equal(rejected.location.href,'');assert.deepEqual(rejected.toasts,['邀请发送尚未确认，请重试']);
  const already=make({send:async()=>{assert.fail('duplicate invitation');}},{status:'pending'});
  await already.run();assert.equal(already.location.href,'/chat/r21.html?id=role-a');
  assert.match(coupleAdapterSource, /if \(!write\(K\.profile, next\)\) return;/);
  assert.match(coupleAdapterSource, /toast\('资料已保存'\)/);
  assert.ok(!coupleAdapterSource.includes('资料已保存，但邀请消息'), '邀请失败不得复用资料保存成功提示');
});


function loadWalletMessageWriter(source, functionName, storage, localStorage = createLocalStorage()) {
  const sandbox = {
    window: { ChatHistoryAtomic: storage },
    localStorage,
    console: { error() {} },
    toast() {}
  };
  runInNewContext('async ' + extractFunction(source, functionName), sandbox, {
    filename: 'wallet#' + functionName
  });
  return { write: sandbox[functionName], localStorage };
}

test('钱包消息：商店与外卖写入器只追加到指定角色，不串写其他会话', async () => {
  for (const [source, functionName] of [
    [shopPageSource, 'appendChatHistoryMessage'],
    [takeoutPageSource, 'appendChatHistoryMessage']
  ]) {
    const records = {
      roleA: [{ role: 'assistant', text: 'A 的旧消息', time: 1 }],
      roleB: [{ role: 'assistant', text: 'B 的旧消息', time: 2 }]
    };
    const storage = {
      appendIf: async (id, message) => {
        records[id].push(message);
        return { ok: true };
      }
    };
    const writer = loadWalletMessageWriter(source, functionName, storage);
    const notice = { role: 'user', type: 'text', text: '只属于 A 的付款通知', time: 3 };

    assert.equal(await writer.write('roleA', notice), true);
    assert.equal(records.roleA.length, 2);
    assert.equal(records.roleA[1].text, notice.text);
    assert.equal(records.roleB.length, 1);
    assert.equal(records.roleB[0].text, 'B 的旧消息');
  }
});

test('钱包消息：写入失败或读回缺失时返回失败，不把通知当成成功', async () => {
  const failedSave = loadWalletMessageWriter(shopPageSource, 'appendChatHistoryMessage', {
    appendIf: async () => ({ ok: false })
  });
  assert.equal(await failedSave.write('roleA', {
    role: 'user', type: 'text', text: '失败通知', time: 4
  }), false);

  const failedReadback = loadWalletMessageWriter(takeoutPageSource, 'appendChatHistoryMessage', {
    appendIf: async () => undefined
  });
  assert.equal(await failedReadback.write('roleA', {
    role: 'user', type: 'text', text: '读回缺失', time: 5
  }), false);
});

test('亲属卡通知：失败状态不会被普通卡片成功提示覆盖', async () => {
  const writer = loadWalletMessageWriter(familyCardsPageSource, 'appendRoleNotice', {
    appendIf: async () => ({ ok: false })
  });
  assert.equal(await writer.write({ roleId: 'roleA' }, '卡片通知'), false);
  assert.match(familyCardsPageSource, /var noticeSaved = !verb \|\| await appendRoleNotice\(card, verb\)/);
  assert.match(familyCardsPageSource, /卡片操作已保存，但聊天通知未写入/);
});

test('商店和外卖：交易成功但聊天通知失败时显示合并后的明确状态', async () => {
  assert.match(shopPageSource, /var chatNoticeFailed = \(await Promise\.all\(chatNotices\)\)\.includes\(false\)/);
  assert.match(shopPageSource, /订单已完成，但聊天通知未保存/);
  assert.match(takeoutPageSource, /var chatNoticeFailed = \(await Promise\.all\(chatNotices\)\)\.includes\(false\)/);
  assert.match(takeoutPageSource, /下单成功，但聊天通知未保存/);
  // The request card now uses the guarded wallet/atomic-history service.
  // Successful append is still required before the success notification.
  assert.match(takeoutPageSource, /await window\.MaoTakeoutRequest\.send\(roleId,[\s\S]*?toast\('已向 ' \+ roleName \+ ' 发出代付卡片'\);[\s\S]*?catch\(error\) \{[\s\S]*?toast\(error\.message \|\| '代付请求没有保存，请重试'\)/);
  const requestSource = read('shared/js/phone/takeout-request.js');
  assert.match(requestSource, /await w\.ChatHistoryAtomic\.appendIf\(id,card,guard,\[\]\);[\s\S]*?if\(!result\?\.ok\)throw Error/);
});


function loadJourneyMessageWriter(storage, saved = []) {
  // Exercise the CURRENT atomic append pathway, not the retired saveHistory
  // whole-history writer. Seed the same authoritative primary key read by the page.
  let persisted = JSON.parse(JSON.stringify(saved));
  let attempts = 0;
  let warnings = 0;
  let stateWrites = 0;
  const localStorage = createLocalStorage({
    chat_history_roleA: JSON.stringify(saved)
  });
  const sandbox = {
    window: {
      ChatHistoryAtomic: {
        async appendIf(id, entry, predicate) {
          attempts += 1;
          assert.equal(id, 'roleA');
          const latest = JSON.parse(localStorage.getItem('chat_history_roleA'));
          if (!predicate(latest)) return { ok: false, error: { code: 'STALE_CONTEXT' } };
          const next = latest.concat([JSON.parse(JSON.stringify(entry))]);
          const savedOk = await storage.saveChatHistory(id, next, (value) => {
            persisted = JSON.parse(JSON.stringify(value));
            localStorage.setItem('chat_history_roleA', JSON.stringify(value));
          });
          return savedOk
            ? { ok: true }
            : { ok: false, error: { code: 'STORAGE_WRITE_FAILED' } };
        }
      }
    },
    localStorage,
    roleId: 'roleA',
    historyKey: 'chat_history_roleA',
    stateKey: 'chat_journey_state_roleA',
    state: { startedAt: 1000, scene: '咖啡馆', sentStages: [], messages: ['刚出门'] },
    stages: [{ at: 0 }],
    console: { error() {} },
    saveState() { stateWrites += 1; },
    showStorageWarning() { warnings += 1; }
  };
  assert.match(journeyPageSource, /async function appendJourneyMessage\(/);
  const source = [
    'var pendingJourneyStageWrites = Object.create(null);',
    extractFunction(journeyPageSource, 'readJourneyPrimary'),
    extractFunction(journeyPageSource, 'hasJourneyStage'),
    extractFunction(journeyPageSource, 'appendJourneyMessage').replace(/^function /, 'async function ')
  ].join('\n') + '\nappendJourneyMessage;';
  const append = runInNewContext(source, sandbox, { filename: 'chat/date/journey.html#appendJourneyMessage' });
  return {
    append,
    state: sandbox.state,
    read: () => JSON.parse(JSON.stringify(persisted)),
    get attempts() { return attempts; },
    get warnings() { return warnings; },
    get stateWrites() { return stateWrites; }
  };
}

test('赴约行程：阶段消息写入失败时不标记已发送，并在下一帧重试', async () => {
  let allowSave = false;
  const writer = loadJourneyMessageWriter({
    saveChatHistory(id, list, persist) {
      assert.equal(id, 'roleA');
      if (!allowSave) return false;
      persist(list);
      return true;
    }
  });

  await writer.append(0);
  assert.deepEqual(writer.state.sentStages, [], '失败时不能写入 sentStages');
  assert.equal(writer.read().length, 0);
  assert.equal(writer.warnings, 1);

  allowSave = true;
  await writer.append(0);
  assert.deepEqual(writer.state.sentStages, [0]);
  assert.equal(writer.read().length, 1);
  assert.equal(writer.read()[0].mode, 'journey');
  assert.equal(writer.read()[0].journeyStage, 0);
  assert.equal(writer.attempts, 2);
});

test('赴约行程：历史中已存在相同 journeyId/stage 时不重复插入', async () => {
  const existing = [{
    role: 'assistant',
    type: 'text',
    text: '刚出门',
    time: 1000,
    mode: 'journey',
    journeyId: '1000',
    journeyStage: 0,
    scene: '咖啡馆'
  }];
  const writer = loadJourneyMessageWriter({
    saveChatHistory() {
      throw new Error('不应再次写入');
    }
  }, existing);

  await writer.append(0);
  assert.equal(writer.read().length, 1);
  assert.deepEqual(writer.state.sentStages, [0]);
  assert.equal(writer.attempts, 0);
});


function loadShakeCharacterWriter(storage) {
  const sandbox = {
    PhoneStorage: storage,
    window: { ChatHistoryAtomic: storage },
    console: { error() {} }
  };
  const source = 'async ' + extractFunction(shakePageSource, 'persistShakeCharacter') + '\npersistShakeCharacter;';
  const persist = runInNewContext(source, sandbox, { filename: 'chat/shake/shake.html#persistShakeCharacter' });
  return persist;
}

test('摇一摇：联系人列表保存并读回成功后才创建欢迎消息', async () => {
  let characters = [];
  let history = [];
  const persist = loadShakeCharacterWriter({
    result: {
      getCharacters: () => characters.length
        ? { ok: true, value: JSON.parse(JSON.stringify(characters)) }
        : { ok: false, error: { code: 'NOT_FOUND' } },
      saveCharacters: (list) => {
        characters = JSON.parse(JSON.stringify(list));
        return { ok: true, value: true };
      }
    },
    getCharacters: () => JSON.parse(JSON.stringify(characters)),
    getChatHistory: () => JSON.parse(JSON.stringify(history)),
    replaceIfUnchanged: async (id, expected, list) => {
      assert.equal(id, 'shake_new');
      history = JSON.parse(JSON.stringify(list));
      return { ok: true };
    }
  });
  const result = await persist(
    { id: 'shake_new', name: '新联系人' },
    { role: 'assistant', text: '你好，很高兴认识你。', time: '12:30' }
  );

  assert.equal(result.characterSaved, true);
  assert.equal(result.historySaved, true);
  assert.equal(characters.length, 1);
  assert.equal(characters[0].id, 'shake_new');
  assert.equal(history.length, 1);
  assert.equal(history[0].text, '你好，很高兴认识你。');
});

test('摇一摇：联系人列表写入失败时不继续生成聊天记录', async () => {
  let historyWrites = 0;
  const persist = loadShakeCharacterWriter({
    result: {
      getCharacters: () => ({ ok: false, error: { code: 'NOT_FOUND' } }),
      saveCharacters: () => ({ ok: false, error: { code: 'QUOTA_EXCEEDED' } })
    },
    getCharacters: () => [],
    getChatHistory: () => [],
    replaceIfUnchanged: async () => { historyWrites += 1; return { ok: true }; }
  });
  const result = await persist(
    { id: 'shake_failed', name: '未保存联系人' },
    { role: 'assistant', text: '你好', time: '12:31' }
  );

  assert.equal(result.characterSaved, false);
  assert.equal(result.historySaved, false);
  assert.equal(historyWrites, 0);
});

test('摇一摇：联系人已保存但欢迎消息失败时分别返回状态', async () => {
  let characters = [];
  const persist = loadShakeCharacterWriter({
    result: {
      getCharacters: () => characters.length
        ? { ok: true, value: JSON.parse(JSON.stringify(characters)) }
        : { ok: false, error: { code: 'NOT_FOUND' } },
      saveCharacters: (list) => {
        characters = JSON.parse(JSON.stringify(list));
        return { ok: true, value: true };
      }
    },
    getCharacters: () => JSON.parse(JSON.stringify(characters)),
    getChatHistory: () => [],
    replaceIfUnchanged: async () => ({ ok: false })
  });
  const result = await persist(
    { id: 'shake_no_greeting', name: '未写入欢迎消息' },
    { role: 'assistant', text: '你好', time: '12:32' }
  );

  assert.equal(result.characterSaved, true);
  assert.equal(result.historySaved, false);
  assert.equal(characters.length, 1);
});
