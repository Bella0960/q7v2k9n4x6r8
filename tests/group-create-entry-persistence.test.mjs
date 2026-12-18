import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chat=readFileSync(path.join(root,'chat/chat/chat.html'),'utf8');
test('聊天列表所有创建群入口都通向真实创建弹窗',()=>{
  assert.doesNotMatch(chat,/id="groupEntryBtn"/);
  assert.match(chat,/id="silverGroupEntryBtn"/);
  assert.match(chat,/<template id="wechatHomeTemplate">[\s\S]*?id="menuGroup"[\s\S]*?<\/template>/);
  assert.match(chat,/getElementById\('silverGroupEntryBtn'\)\.addEventListener\('click',[\s\S]*?openModal\(\)/);
  assert.match(chat,/document\.addEventListener\('click', function\(e\) \{\s*var entry = e\.target\.closest\('#menuGroup'\);[\s\S]*?entry\.closest\('\.phone-mockup\[data-chat-theme-preset="wechat"\]'\)[\s\S]*?openModal\(\)/);
  assert.match(chat,/function openModal\(\)[\s\S]*?backdrop\.classList\.add\('show'\)/);
});
test('新群不覆盖损坏记录；需要成员；存储读回后才提示成功',()=>{
  assert.match(chat,/if \(!members\.length\)/);
  assert.match(chat,/groups = raw === null \? \[\] : JSON\.parse\(raw\)/);
  assert.match(chat,/if \(!Array\.isArray\(groups\)\) throw new Error/);
  assert.match(chat,/localStorage\.setItem\('phone_groups', JSON\.stringify\(updatedGroups\)\)/);
  assert.match(chat,/var saved = JSON\.parse\(localStorage\.getItem\('phone_groups'\)/);
  assert.match(chat,/showToast\('群聊已创建'\)/);
});

function simulateCreate(scenario) {
  const roles = scenario === 'special'
    ? [
        { id: 'r_"unsafe', name: '甲"><img src=x onerror=alert(1)>', avatar: 'javascript:alert(1)' },
        null,
        { id: 'r_two', name: '角色乙', avatar: '' }
      ]
    : [{ id: 'r_one', name: '角色甲', avatar: '' }, { id: 'r_two', name: '角色乙', avatar: '' }];
  const store = new Map([
    ['ai_custom_characters', JSON.stringify(roles)],
    ['phone_groups', scenario === 'corrupt' ? '{{' : '[]']
  ]);
  const elements = Object.create(null), rows = [], notices = [];
  let renderCount = 0, openCount = 0, writeCount = 0;
  const delegated = {};
  const wechat = scenario === 'menu';
  const fakeDocument = {
    getElementById(id) { return elements[id] || null; },
    addEventListener(type, fn) { (delegated[type] ||= []).push(fn); }
  };
  const shell = {};
  function element(id) {
    const item = {
      id, dataset: {}, value: '', style: {}, listeners: {}, visible: false,
      attributes: {}, classes: new Set(), parent: null,
      addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
      setAttribute(key, value) { this.attributes[key] = String(value); },
      closest(selector) {
        if (selector === '#menuGroup') return id === 'menuGroup' ? this : this.parent?.closest(selector) || null;
        if (selector === '.phone-mockup[data-chat-theme-preset="wechat"]') return id === 'menuGroup' && wechat ? shell : null;
        return null;
      },
      fire(type = 'click') {
        let stopped = false;
        const event = { target: this, currentTarget: this, stopPropagation() { stopped = true; } };
        for (let node = this; node; node = node.parent) {
          event.currentTarget = node;
          (node.listeners[type] || []).forEach(fn => fn(event));
          if (stopped) return;
        }
        event.currentTarget = fakeDocument;
        (delegated[type] || []).forEach(fn => fn(event));
      },
      classList: {
        add(c) { item.classes.add(c); if (c === 'show') { item.visible = true; openCount++; } },
        remove(c) { item.classes.delete(c); if (c === 'show') item.visible = false; }
      },
      focus() {},
      querySelectorAll() { return rows; }
    };
    return item;
  }
  [
    'groupModalBackdrop', 'groupNameInput', 'groupMembersList',
    'silverGroupEntryBtn', 'groupModalCancel', 'groupModalCreate'
  ].forEach(id => { elements[id] = element(id); });
  if (wechat || scenario === 'wrongTheme') {
    ['wechatMenu', 'wechatGroupEntryBtn', 'menuGroup'].forEach(id => { elements[id] = element(id); });
    elements.wechatMenu.style.display = 'block';
    elements.wechatGroupEntryBtn.setAttribute('aria-expanded', 'true');
    elements.menuGroupChild = element('menuGroupChild');
    elements.menuGroupChild.parent = elements.menuGroup;
  }
  let memberMarkup = '';
  Object.defineProperty(elements.groupMembersList, 'innerHTML', {
    get() { return memberMarkup; },
    set(value) {
      memberMarkup = value;
      rows.length = 0;
      for (const role of roles.filter(r => r && r.id != null && String(r.id).trim())) {
        const item = element('member');
        item.dataset.id = role.id;
        rows.push(item);
      }
    }
  });
  const storage = {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) {
      if (key === 'phone_groups') {
        writeCount++;
        if (scenario === 'quota') throw new Error('quota');
        if (scenario === 'unconfirmed') return;
      }
      store.set(key, String(value));
    }
  };
  const scripts = Array.from(chat.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/g))
    .map(match => match[1]).filter(Boolean);
  const creationScript = scripts.find(src =>
    src.includes('function openModal()') && src.includes("getElementById('groupModalCreate')"));
  assert.ok(creationScript, '真实创建脚本必须存在');
  // Extract the exact page helpers so test execution uses production escaping.
  const helpersStart = chat.indexOf('    function escapeHtml(str) {');
  const helpersEnd = chat.indexOf('    // 生成头像 HTML', helpersStart);
  assert.ok(helpersStart > 0 && helpersEnd > helpersStart);
  const helpers = new Function(chat.slice(helpersStart, helpersEnd) +
    '\nreturn { escapeHtml, safeImgSrc };')();
  // 增量 12 后 loadCharacters 优先 window.PhoneStorage.getCharacters（接口优先，
  // 原始键兜底保留）；window 桩复用同一测试存储，保证生产语义与断言一致。
  const windowStub = {
    PhoneStorage: {
      getCharacters() {
        try {
          const arr = JSON.parse(storage.getItem('ai_custom_characters') || '[]');
          return Array.isArray(arr) ? arr : [];
        } catch (_) { return []; }
      }
    }
  };
  const avatarStart = chat.indexOf('    function isRetiredAvatarSrc(src) {');
  const avatarEnd = chat.indexOf('    var _storage = window.PhoneStorage;', avatarStart);
  assert.ok(avatarStart > 0 && avatarEnd > avatarStart);
  const avatarHelpers = new Function('safeImgSrc', 'window',
    chat.slice(avatarStart, avatarEnd) + '\nreturn { safeAvatarSrc };'
  )(helpers.safeImgSrc, windowStub);
  new Function('document', 'localStorage', 'setTimeout', 'renderChatList', 'showToast',
    'escapeHtml', 'safeImgSrc', 'safeAvatarSrc', 'window', creationScript)(
    fakeDocument, storage, () => 0, () => { renderCount++; }, text => notices.push(text),
    helpers.escapeHtml, helpers.safeImgSrc, avatarHelpers.safeAvatarSrc, windowStub
  );
  // Both existing entry routes use the actual creation script and DOM IDs.
  (wechat || scenario === 'wrongTheme' ? elements.menuGroupChild : elements.silverGroupEntryBtn).fire();
  if (scenario === 'wrongTheme') {
    assert.equal(elements.groupModalBackdrop.visible, false, '非微信主题不能由旧菜单代理打开');
    assert.equal(openCount, 0);
    assert.equal(writeCount, 0);
    return;
  }
  assert.equal(elements.groupModalBackdrop.visible, true, '点击入口应出现创建弹窗');
  assert.equal(openCount, 1, '同一次点击只打开一次');
  if (wechat) {
    assert.equal(elements.wechatMenu.style.display, 'none');
    assert.equal(elements.wechatGroupEntryBtn.attributes['aria-expanded'], 'false');
  }
  elements.groupNameInput.value = scenario === 'emptyName' ? '   ' : '周末聊天群';
  if (scenario !== 'noMembers') rows[0].fire();
  elements.groupModalCreate.fire();
  let saved = null;
  try { saved = JSON.parse(store.get('phone_groups')); } catch { /* 原记录被保护 */ }
  return { saved, raw: store.get('phone_groups'), notices, renderCount, writeCount,
    visible: elements.groupModalBackdrop.visible, memberMarkup,
    name: elements.groupNameInput.value, selected: rows[0]?.classes.has('is-selected') };
}

test('模拟用户点击主题入口，选角色后真正创建群', () => {
  const result = simulateCreate('ok');
  assert.equal(result.saved.length, 1);
  assert.equal(result.saved[0].name, '周末聊天群');
  assert.equal(result.saved[0].members[0].id, 'r_one');
  assert.equal(result.renderCount, 1);
  assert.equal(result.writeCount, 1);
  assert.equal(result.visible, false);
  assert.ok(result.notices.includes('群聊已创建'));
});
test('模拟旧群数据损坏，不覆盖原始记录也不假报创建成功', () => {
  const result = simulateCreate('corrupt');
  assert.equal(result.saved, null);
  assert.equal(result.raw, '{{');
  assert.equal(result.writeCount, 0);
  assert.equal(result.renderCount, 0);
  assert.equal(result.visible, true);
  assert.match(result.notices.join(' '), /保护数据/);
});
test('模拟浏览器存储空间不足，保持弹窗与成员选择', () => {
  const result = simulateCreate('quota');
  assert.deepEqual(result.saved, []);
  assert.equal(result.renderCount, 0);
  assert.equal(result.visible, true);
  assert.match(result.notices.join(' '), /保存失败/);
  assert.equal(result.selected, true);
  assert.equal(result.name, '周末聊天群');
  assert.ok(!result.notices.includes('群聊已创建'));
});

test('导入角色含引号、HTML 或非法头像 URL 不应破坏成员选择，也不改变原始 ID', () => {
  const result = simulateCreate('special');
  assert.equal(result.saved.length, 1);
  assert.equal(result.saved[0].members[0].id, 'r_"unsafe');
  assert.equal(result.saved[0].members[0].name, '甲"><img src=x onerror=alert(1)>');
  assert.match(result.memberMarkup, /data-id="r_&quot;unsafe"/);
  assert.match(result.memberMarkup, /甲&quot;&gt;&lt;img/);
  assert.doesNotMatch(result.memberMarkup, /src="javascript:/);
  assert.equal(result.renderCount, 1);
});

test('群名缺失时显示清楚的错误，而不是点击无响应', () => {
  assert.match(chat, /if \(!name\) \{\s*showToast\('请输入群聊名称'\)/);
  assert.match(chat, /selected = Object\.create\(null\)/);
});


test('微信菜单的真实创建群入口也能持久化群数据', () => {
  const result = simulateCreate('menu');
  assert.equal(result.saved.length,1);
  assert.equal(result.saved[0].members[0].id,'r_one');
  assert.equal(result.visible,false);
  assert.equal(result.renderCount,1);
  assert.equal(result.writeCount,1);
  assert.ok(result.notices.includes('群聊已创建'));
});


test('空群名和未选择成员实际拒绝保存，保留弹窗', () => {
  for (const [scenario, message] of [['emptyName', '请输入群聊名称'], ['noMembers', '请先选择至少一位角色']]) {
    const result = simulateCreate(scenario);
    assert.deepEqual(result.saved, []);
    assert.equal(result.writeCount, 0);
    assert.equal(result.renderCount, 0);
    assert.equal(result.visible, true);
    assert.ok(result.notices.includes(message));
    assert.ok(!result.notices.includes('群聊已创建'));
  }
});
test('写入未读回确认时不假报成功', () => {
  const result = simulateCreate('unconfirmed');
  assert.deepEqual(result.saved, []);
  assert.equal(result.writeCount, 1);
  assert.equal(result.renderCount, 0);
  assert.equal(result.visible, true);
  assert.equal(result.selected, true);
  assert.match(result.notices.join(' '), /保存失败/);
  assert.ok(!result.notices.includes('群聊已创建'));
});
test('非微信主题拒绝菜单委托入口', () => simulateCreate('wrongTheme'));
