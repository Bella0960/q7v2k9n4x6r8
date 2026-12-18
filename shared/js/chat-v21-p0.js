/*
 * V21 正式业务补充层（R34 首页 + R21 聊天/群聊/设置）
 * 仅处理正式数据接入、路由、群聊创建与设置、通话入口及退出/取消清理。
 * 不复制视觉原稿，不改 DOM 结构样式，所有数据复用现有 phone_storage / chat_history 存储。
 */
(function () {
  'use strict';

  window.__MAO_V21_FORMAL__ = true;
  var isR21 = /\/chat\/v21\/r21\.html(?:[?#]|$)/.test(location.pathname + location.search);
  var isR34 = /\/chat\/v21\/home\.html(?:[?#]|$)/.test(location.pathname + location.search);
  if (!isR21 && !isR34) return;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null || raw === '') return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (_) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; }
  }
  function toast(text) {
    if (typeof window.toast === 'function') { window.toast(text); return; }
    var old = document.querySelector('.toast');
    if (old) old.remove();
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    var host = document.getElementById('phone') || document.body;
    host.appendChild(el);
    setTimeout(function () { el.remove(); }, 1900);
  }
  function closeOverlay() {
    if (typeof window.closeOverlay === 'function') window.closeOverlay();
    else { var o = document.getElementById('overlay'); if (o) o.classList.remove('active'); }
  }
  function closeMatrix() {
    if (typeof window.closeMatrix === 'function') window.closeMatrix();
    else { var m = document.getElementById('matrix'); if (m) m.classList.remove('active'); }
  }
  function showOverlay(html, focus) {
    if (typeof window.showOverlay === 'function') return window.showOverlay(html, focus);
  }
  function profileRaw() {
    var p = readJSON('myProfile', {});
    return p && typeof p === 'object' ? p : {};
  }
  function profileName() {
    var p = profileRaw();
    return String(p.nickname || p.name || p.wechatId || '我').trim() || '我';
  }
  function roles() {
    var list = null;
    try {
      if (window.PhoneStorage && typeof window.PhoneStorage.getCharacters === 'function') list = window.PhoneStorage.getCharacters();
    } catch (_) {}
    if (!Array.isArray(list)) list = readJSON('ai_custom_characters', []);
    return (Array.isArray(list) ? list : []).filter(function (role) {
      return role && role.id != null && String(role.id).charAt(0) !== 'g';
    });
  }
  function roleName(role) {
    return String((role && (role.name || role.nickname || role.title || role.remark)) || '未命名角色');
  }
  function roleById(id) {
    id = String(id == null ? '' : id);
    var list = roles();
    for (var i = 0; i < list.length; i += 1) if (String(list[i].id) === id) return list[i];
    return null;
  }
  function roleByName(name) {
    var list = roles();
    for (var i = 0; i < list.length; i += 1) {
      if (String(list[i].name || list[i].nickname || list[i].title || '') === String(name || '')) return list[i];
    }
    return null;
  }
  function safeAvatar(value) {
    var src = String(value || '').trim();
    if (!src) return '';
    if (/\/assets\/avatar-(?:bunny|cat|cat-dark)\.svg/i.test(src)) return '';
    try {
      if (window.PhoneStorage && typeof window.PhoneStorage.isRetiredBuiltinAvatar === 'function' &&
          window.PhoneStorage.isRetiredBuiltinAvatar(src)) return '';
    } catch (_) {}
    return /^(data:image\/|https?:\/\/|blob:|\/|\.\.?\/)/i.test(src) ? src : '';
  }
  function photoStyle(value) {
    var src = safeAvatar(value);
    return src ? ' style="background-image:url(\'' + src.replace(/'/g, "\\'") + '\')"' : '';
  }
  // P0 对话设置「我」的身份解析（与 R21 旧设置页 syncSelfCard / 双方备注保持一致）：
  //   1) 会话专属身份：chat_alias_<roleId>.myAlias（对话设置「我的备注」/ 双方备注）
  //   2) 本机个人资料：PhoneStorage.result.getMyProfile()（myProfile.nickname / avatar）
  // 绝不读取聊天对象 role 的资料，也不硬编码登录账号名。头像只取本人头像。
  function selfProfile() {
    var p = null;
    try {
      if (window.PhoneStorage && window.PhoneStorage.result && typeof window.PhoneStorage.result.getMyProfile === 'function') {
        p = window.PhoneStorage.result.getMyProfile().value;
      }
    } catch (_) {}
    if (!p || typeof p !== 'object') p = profileRaw();
    return p && typeof p === 'object' ? p : {};
  }
  function selfIdentity(roleId) {
    var p = selfProfile();
    var alias = readJSON('chat_alias_' + String(roleId == null ? '' : roleId), {});
    var myAlias = alias && typeof alias === 'object' && typeof alias.myAlias === 'string' ? alias.myAlias.trim() : '';
    var baseName = String(p.nickname || p.name || '').trim();
    var handle = String(p.wechatId || p.account || '').trim();
    return {
      name: myAlias || baseName || '身份未确认',
      handle: handle ? '@' + handle.replace(/^@/, '') : 'IDENTITY / PROFILE',
      avatar: p.avatar || p.avatarUrl || p.portrait || '',
      confirmed: !!(myAlias || baseName)
    };
  }
  window.v21SelfIdentity = selfIdentity;
  function groups() {
    var list = null;
    try {
      if (window.PhoneStorage && typeof window.PhoneStorage.getGroups === 'function') list = window.PhoneStorage.getGroups();
    } catch (_) {}
    if (!Array.isArray(list)) list = readJSON('phone_groups', []);
    return (Array.isArray(list) ? list : []).filter(function (group) { return group && group.id != null; });
  }
  function saveGroups(list) {
    var clean = Array.isArray(list) ? list : [];
    try {
      if (window.PhoneStorage && typeof window.PhoneStorage.saveGroups === 'function') window.PhoneStorage.saveGroups(clean);
    } catch (_) {}
    writeJSON('phone_groups', clean);
    return clean;
  }
  function groupId(group) { return String(group && group.id != null ? group.id : ''); }
  function groupName(group) {
    return String((group && (group.groupName || group.name || group.title)) || '未命名群聊');
  }
  function groupDisplayMembers(group) {
    var raw = group && Array.isArray(group.members) ? group.members : [];
    return raw.map(function (member) {
      var id = member && typeof member === 'object' ? member.id : member;
      var role = roleById(id);
      var name = role ? roleName(role) : String((member && typeof member === 'object' && (member.name || member.nickname)) || '已移除成员');
      return {
        id: String(id == null ? '' : id),
        name: name,
        handle: role ? String(role.wechatId || role.account || '') : '',
        avatar: safeAvatar(role && (role.avatar || role.avatarUrl || role.portrait)),
        missing: !role,
        raw: member
      };
    }).filter(function (item) { return item.id && item.id !== 'user' && item.id !== 'me'; });
  }
  function groupById(id) {
    id = String(id == null ? '' : id);
    var list = groups();
    for (var i = 0; i < list.length; i += 1) if (groupId(list[i]) === id) return list[i];
    return null;
  }
  function updateGroup(id, mutate) {
    var list = groups();
    var idx = -1;
    for (var i = 0; i < list.length; i += 1) if (groupId(list[i]) === String(id)) { idx = i; break; }
    if (idx < 0) return null;
    var copy = JSON.parse(JSON.stringify(list[idx]));
    mutate(copy);
    copy.id = String(copy.id);
    copy.groupName = groupName(copy);
    copy.name = copy.groupName;
    copy.updatedAt = Date.now();
    copy.revision = Number(copy.revision || 0) + 1;
    list[idx] = copy;
    saveGroups(list);
    return copy;
  }
  function activeConversation() {
    try { return window.MaoV21Chat && window.MaoV21Chat.current ? window.MaoV21Chat.current() : null; } catch (_) { return null; }
  }
  function activeGroup() {
    var active = activeConversation();
    if (!active || active.type !== 'group') return null;
    return groupById(active.id) || active.entity || null;
  }
  function refreshRuntimeGroup(group) {
    if (!group || !window.MaoV21Chat) return;
    try { window.MaoV21Chat.open({ id: groupId(group), name: groupName(group), type: 'group' }); } catch (_) {}
  }

  /* ---------------- 本地群聊创建 ---------------- */
  window.v21OpenGroupCreator = function () {
    closeMatrix();
    var list = roles();
    var rows = list.map(function (role, index) {
      var name = roleName(role);
      // 2026-12-18 真机反馈：这里原来回退到 role.persona（人设摘要），一行名字下面
      // 再压一大段剧情设定，行距被挤死。只保留必要标识（微信号 / 账号），没有就不显示第二行。
      var handle = String(role.wechatId || role.account || '').trim().slice(0, 24);
      return '<label class="sheet-row v21-group-pick" style="display:flex;align-items:center;gap:14px;padding:15px 0;min-height:66px">' +
        '<span class="photo small-avatar photo-gray"' + photoStyle(role.avatar || role.avatarUrl || role.portrait) + '></span>' +
        '<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:7px">' +
        '<span style="display:block;line-height:1.45">' + esc(name) + '</span>' +
        (handle ? '<span class="mono muted" style="display:block;line-height:1.45;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(handle) + '</span>' : '') +
        '</span>' +
        '<input type="checkbox" data-v21-group-member value="' + esc(role.id) + '" style="width:auto" aria-label="选择 ' + esc(name) + '">' +
        '</label>';
    }).join('');
    var empty = !list.length
      ? '<div class="list-empty" style="text-align:left;line-height:1.9">还没有可加入群聊的真实角色。请先到角色库创建角色，再回来发起群聊。<br><button type="button" class="text-action" data-v21-open-roles>[ 打开角色库 ]</button></div>'
      : '<div class="v21-group-picks" style="max-height:38vh;overflow:auto">' + rows + '</div>';
    showOverlay(
      '<div id="v21GroupCreator" data-v21-group-creator>' +
      '<div class="sysheader"><span>NEW GROUP</span><span>LOCAL / 群聊</span></div>' +
      '<input id="v21GroupName" placeholder="输入群聊名称" maxlength="24" aria-label="群聊名称">' +
      (list.length ? '<p class="sub" style="margin:10px 0 4px">选择要加入群聊的角色（可多选）</p>' : '') +
      empty +
      '<p id="v21GroupError" class="sub" role="alert" style="min-height:18px;color:#555"></p>' +
      '<div class="actions"><button type="button" id="v21GroupCancel" data-v21-group-cancel>[ CANCEL ]</button>' +
      (list.length ? '<button type="button" class="primary" id="v21GroupCreate" data-v21-group-create>[ CREATE ]</button>' :
        '<button type="button" class="primary" onclick="window.closeOverlay&&closeOverlay()">[ CLOSE ]</button>') +
      '</div></div>', true);
    var box = document.getElementById('v21GroupCreator');
    if (!box) return;
    var cancel = box.querySelector('[data-v21-group-cancel]');
    if (cancel) cancel.addEventListener('click', function (event) {
      event.preventDefault(); closeOverlay();
    });
    var openRoles = box.querySelector('[data-v21-open-roles]');
    if (openRoles) openRoles.addEventListener('click', function () {
      location.href = '../../worldbook/characters/characters.html';
    });
    var create = box.querySelector('[data-v21-group-create]');
    if (create) create.addEventListener('click', function (event) {
      event.preventDefault();
      var nameInput = document.getElementById('v21GroupName');
      var name = nameInput ? nameInput.value.trim() : '';
      var picked = $$('[data-v21-group-member]:checked', box).map(function (input) { return input.value; });
      var error = document.getElementById('v21GroupError');
      if (!name) { if (error) error.textContent = '请填写群聊名称。'; if (nameInput) nameInput.focus(); return; }
      if (!picked.length) { if (error) error.textContent = '请至少选择一位真实角色。'; return; }
      var now = Date.now();
      var id = 'g_local_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      var members = picked.map(function (roleIdValue) {
        var role = roleById(roleIdValue);
        return { id: String(roleIdValue), name: role ? roleName(role) : String(roleIdValue), role: 'member' };
      });
      var all = groups();
      all.push({
        id: id, groupName: name, name: name, members: members,
        notice: '', notices: [], createdAt: now, updatedAt: now, revision: 1,
        schemaVersion: 1, owner: 'me'
      });
      saveGroups(all);
      closeOverlay();
      if (isR21) enterGroup(id, name);
      else location.href = 'r21.html?' + new URLSearchParams({ chat: id, name: name, type: 'group' }).toString();
    });
  };
  window.newGroup = window.v21OpenGroupCreator;

  function enterGroup(id, name) {
    if (window.MaoV21Chat && window.MaoV21Chat.open) window.MaoV21Chat.open({ id: String(id), name: String(name), type: 'group' });
    if (typeof window.openChat === 'function') window.openChat(String(name), 'group', String(id));
    if (window.MaoV21Chat && window.MaoV21Chat.refresh) window.MaoV21Chat.refresh();
    try {
      history.replaceState(null, '', 'r21.html?' + new URLSearchParams({ chat: String(id), name: String(name), type: 'group' }).toString());
    } catch (_) {}
  }

  /* ---------------- R34 桥接入口 ---------------- */
  window.v21R34Go = function (page) {
    if (!page || page === 'home') return;
    if (page === 'addContact') { location.href = 'r21.html?page=contacts'; return; }
    location.href = 'r21.html?page=' + encodeURIComponent(page);
  };
  window.v21R34OpenChat = function (id) {
    var meta = (window.__MAO_V21_META__ || {})[id] || {};
    var query = new URLSearchParams({ chat: String(id), name: meta.name || id, type: meta.type || 'role' });
    location.href = 'r21.html?' + query.toString();
  };

  /* ---------------- 结束通话后的正式记录写入 ---------------- */
  window.v21AppendCallRecord = function (roleId, call) {
    if (!roleId || !call) return Promise.resolve(false);
    var message = {
      mid: 'mid_call_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      role: 'user', from: 'me', type: 'call', time: Date.now(),
      call: {
        type: call.type === 'video' ? 'video' : 'voice',
        connected: call.connected === true,
        duration: Math.max(0, Math.floor(Number(call.duration) || 0)),
        text: String(call.text || (call.connected ? '通话时长 00:00' : '已取消')),
        endedAt: Date.now()
      }
    };
    var atomic = window.ChatHistoryAtomic;
    if (atomic && typeof atomic.appendManyIf === 'function') {
      return atomic.appendManyIf(String(roleId), [message], null, []).then(function (result) {
        if (result && result.ok) return true;
        try {
          var list = readJSON('chat_history_' + roleId, []);
          list.push(message); writeJSON('chat_history_' + roleId, list); return true;
        } catch (_) { return false; }
      }).catch(function () {
        try {
          var list = readJSON('chat_history_' + roleId, []);
          list.push(message); writeJSON('chat_history_' + roleId, list); return true;
        } catch (_) { return false; }
      });
    }
    var list = readJSON('chat_history_' + roleId, []);
    if (!Array.isArray(list)) list = [];
    list.push(message);
    writeJSON('chat_history_' + roleId, list);
    return Promise.resolve(true);
  };

  window.v21StartCall = function (kind, options) {
    var active = activeConversation();
    if (!active || active.type !== 'role' || !active.entity) { toast('请从单人角色对话发起通话'); return; }
    var role = active.entity;
    var name = roleName(role);
    var params = new URLSearchParams({
      id: String(active.id), name: name, type: kind === 'video' ? 'video' : 'voice'
    });
    closeMatrix(); closeOverlay();
    location.href = '../call/' + (kind === 'video' ? 'video-call.html' : 'voice-call.html') + '?' + params.toString();
  };

  /* ---------------- R21 正式路由与页面 ---------------- */
  function installR21() {
    var runtime = window.MaoV21Chat;
    if (!runtime) return;
    var RETURN_KEY = 'v21_chat_return_state';
    var restoredStateId = '';
    function saveChatReturnState() {
      var active = activeConversation(); if (!active) return;
      var input = document.getElementById('messageInput');
      var stream = document.getElementById('chatStream');
      try {
        sessionStorage.setItem(RETURN_KEY, JSON.stringify({
          id: String(active.id), name: active.name,
          draft: input ? input.value : '',
          scroll: stream ? stream.scrollTop : 0
        }));
      } catch (_) {}
    }
    function restoreChatReturnState() {
      var active = activeConversation(); if (!active || restoredStateId === String(active.id)) return;
      var raw = null;
      try { raw = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null'); } catch (_) {}
      if (!raw || String(raw.id) !== String(active.id)) return;
      restoredStateId = String(active.id);
      var input = document.getElementById('messageInput');
      if (input && !input.value && raw.draft) input.value = raw.draft;
      var stream = document.getElementById('chatStream');
      setTimeout(function () {
        if (stream && typeof raw.scroll === 'number' && raw.scroll > 0) stream.scrollTop = raw.scroll;
      }, 120);
      setTimeout(function () {
        try {
          if (raw && String(raw.id) === String(active.id)) sessionStorage.removeItem(RETURN_KEY);
        } catch (_) {}
      }, 1200);
    }
    window.v21SaveChatReturnState = saveChatReturnState;

    // Track current id when chat header/name is clicked.
    var originalOpenChat = window.openChat;
    window.openChat = function (name, type, id) {
      if (name == null || name === '') return;
      if (!id) {
        var dir = runtime.listContacts ? runtime.listContacts() : { roles: [], groups: [] };
        var found = (dir.roles || []).concat(dir.groups || []).find(function (item) {
          return String(item.name) === String(name);
        });
        if (found) { id = found.id; type = found.type; }
      }
      return originalOpenChat.call(this, name, type, id);
    };

    window.openRoleDate = function (from) {
      var active = activeConversation();
      if (!active) {
        var parsed = new URLSearchParams(location.search);
        var rid = parsed.get('chat') || parsed.get('id') || '';
        if (rid) active = { id: rid, name: parsed.get('name') || '', type: parsed.get('type') || 'role', entity: roleById(rid) };
      }
      if (!active || active.type !== 'role') { toast('请从单人角色对话进入赴约'); return; }
      var role = active.entity || roleById(active.id);
      if (!role) { toast('没有找到当前角色档案'); return; }
      var params = new URLSearchParams({ id: String(active.id), from: from === 'settings' ? 'settings' : 'chat' });
      saveChatReturnState();
      closeOverlay(); closeMatrix();
      location.href = '../date/date.html?' + params.toString();
    };
    window.r5OpenApp = async function (app) {
      if (app === 'date') return window.openRoleDate('chat');
    };
    window.__MAO_CHAT_NAME_ACTION__ = function () {
      var active = activeConversation();
      if (active && active.type === 'role') { window.openRoleDate('chat'); return; }
      if (typeof window.showChatModeMenu === 'function') window.showChatModeMenu();
    };

    // Direct formal startCall replaces legacy call-ui/call.html.
    window.startCall = function (kind) { window.v21StartCall(kind); };

    // Group-aware mode sheet (name click enters date for roles, menu for groups).
    window.showChatModeMenu = function () {
      closeMatrix();
      var active = activeConversation();
      if (!active) return;
      if (active.type === 'group') {
        showOverlay('<div id="chatModeSheet"><div class="sysheader"><span>GROUP / MODE</span><span>LOCAL</span></div>' +
          '<p class="mode-caption">' + esc(active.name) + '</p>' +
          '<button class="setting-row" onclick="closeOverlay();go(\'groupSettings\')"><span>群聊设置</span><span class="value">[ OPEN ]</span></button>' +
          '<button class="setting-row" onclick="closeOverlay();go(\'manage\')"><span>成员管理</span><span class="value">[ OPEN ]</span></button>' +
          '<button class="setting-row" onclick="closeOverlay();go(\'notices\')"><span>群公告</span><span class="value">[ OPEN ]</span></button>' +
          '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button></div>');
      } else {
        showOverlay('<div id="chatModeSheet"><div class="sysheader"><span>CHAT MODE</span><span>SELECT</span></div>' +
          '<p class="mode-caption">' + esc(active.name) + '</p>' +
          '<button class="setting-row" onclick="closeOverlay()"><span>线上聊天</span><span class="value">[ ON ]</span></button>' +
          '<button class="setting-row" onclick="window.openRoleDate(\'chat\')"><span>线下 · 赴约</span><span class="value">[ OPEN ]</span></button>' +
          '<button class="setting-row" onclick="closeOverlay();window.viewProfile(\'' + esc(active.name).replace(/'/g, '\\\'') + '\')"><span>角色档案</span><span class="value">[ VIEW ]</span></button>' +
          '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button></div>');
      }
    };

    // Formal profile sheet for role / self, replacing sample members data.
    window.viewProfile = function (name) {
      var active = activeConversation();
      var role = roleByName(name) || (active && active.type === 'role' ? active.entity : null);
      var isSelf = !role || String(name) === profileName() || String(name) === '';
      if (isSelf) {
        var p = profileRaw();
        showOverlay('<div class="sysheader"><span>PROFILE</span><span>LOCAL ACCOUNT</span></div>' +
          '<div class="profile-sheet"><span class="photo small-avatar photo-gray"' + photoStyle(p.avatarAvatar || p.avatar || p.avatarUrl) + '></span>' +
          '<div><div class="serif" style="font-size:22px;letter-spacing:2px;margin-bottom:6px">' + esc(profileName()) + '</div>' +
          '<span class="mono muted">' + esc(p.wechatId || p.account || '本地账号') + '</span></div></div>' +
          '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">' + esc(p.sign || p.signature || p.signatureText || '尚未设置个性签名。') + '</p>' +
          '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button></div>');
        return;
      }
      var persona = String(role.persona || role.description || role.signature || '').trim();
      showOverlay('<div class="sysheader"><span>PROFILE</span><span>ROLE</span></div>' +
        '<div class="profile-sheet"><span class="photo small-avatar photo-gray"' + photoStyle(role.avatar || role.avatarUrl || role.portrait) + '></span>' +
        '<div><div class="serif" style="font-size:22px;letter-spacing:2px;margin-bottom:6px">' + esc(roleName(role)) + '</div>' +
        '<span class="mono muted">' + esc(role.wechatId || role.account || ('ID ' + role.id)) + '</span></div></div>' +
        '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">' + esc(persona.slice(0, 160) || '尚未填写人设简介。') + '</p>' +
        '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button>' +
        (active && active.type === 'role' && String(active.id) === String(role.id) ? '<button class="primary" onclick="closeOverlay();window.openRoleDate(\'chat\')">[ 赴约 ]</button>' : '') +
        '</div>');
    };

    function settingStorageKey(id) { return 'v21_chat_settings_' + String(id); }
    function chatSettingsState(id) {
      var saved = readJSON(settingStorageKey(id), {});
      if (!saved || typeof saved !== 'object') saved = {};
      var pin = localStorage.getItem('chat_pin_' + id) === 'true';
      return {
        mute: saved.mute === true, pinned: pin === true,
        longpress: localStorage.getItem('chat_longpress_' + id) || 'menu',
        stream: localStorage.getItem('chat_stream_' + id) !== '0'
      };
    }
    function saveChatSetting(id, key, value) {
      var saved = readJSON(settingStorageKey(id), {});
      if (!saved || typeof saved !== 'object') saved = {};
      if (key === 'pinned') localStorage.setItem('chat_pin_' + id, value ? 'true' : 'false');
      else if (key === 'longpress') localStorage.setItem('chat_longpress_' + id, value);
      else if (key === 'stream') localStorage.setItem('chat_stream_' + id, value ? '1' : '0');
      else saved[key] = value;
      writeJSON(settingStorageKey(id), saved);
      var openFolders = [];
      document.querySelectorAll('#p-chatSettings .folder.open .folder-title').forEach(function (el) { openFolders.push(el.textContent); });
      v21RenderChatSettings();
      document.querySelectorAll('#p-chatSettings .folder').forEach(function (folder) {
        var title = folder.querySelector('.folder-title');
        if (title && openFolders.indexOf(title.textContent) >= 0) folder.classList.add('open');
      });
      try { if (runtime.refresh) runtime.refresh(); } catch (_) {}
    }
    window.v21ChatSettingsState = chatSettingsState;
    window.v21SaveChatSetting = saveChatSetting;
    window.v21ChatSettingPick = function (title, key, options) {
      var active = activeConversation(); if (!active) return;
      var state = chatSettingsState(active.id);
      var current = key === 'longpress' ? state.longpress : String(state[key]);
      var html = '<div class="sysheader"><span>CHAT SETTING</span><span>SELECT</span></div>' +
        '<p class="serif" style="font-size:15px;margin-bottom:12px">' + esc(title) + '</p>' +
        options.map(function (option, i) {
          var value = String(option.value);
          var on = current === value || (key === 'stream' && (option.value ? 'true' : 'false') === String(state.stream));
          return '<button type="button" class="setting-row" onclick="window.v21SaveChatSetting(\'' + active.id + '\',\'' + key + '\',' +
            (typeof option.value === 'boolean' ? (option.value ? 'true' : 'false') : "'" + value.replace(/'/g, '\\\'') + "'") + ');closeOverlay()">' +
            '<span>' + esc(option.label) + '</span><span class="value">' + (on ? '[ ✓ ]' : '[ ]') + '</span></button>';
        }).join('') + '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button>';
      showOverlay(html);
    };
    window.v21ChatSettingInfo = function (title, text) {
      showOverlay('<div class="sysheader"><span>CHAT SETTING</span><span>DETAIL</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.9">' + esc(title) + '</p>' +
        '<p class="sub" style="line-height:1.9;white-space:pre-wrap">' + esc(text || '暂无内容。') + '</p>' +
        '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button>');
    };
    function memoriesFor(id) {
      var list = readJSON('chat_memories_' + id, []);
      if (!Array.isArray(list)) {
        try {
          if (window.MemoryRecall && window.MemoryRecall.getMemoriesResult) {
            var r = window.MemoryRecall.getMemoriesResult(id);
            list = r && r.ok && Array.isArray(r.value) ? r.value : [];
          }
        } catch (_) { list = []; }
      }
      return Array.isArray(list) ? list : [];
    }
    window.v21ShowMemories = function () {
      var active = activeConversation(); if (!active) return;
      var list = memoriesFor(active.id);
      var text = list.length ? list.slice(-8).map(function (m) {
        return '· ' + String(m && (m.content || m.text) || '').trim();
      }).filter(function (line) { return line.length > 2; }).join('\n') : '当前角色还没有长期记忆记录。';
      showOverlay('<div class="sysheader"><span>MEMORY</span><span>LOCAL</span></div>' +
        '<p class="serif" style="font-size:15px;margin-bottom:10px">记忆空间</p>' +
        '<div class="sub" style="line-height:1.9;white-space:pre-wrap;max-height:34vh;overflow:auto">' + esc(text) + '</div>' +
        '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button>' +
        '<button class="primary" onclick="location.href=\'../../memory-space/memory-original-plus-v5.html?id=' + encodeURIComponent(active.id) + '\'">[ 打开记忆空间 ]</button></div>');
    };
    window.v21ShowWorldbooks = function () {
      var active = activeConversation(); if (!active) return;
      var role = active.entity || roleById(active.id) || {};
      var bound = role.worldbooks || role.worldBookIds || role.worldbookIds || role.worldBookNames || [];
      if (!Array.isArray(bound)) bound = bound ? [bound] : [];
      var text = bound.length ? bound.map(function (x) { return typeof x === 'string' ? x : (x && (x.name || x.title || x.id)) || ''; }).filter(Boolean).join('\n') : '当前角色尚未在资料中绑定世界书。';
      showOverlay('<div class="sysheader"><span>WORLD BOOK</span><span>ROLE</span></div>' +
        '<p class="serif" style="font-size:15px;margin-bottom:10px">挂载世界书</p>' +
        '<p class="sub" style="line-height:1.9;white-space:pre-wrap">' + esc(text) + '</p>' +
        '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button>' +
        '<button class="primary" onclick="location.href=\'../../worldbook/worldbook/worldbook.html?id=' + encodeURIComponent(active.id) + '\'">[ 打开世界书 ]</button></div>');
    };

    window.v21RenderChatSettings = function () {
      var page = document.getElementById('p-chatSettings');
      if (!page) return;
      var active = activeConversation();
      if (!active || active.type !== 'role') {
        page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Chat Settings</span><span></span></header>' +
          '<div class="scroll pad"><p class="list-empty">请选择一个角色对话。</p></div>';
        return;
      }
      var role = active.entity || roleById(active.id) || {};
      var name = roleName(role) || active.name;
      // 身份区属于「我」：读本人在当前会话的身份（会话专属备注优先，其次 myProfile），不再写聊天对象资料。
      var self = selfIdentity(active.id);
      var state = chatSettingsState(active.id);
      var rowHtml = function (i, label, value, onclick) {
        return '<button class="setting-row" data-i="' + i + '" onclick="' + esc(onclick).replace(/"/g, '&quot;') + '"><span>' + esc(label) + '</span><span class="value">' + esc(value) + '</span></button>';
      };
      var folderHtml = function (i, title, en, rows, open) {
        return '<div class="folder' + (open ? ' open' : '') + '"><button type="button" class="folder-head" onclick="toggleOpen(this.parentElement)">' +
          '<span class="folder-title"><small>' + i + '</small>' + title + '<small>' + en + '</small></span><span class="folder-sign">+</span></button>' +
          '<div class="drawer"><div>' + rows + '</div></div></div>';
      };
      var html = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Chat Settings</span><span></span></header>' +
        '<div class="scroll">' +
        '<div class="hero"><div class="photo forest"></div><div class="hero-title">对话设置<small>PERSONAL ARCHIVE</small></div></div>' +
        '<div class="pad" style="padding-top:0">' +
        '<div class="profile-sheet" data-identity="self"><span class="small-avatar photo photo-gray"' + photoStyle(self.avatar) + '></span>' +
        '<div><div class="serif" id="settingsName" style="font-size:22px;letter-spacing:2px">' + esc(self.name) + '</div>' +
        '<span class="sub">' + esc(self.handle) + '</span></div></div>' +
        folderHtml('01', '角色与赴约', 'ROLE / DATE',
          rowHtml('01', '角色资料', '[ VIEW ]', "window.viewProfile('" + String(name).replace(/'/g, "\\'") + "')") +
          rowHtml('02', '去线下赴约', '[ OPEN ]', "window.openRoleDate('settings')") +
          rowHtml('03', '记忆空间', '[ VIEW ]', 'window.v21ShowMemories()') +
          rowHtml('04', '挂载世界书', '[ VIEW ]', 'window.v21ShowWorldbooks()'), true) +
        folderHtml('02', '对话与提醒', 'CHAT PREFS',
          rowHtml('01', '置顶对话', state.pinned ? '[ ON ]' : '[ OFF ]', "window.v21SaveChatSetting('" + esc(active.id) + "','pinned'," + (state.pinned ? 'false' : 'true') + ")") +
          rowHtml('02', '消息免打扰', state.mute ? '[ ON ]' : '[ OFF ]', "window.v21SaveChatSetting('" + esc(active.id) + "','mute'," + (state.mute ? 'false' : 'true') + ")") +
          rowHtml('03', '长按消息操作', state.longpress.toUpperCase(), "window.v21ChatSettingPick('长按消息操作','longpress',[{label:'打开功能菜单',value:'menu'},{label:'翻译',value:'translate'},{label:'复制',value:'copy'},{label:'引用',value:'quote'}])") +
          rowHtml('04', '流式输出', state.stream ? '[ ON ]' : '[ OFF ]', "window.v21ChatSettingPick('流式输出','stream',[{label:'开启',value:true},{label:'关闭',value:false}])")) +
        folderHtml('03', '外观与工具', 'APPEARANCE',
          rowHtml('01', '聊天美化', '[ OPEN ]', "location.href='../../beauty/beauty.html?role=" + encodeURIComponent(active.id) + "&from=chat'") +
          rowHtml('02', '聊天背景', '[ OPEN ]', "location.href='../../beauty/beauty.html?role=" + encodeURIComponent(active.id) + "&from=chat'") +
          rowHtml('03', '模型与上下文', '[ VIEW ]', "window.v21ChatSettingInfo('模型与上下文', '上下文条数、回复语言与模型配置由「设置 › 模型与 API」统一管理。当前对话按角色配置调用正式聊天服务。')")) +
        '</div></div>';
      page.innerHTML = html;
    };

    function formalFolder(title, en, inner, open) {
      return '<div class="folder' + (open ? ' open' : '') + '"><button type="button" class="folder-head" onclick="toggleOpen(this.parentElement)">' +
        '<span class="folder-title"><small>00</small>' + esc(title) + '<small>' + esc(en) + '</small></span><span class="folder-sign">+</span></button>' +
        '<div class="drawer"><div>' + inner + '</div></div></div>';
    }
    window.v21RenderFormalSettings = function () {
      var page = document.getElementById('p-settings');
      if (!page) return;
      var p = profileRaw();
      page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">System</span><span></span></header>' +
        '<div class="scroll pad">' +
        '<div class="profile-sheet" style="margin-top:42px;margin-bottom:30px"><span class="photo small-avatar photo-gray"' + photoStyle(p.avatar || p.avatarUrl) + '></span>' +
        '<div><div class="serif" style="font-size:22px;letter-spacing:2px">' + esc(profileName()) + '</div>' +
        '<span class="sub">' + esc(p.wechatId || p.account || '本地账号') + '</span></div></div>' +
        formalFolder('角色与资料', 'ROLE LIBRARY',
          '<button class="setting-row" onclick="location.href=\'../../worldbook/characters/characters.html\'"><span>角色库</span><span class="value">[ OPEN ]</span></button>' +
          '<button class="setting-row" onclick="location.href=\'../../memory-space/memory-original-plus-v5.html\'"><span>记忆空间</span><span class="value">[ OPEN ]</span></button>' +
          '<button class="setting-row" onclick="location.href=\'../../worldbook/worldbook/worldbook.html\'"><span>世界书</span><span class="value">[ OPEN ]</span></button>', true) +
        formalFolder('外观与美化', 'APPEARANCE',
          '<button class="setting-row" onclick="location.href=\'../../beauty/beauty.html\'"><span>聊天美化</span><span class="value">[ OPEN ]</span></button>' +
          '<button class="setting-row" onclick="go(\'contacts\')"><span>通讯录</span><span class="value">[ OPEN ]</span></button>') +
        '<button class="danger" onclick="location.href=\'../../index.html\'">[ 返回桌面 ]</button></div>';
    };

    /* ---------- Group settings / manage / notices ---------- */
    function renderGroupSettings() {
      var page = document.getElementById('p-groupSettings');
      if (!page) return;
      var active = activeConversation();
      var group = active && active.type === 'group' ? (groupById(active.id) || active.entity) : null;
      if (!group) {
        page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Group Settings</span><span></span></header>' +
          '<div class="scroll pad"><p class="list-empty">请选择一个群聊。</p></div>';
        return;
      }
      var id = groupId(group), name = groupName(group);
      var members = groupDisplayMembers(group);
      var noticeCount = (Array.isArray(group.notices) ? group.notices.length : 0) + (group.notice ? 1 : 0);
      var cover = group.cover && /^(snow|forest|ridge)$/.test(group.cover) ? group.cover : 'snow';
      var memberHtml = members.length ? members.map(function (member, i) {
        return '<button class="member" onclick="window.v21GroupMemberSheet(\'' + esc(member.id) + '\')">' +
          '<span class="mono">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<span class="photo photo-gray"' + photoStyle(member.avatar) + '></span>' +
          '<span class="serif">' + esc(member.name) + '</span></button>';
      }).join('') : '<p class="list-empty" style="grid-column:1/-1">群内暂无真实角色成员。</p>';
      page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Group Settings</span><span></span></header>' +
        '<div class="scroll">' +
        '<div class="moment-cover group-cover"><button id="groupCover" type="button" class="photo ' + cover + '" style="width:100%" onclick="window.v21CycleGroupCover()" aria-label="更换封面"></button></div>' +
        '<div class="group-profile"><span style="position:relative"><span class="index">G:' + esc(String(id).slice(-3).toUpperCase()) + '</span>' +
        '<span class="photo sheet-photo photo-gray"' + photoStyle(group.avatar) + '></span></span>' +
        '<div><div class="group-name">' + esc(name) + '</div>' +
        '<div class="group-meta"><button type="button" onclick="window.v21ToggleGroupMembers()">' + members.length + ' MEMBERS</button></div></div></div>' +
        '<div class="pad" style="padding-top:0">' +
        '<div class="section-label"><span>MEMBERS</span><button type="button" id="memberToggle" onclick="window.v21ToggleGroupMembers()">' + members.length + ' <span class="fold-glyph">+</span></button></div>' +
        '<div class="member-window" id="memberWindow"><div class="member-grid">' + memberHtml + '</div></div>' +
        '<div class="member-actions" id="memberActions" inert aria-hidden="true"><button type="button" onclick="window.v21OpenAddGroupMember()">[ + INVITE ]</button><button type="button" onclick="go(\'manage\')">[ − REMOVE ]</button></div>' +
        '<div style="height:24px"></div>' +
        formalFolder('群聊设置', 'GROUP SETTINGS',
          '<button class="setting-row" onclick="go(\'notices\')"><span>群公告</span><span class="value">[ ' + (noticeCount ? String(noticeCount).padStart(2, '0') : 'NEW') + ' ]</span></button>' +
          '<button class="setting-row" onclick="go(\'manage\')"><span>成员管理</span><span class="value">[ ' + members.length + ' ]</span></button>' +
          '<button class="setting-row" onclick="window.v21RenameGroup()"><span>群聊名称</span><span class="value">[ ' + esc(name) + ' ]</span></button>' +
          '<button class="setting-row" onclick="window.v21GroupInfo()"><span>群聊资料</span><span class="value">[ VIEW ]</span></button>', true) +
        '<div style="height:24px"></div>' +
        '<button class="danger" onclick="window.v21LeaveGroup()">[ 退出群聊 ]</button>' +
        '<div style="height:40px"></div></div></div>';
    }
    window.v21RenderGroupSettings = renderGroupSettings;
    window.v21ToggleGroupMembers = function () {
      var e = document.getElementById('memberWindow'), v = e && e.classList.toggle('expanded');
      var mt = document.getElementById('memberToggle'); if (mt) { mt.classList.toggle('expanded', !!v); mt.setAttribute('aria-expanded', String(!!v)); }
      var ma = document.getElementById('memberActions'); if (ma) { ma.classList.toggle('expanded', !!v); ma.inert = !v; ma.setAttribute('aria-hidden', String(!v)); }
    };
    window.v21CycleGroupCover = function () {
      var group = activeGroup(); if (!group) return;
      var covers = ['snow', 'forest', 'ridge'];
      var cur = group.cover && covers.indexOf(group.cover) >= 0 ? group.cover : 'snow';
      var next = covers[(covers.indexOf(cur) + 1) % covers.length];
      var updated = updateGroup(groupId(group), function (g) { g.cover = next; });
      if (updated) { var el = document.getElementById('groupCover'); if (el) el.className = 'photo ' + next; }
    };
    window.v21GroupMemberSheet = function (roleIdValue) {
      var role = roleById(roleIdValue);
      if (!role) { toast('该成员对应的角色档案已不存在'); return; }
      var persona = String(role.persona || role.description || role.signature || '').trim();
      showOverlay('<div class="sysheader"><span>MEMBER</span><span>ROLE</span></div>' +
        '<div class="profile-sheet"><span class="photo small-avatar photo-gray"' + photoStyle(role.avatar || role.avatarUrl || role.portrait) + '></span>' +
        '<div><div class="serif" style="font-size:20px">' + esc(roleName(role)) + '</div>' +
        '<span class="sub">' + esc(role.wechatId || role.account || ('ID ' + role.id)) + '</span></div></div>' +
        '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">' + esc(persona.slice(0, 160) || '尚未填写人设简介。') + '</p>' +
        '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button><button class="primary" onclick="closeOverlay();window.v21OpenDirectRole(\'' + esc(role.id) + '\')">[ 查看资料 ]</button></div>');
    };
    window.v21OpenDirectRole = function (roleIdValue) {
      var role = roleById(roleIdValue); if (!role) return;
      if (window.v21OpenConversation) window.v21OpenConversation(role.id, 'role', roleName(role));
    };
    window.v21RenameGroup = function () {
      var group = activeGroup(); if (!group) return;
      showOverlay('<div class="sysheader"><span>GROUP NAME</span><span>EDIT</span></div>' +
        '<input id="v21GroupRenameInput" maxlength="24" value="' + esc(groupName(group)) + '" placeholder="群聊名称">' +
        '<p id="v21GroupRenameError" class="sub" style="min-height:18px"></p>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.v21SaveGroupName()">[ SAVE ]</button></div>', true);
    };
    window.v21SaveGroupName = function () {
      var input = document.getElementById('v21GroupRenameInput');
      var name = input ? input.value.trim() : '';
      if (!name) { var err = document.getElementById('v21GroupRenameError'); if (err) err.textContent = '请填写群聊名称。'; return; }
      var group = activeGroup(); if (!group) return;
      var updated = updateGroup(groupId(group), function (g) { g.groupName = name; g.name = name; });
      if (!updated) { toast('群聊保存失败'); return; }
      closeOverlay();
      refreshRuntimeGroup(updated);
      enterGroup(groupId(updated), groupName(updated));
      toast('群聊名称已保存');
    };
    window.v21GroupInfo = function () {
      var group = activeGroup(); if (!group) return;
      var members = groupDisplayMembers(group);
      showOverlay('<div class="sysheader"><span>GROUP INFO</span><span>LOCAL</span></div>' +
        '<p class="serif" style="font-size:17px;margin-bottom:10px">' + esc(groupName(group)) + '</p>' +
        '<div class="sheet-row"><span class="mono">MEMBERS</span><span>' + members.length + ' 位</span></div>' +
        '<div class="sheet-row"><span class="mono">GROUP ID</span><span style="max-width:60%;overflow-wrap:anywhere">' + esc(groupId(group)) + '</span></div>' +
        '<div class="sheet-row"><span class="mono">NOTICE</span><span>' + (group.notice ? '已发布' : '未发布') + '</span></div>' +
        '<p class="sub" style="line-height:1.9;margin-top:14px">群聊资料与聊天记录保存在本机浏览器，不依赖云端登录或远程服务器。</p>' +
        '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button>');
    };
    window.v21OpenAddGroupMember = function () {
      var group = activeGroup(); if (!group) return;
      var existing = groupDisplayMembers(group).map(function (m) { return m.id; });
      var candidates = roles().filter(function (role) { return existing.indexOf(String(role.id)) < 0; });
      if (!candidates.length) { toast('所有角色都已在群里'); return; }
      var rows = candidates.map(function (role) {
        return '<label class="sheet-row" style="display:flex;align-items:center;gap:12px">' +
          '<span class="photo small-avatar photo-gray"' + photoStyle(role.avatar || role.avatarUrl || role.portrait) + '></span>' +
          '<span style="flex:1">' + esc(roleName(role)) + '</span>' +
          '<input type="checkbox" data-v21-add-member value="' + esc(role.id) + '" style="width:auto"></label>';
      }).join('');
      showOverlay('<div id="v21AddGroupMember"><div class="sysheader"><span>INVITE</span><span>SELECT ROLES</span></div>' +
        '<div style="max-height:46vh;overflow:auto">' + rows + '</div>' +
        '<p id="v21AddMemberError" class="sub" style="min-height:18px"></p>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.v21SaveAddGroupMember()">[ ADD ]</button></div></div>');
    };
    window.v21SaveAddGroupMember = function () {
      var group = activeGroup(); if (!group) return;
      var ids = $$('[data-v21-add-member]:checked').map(function (el) { return el.value; });
      if (!ids.length) { var err = document.getElementById('v21AddMemberError'); if (err) err.textContent = '请至少选择一位角色。'; return; }
      var updated = updateGroup(groupId(group), function (g) {
        if (!Array.isArray(g.members)) g.members = [];
        var existing = groupDisplayMembers(g).map(function (m) { return m.id; });
        ids.forEach(function (roleIdValue) {
          if (existing.indexOf(String(roleIdValue)) >= 0) return;
          var role = roleById(roleIdValue);
          g.members.push({ id: String(roleIdValue), name: role ? roleName(role) : String(roleIdValue), role: 'member' });
        });
      });
      if (!updated) { toast('成员保存失败'); return; }
      closeOverlay();
      refreshRuntimeGroup(updated);
      renderGroupSettings();
      renderManage();
      toast('成员已加入群聊');
    };

    function renderManage() {
      var page = document.getElementById('p-manage');
      if (!page) return;
      var active = activeConversation();
      var group = active && active.type === 'group' ? (groupById(active.id) || active.entity) : null;
      if (!group) {
        page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Member Manage</span><span></span></header>' +
          '<div class="scroll pad"><p class="list-empty">请选择一个群聊。</p></div>';
        return;
      }
      var members = groupDisplayMembers(group);
      var rows = members.length ? members.map(function (member, i) {
        return '<div class="contact" data-v21-manage-member="' + esc(member.id) + '">' +
          '<button class="contact-head" type="button" onclick="toggleContact(this)">' +
          '<span style="position:relative"><span class="index">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<span class="photo sheet-photo photo-gray"' + photoStyle(member.avatar) + '></span></span>' +
          '<span class="info"><span class="name" style="display:block">' + esc(member.name) + '</span>' +
          '<span class="mono muted">' + esc(member.handle || 'ROLE') + ' · 成员</span></span>' +
          '<span class="mono muted fold-glyph">⋯</span></button>' +
          '<div class="drawer"><div><div class="contact-actions" style="flex-direction:column;gap:4px">' +
          '<button type="button" onclick="window.v21GroupMemberSheet(\'' + esc(member.id) + '\')">[ 查看资料 ]</button>' +
          '<button type="button" class="accent" onclick="window.v21RemoveGroupMember(\'' + esc(member.id) + '\')">[ 移出群聊 ]</button>' +
          '</div></div></div></div>';
      }).join('') : '<p class="list-empty">群内暂无成员。</p>';
      page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Member Manage</span>' +
        '<button type="button" onclick="window.v21OpenAddGroupMember()">[ + ]</button></header>' +
        '<div class="scroll"><div class="hero"><div class="photo ridge"></div><div class="hero-title">成员管理<small>ACCESS CONTROL / ' + members.length + '</small></div></div>' +
        '<div class="pad contacts" style="padding-top:0" id="manageList">' + rows + '</div></div>';
    }
    window.v21RenderManage = renderManage;
    window.v21RemoveGroupMember = function (roleIdValue) {
      var group = activeGroup(); if (!group) return;
      var role = roleById(roleIdValue);
      var memberLabel = role ? roleName(role) : '该成员';
      if (typeof window.confirmAction === 'function') {
        window.confirmAction('移出群聊？', '确认将「' + memberLabel + '」移出当前群聊？成员资料与历史消息不会被删除。', function () {
          var current = activeGroup(); if (!current) return;
          var remaining = groupDisplayMembers(current).filter(function (m) { return m.id !== String(roleIdValue); });
          if (!remaining.length) { toast('群聊至少需要保留一位成员'); return; }
          var rawById = {};
          (Array.isArray(current.members) ? current.members : []).forEach(function (m) {
            var mid = m && typeof m === 'object' ? String(m.id) : String(m);
            rawById[mid] = m;
          });
          var updated = updateGroup(groupId(current), function (g) {
            g.members = remaining.map(function (m) { return rawById[m.id] || { id: m.id, name: m.name, role: 'member' }; });
          });
          if (!updated) return;
          refreshRuntimeGroup(updated);
          renderManage();
          renderGroupSettings();
          toast('已移出群聊');
        });
      }
    };

    function noticesOf(group) {
      var list = Array.isArray(group.notices) ? group.notices.slice() : [];
      if (!list.length && group.notice) {
        list.push({ id: 'legacy_notice', title: '群公告', body: String(group.notice), time: Number(group.updatedAt || group.createdAt || Date.now()), pin: true });
      }
      return list;
    }
    function renderNoticesFormal() {
      var page = document.getElementById('p-notices');
      if (!page) return;
      var active = activeConversation();
      var group = active && active.type === 'group' ? (groupById(active.id) || active.entity) : null;
      if (!group) {
        page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Notice Archive</span><span></span></header>' +
          '<div class="scroll pad"><p class="list-empty">请选择一个群聊。</p></div>';
        return;
      }
      var notices = noticesOf(group);
      var html = notices.length ? notices.map(function (n, i) {
        var date = new Date(Number(n.time) || Date.now());
        var stamp = date.getFullYear() + '.' + String(date.getMonth() + 1).padStart(2, '0') + '.' + String(date.getDate()).padStart(2, '0') + ' / ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
        return '<article class="timeline-item' + (n.open ? ' open' : '') + '" data-v21-notice="' + esc(n.id) + '">' +
          '<div class="notice-meta"><span>N-' + String(i + 1).padStart(2, '0') + ' · ' + stamp + '</span>' +
          '<button type="button" onclick="window.v21DeleteNotice(\'' + esc(n.id) + '\')">[ DELETE ]</button></div>' +
          '<button class="notice-title" type="button" onclick="window.v21ToggleNotice(this)">' + esc(n.title || '群公告') + '</button>' +
          '<div class="drawer"><div><div class="notice-body">' + esc(n.body || '') + '</div>' +
          '<div class="notice-footer"><span>POSTED BY: ' + esc(n.authorName || profileName()) + '</span><span>[ 已发布 ]</span></div></div></div></article>';
      }).join('') : '<p class="list-empty">暂无群公告，点击右上角 [ NEW ] 发布第一条公告。</p>';
      page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Notice Archive</span>' +
        '<button type="button" onclick="window.v21NewNotice()">[ NEW ]</button></header>' +
        '<div class="scroll"><div class="hero"><div class="photo forest"></div><div class="hero-title">群公告<small>' + esc(groupName(group).toUpperCase()) + '</small></div></div>' +
        '<div class="pad" style="padding-top:0"><div class="timeline" id="noticesList">' + html + '</div></div></div>';
    }
    window.v21RenderNotices = renderNoticesFormal;
    window.v21ToggleNotice = function (button) {
      var item = button && button.closest('.timeline-item'); if (!item) return;
      var open = item.classList.toggle('open'); if (typeof window.syncDrawer === 'function') window.syncDrawer(item);
    };
    window.v21NewNotice = function () {
      var group = activeGroup(); if (!group) return;
      showOverlay('<div id="v21NoticeEditor"><div class="sysheader"><span>NEW NOTICE</span><span>GROUP</span></div>' +
        '<input id="v21NoticeTitle" placeholder="公告标题" maxlength="40">' +
        '<textarea id="v21NoticeBody" placeholder="公告内容" style="height:100px"></textarea>' +
        '<p id="v21NoticeError" class="sub" style="min-height:18px"></p>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.v21PublishNotice()">[ PUBLISH ]</button></div></div>', true);
    };
    window.v21PublishNotice = function () {
      var titleInput = document.getElementById('v21NoticeTitle'), bodyInput = document.getElementById('v21NoticeBody');
      var title = titleInput ? titleInput.value.trim() : '';
      var body = bodyInput ? bodyInput.value.trim() : '';
      if (!title || !body) { var err = document.getElementById('v21NoticeError'); if (err) err.textContent = '请填写公告标题和内容。'; return; }
      var group = activeGroup(); if (!group) return;
      var updated = updateGroup(groupId(group), function (g) {
        if (!Array.isArray(g.notices)) g.notices = [];
        g.notices.unshift({ id: 'notice_' + Date.now().toString(36), title: title, body: body, time: Date.now(), authorId: 'me', authorName: profileName(), pin: false });
        g.notice = body;
      });
      if (!updated) { toast('公告保存失败'); return; }
      closeOverlay();
      renderNoticesFormal();
      renderGroupSettings();
      toast('群公告已发布');
    };
    window.v21DeleteNotice = function (noticeId) {
      var group = activeGroup(); if (!group) return;
      if (typeof window.confirmAction !== 'function') return;
      window.confirmAction('删除这条群公告？', '删除后群成员将无法再看到该公告。', function () {
        var current = activeGroup(); if (!current) return;
        var updated = updateGroup(groupId(current), function (g) {
          if (Array.isArray(g.notices)) g.notices = g.notices.filter(function (n) { return String(n.id) !== String(noticeId); });
          var rest = noticesOf(g).filter(function (n) { return String(n.id) !== String(noticeId); });
          g.notice = rest.length ? String(rest[0].body || '') : '';
        });
        if (updated) { renderNoticesFormal(); renderGroupSettings(); toast('公告已删除'); }
      });
    };
    window.v21LeaveGroup = function () {
      var group = activeGroup(); if (!group) return;
      if (typeof window.confirmAction !== 'function') return;
      window.confirmAction('退出群聊？', '确认退出「' + groupName(group) + '」？退出后群聊将从你的列表隐藏，本地聊天记录与群资料仍保留，不会删除。', function () {
        var id = groupId(group);
        var hidden = readJSON('hidden_chat_group_ids', []);
        if (!Array.isArray(hidden)) hidden = [];
        if (hidden.map(String).indexOf(id) < 0) hidden.push(id);
        writeJSON('hidden_chat_group_ids', hidden);
        toast('已退出群聊');
        try { history.replaceState(null, '', 'home.html'); } catch (_) {}
        location.href = 'home.html';
      });
    };
    // legacy helper aliases called from old templates
    window.groupQrPreview = function () { window.v21GroupInfo(); };
    window.groupSystemInfo = function () { window.v21GroupInfo(); };
    window.memberSheet = window.v21GroupMemberSheet;
    window.toggleMembers = window.v21ToggleGroupMembers;
    window.newNotice = window.v21NewNotice;
    window.publishNotice = window.v21PublishNotice;
    window.deleteNotice = function (index) {
      var group = activeGroup(); var list = noticesOf(group || {});
      if (list[index]) window.v21DeleteNotice(list[index].id);
    };

    // Moments/me formal sync for header fields.
    function syncProfileHeaders() {
      var p = profileRaw();
      var moment = document.querySelector('#p-moments .profile-head');
      if (moment) {
        var mn = moment.querySelector('.name'); if (mn) mn.textContent = profileName();
        var mh = moment.querySelector('.mono.muted'); if (mh) mh.textContent = p.wechatId || p.account || '@local';
        var ma = moment.querySelector('.profile-head .sheet-photo');
        if (ma) { var src = safeAvatar(p.avatar || p.avatarUrl); if (src) ma.style.backgroundImage = 'url("' + src.replace(/"/g, '\\"') + '")'; }
      }
      var me = document.querySelector('#p-me .me-hero .name'); if (me) me.textContent = profileName();
      var mh2 = document.querySelector('#p-me .me-hero .mono.muted'); if (mh2 && p.wechatId) mh2.textContent = p.wechatId;
    }
    // formal chat chrome
    function updateChatChrome() {
      var active = activeConversation();
      if (!active) return;
      var nameEl = document.getElementById('chatName');
      if (nameEl) nameEl.textContent = active.name;
      var statusEl = document.querySelector('#p-chat .chat-head .status');
      if (statusEl && active.type === 'group') {
        var group = groupById(active.id) || active.entity;
        statusEl.textContent = 'GROUP / ' + groupDisplayMembers(group).length + ' MEMBERS';
        statusEl.setAttribute('aria-label', '群聊成员与设置');
        statusEl.onclick = function () { window.go('groupSettings'); };
      }
      if (active.type === 'group') {
        var menuBtn = document.querySelector('#p-chat .chat-head > button:last-child');
        if (menuBtn) menuBtn.setAttribute('aria-label', '打开群聊设置');
      }
    }

    // Wrap routes after bridge installs; chains keep earlier behaviors.
    var prevRoute = window.renderRoute;
    window.renderRoute = function (page) {
      var result;
      // 原稿部分演示页在群聊/无演示成员时会抛错；先完成本页正式渲染，保证路由不被旧逻辑阻断。
      if (page === 'chatSettings') window.v21RenderChatSettings();
      if (page === 'groupSettings') window.v21RenderGroupSettings();
      if (page === 'manage') window.v21RenderManage();
      if (page === 'notices') window.v21RenderNotices();
      if (page === 'settings') window.v21RenderFormalSettings();
      if (page === 'moments') syncProfileHeaders();
      if (page === 'chat') updateChatChrome();
      try { result = prevRoute ? prevRoute.apply(this, arguments) : undefined; } catch (error) { console.warn('[V21 formal route]', page, error && error.message); }
      // 原稿渲染可能覆盖 chatSettings；再写一次正式内容。
      if (page === 'chatSettings') window.v21RenderChatSettings();
      if (page === 'chat') updateChatChrome();
      return result;
    };
    // R21 样机的 r18SyncSelf() 在演示 members 为空时会把身份卡清成「身份未确认」。
    // 正式模式下由 v21SelfIdentity 接管身份卡，避免样机逻辑覆盖本人身份。
    function paintSelfCard() {
      var card = document.querySelector('#p-chatSettings .profile-sheet[data-identity="self"]');
      if (!card) return false;
      var active = activeConversation();
      var st = window.__MAO_V21_R21_STATE__ || {};
      var roleId = active && active.type === 'role' ? active.id : (st.contact || '');
      var self = selfIdentity(roleId);
      var nameEl = card.querySelector('#settingsName');
      var photoEl = card.querySelector('.photo');
      var src = safeAvatar(self.avatar);
      if (nameEl) nameEl.textContent = self.name;
      if (photoEl) photoEl.style.backgroundImage = src ? "url('" + src.replace(/'/g, "\\'") + "')" : 'none';
      delete card.dataset.identityId;
      return true;
    }
    if (typeof window.r18SyncSelf === 'function') {
      window.r18SyncSelf = function () { paintSelfCard(); };
    }
    if (typeof window.syncChatSettings === 'function' && !window.syncChatSettings.__maoFormalSelf) {
      var prevSyncChatSettings = window.syncChatSettings;
      window.syncChatSettings = function () {
        prevSyncChatSettings.apply(this, arguments);
        // 样机 sync 冲掉正式身份卡时，用正式身份解析结果重绘身份卡（不重排整页）。
        paintSelfCard();
      };
      window.syncChatSettings.__maoFormalSelf = true;
    }
    var prevRenderChat = window.renderChat;
    window.renderChat = function () {
      var result = prevRenderChat ? prevRenderChat.apply(this, arguments) : undefined;
      updateChatChrome();
      restoreChatReturnState();
      return result;
    };
    // 离开聊天页前保存当前草稿，返回桌面或进入其它页面后再次打开仍可恢复。
    var msgInput = document.getElementById('messageInput');
    if (msgInput) msgInput.addEventListener('input', function () {
      var active = activeConversation(); if (!active) return;
      try {
        var saved = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null') || {};
        saved.id = String(active.id); saved.name = active.name; saved.draft = msgInput.value;
        saved.scroll = (document.getElementById('chatStream') || {}).scrollTop || 0;
        sessionStorage.setItem(RETURN_KEY, JSON.stringify(saved));
      } catch (_) {}
    });

    // 从赴约/刷新直接落在对话设置时，退回应回到原角色聊天，不误回首页。
    var prevBackPage = window.backPage;
    if (typeof prevBackPage === 'function' && !window.v21BackPageWrapped) {
      window.v21BackPageWrapped = true;
      window.backPage = function () {
        var overlay = document.getElementById('overlay');
        if (overlay && overlay.classList.contains('active')) return closeOverlay();
        var matrix = document.getElementById('matrix');
        if (matrix && matrix.classList.contains('active')) return closeMatrix();
        var st = window.__MAO_V21_R21_STATE__ || {};
        var subPages = ['chatSettings', 'settings', 'groupSettings', 'manage', 'notices'];
        if (subPages.indexOf(st.page) >= 0 && (!Array.isArray(st.stack) || !st.stack.length)) {
          var active = activeConversation();
          if (active) return window.go('chat', true);
        }
        return prevBackPage.apply(this, arguments);
      };
    }

    // Ensure every overlay cancel closes cleanly (backdrop, close buttons, escape, browser back).
    var overlayNode = document.getElementById('overlay');
    if (overlayNode) overlayNode.addEventListener('pointerdown', function (event) {
      if (event.target === overlayNode) closeOverlay();
    });
    var matrixNode = document.getElementById('matrix');
    if (matrixNode) matrixNode.addEventListener('pointerdown', function (event) {
      if (event.target === matrixNode) closeMatrix();
    });
    window.addEventListener('popstate', function () {
      if (document.getElementById('overlay') && document.getElementById('overlay').classList.contains('active')) closeOverlay();
      if (document.getElementById('matrix') && document.getElementById('matrix').classList.contains('active')) closeMatrix();
    });

    // ===== P0 旧入口审计：真实接入或明确说明不可用状态，绝不写入模拟数据 =====
    function auditUnavailable(title, detail) {
      closeMatrix();
      showOverlay('<div class="sysheader"><span>' + esc(title) + '</span><span>STATUS</span></div>' +
        '<p class="serif" style="font-size:14px;line-height:2">' + esc(detail) + '</p>' +
        '<p class="sub">当前版本不会写入或伪造任何聊天记录。</p>' +
        '<div class="actions"><button class="close" onclick="closeOverlay()">[ 知道了 ]</button></div>');
    }
    function currentViewMessage(index) {
      var st = window.__MAO_V21_R21_STATE__ || {};
      var list = st.messages && st.messages[st.contact];
      return Array.isArray(list) ? list[index] : null;
    }
    function readFileAsDataURL(file) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result || '')); };
        reader.onerror = function () { reject(new Error('READ_FAILED')); };
        reader.readAsDataURL(file);
      });
    }
    function compressImage(file, maxSide) {
      return new Promise(function (resolve, reject) {
        readFileAsDataURL(file).then(function (dataUrl) {
          var img = new Image();
          img.onload = function () {
            try {
              var scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
              var canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
              canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
              canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL('image/jpeg', 0.82));
            } catch (_) { resolve(dataUrl); }
          };
          img.onerror = function () { resolve(dataUrl); };
          img.src = dataUrl;
        }).catch(reject);
      });
    }
    window.pickChatPhoto = function (camera) {
      closeMatrix();
      var input = document.createElement('input');
      input.type = 'file'; input.accept = 'image/*';
      if (camera) input.setAttribute('capture', 'environment');
      input.style.display = 'none';
      document.body.appendChild(input);
      input.onchange = function () {
        var file = input.files && input.files[0];
        input.remove();
        if (!file) return;
        if (!String(file.type || '').startsWith('image/')) { toast('请选择图片文件'); return; }
        compressImage(file, 960).then(function (dataUrl) {
          if (!dataUrl) throw new Error('EMPTY_IMAGE');
          if (dataUrl.length > 1500000) { toast('图片过大，未写入本地聊天记录'); return; }
          return runtime.appendOutgoing({ type: 'image', photo: dataUrl, text: '[图片]' });
        }).then(function (saved) {
          if (!saved || saved.ok === false) toast('图片未保存，请重试');
        }).catch(function () { toast('图片读取失败，未发送'); });
      };
      input.click();
    };
    window.chatFileMenu = function () {
      closeMatrix();
      showOverlay('<div class="sysheader"><span>FILE ARCHIVE</span><span>SELECT</span></div>' +
        '<button class="add-option" onclick="window.v21NewTextFile()">新建文本文件<span class="mono idx">01</span></button>' +
        '<button class="add-option" onclick="window.v21PickLocalFile()">发送本地文件<span class="mono idx">02</span></button>' +
        '<div class="actions"><button class="close" onclick="closeOverlay()">[ CANCEL ]</button></div>');
    };
    window.v21NewTextFile = function () {
      showOverlay('<div class="sysheader"><span>FILE ARCHIVE</span><span>CREATE</span></div>' +
        '<label class="archive-field">文档名称<input id="v21FileName" placeholder="例如：读书笔记.txt" maxlength="60"></label>' +
        '<label class="archive-field">文档内容<textarea id="v21FileText" rows="5" placeholder="写入要发送的文本…"></textarea></label>' +
        '<p class="sub" id="v21FileError"></p>' +
        '<div class="actions"><button onclick="window.chatFileMenu()">[ BACK ]</button><button class="primary" onclick="window.v21SendTextFile()">[ SEND ]</button></div>');
    };
    window.v21SendTextFile = function () {
      var nameEl = document.getElementById('v21FileName');
      var textEl = document.getElementById('v21FileText');
      var errEl = document.getElementById('v21FileError');
      var name = nameEl ? nameEl.value.trim() : '';
      var text = textEl ? textEl.value : '';
      if (!name || !text.trim()) { if (errEl) errEl.textContent = '请填写文档名称和内容。'; return; }
      if (!/\.txt$/i.test(name)) name += '.txt';
      var dataUrl = 'data:text/plain;charset=utf-8,' + encodeURIComponent(text);
      runtime.appendOutgoing({ type: 'file', file: { name: name, size: text.length, kind: 'TXT', url: dataUrl, created: true, text: text } }).then(function (saved) {
        if (!saved || saved.ok === false) { if (errEl) errEl.textContent = '文件未保存，请重试。'; return; }
        closeOverlay();
      }).catch(function () { if (errEl) errEl.textContent = '文件未保存，请重试。'; });
    };
    window.v21PickLocalFile = function () {
      closeOverlay();
      var input = document.createElement('input');
      input.type = 'file'; input.style.display = 'none'; document.body.appendChild(input);
      input.onchange = function () {
        var file = input.files && input.files[0];
        input.remove();
        if (!file) return;
        if (file.size > 360 * 1024) { toast('文件超过本地聊天存储上限，未发送'); return; }
        readFileAsDataURL(file).then(function (dataUrl) {
          var kind = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 12);
          return runtime.appendOutgoing({ type: 'file', file: { name: file.name, size: file.size, kind: kind, url: dataUrl, created: false } });
        }).then(function (saved) {
          if (!saved || saved.ok === false) toast('文件未保存，请重试');
        }).catch(function () { toast('文件读取失败，未发送'); });
      };
      input.click();
    };
    window.moneyOverlay = function () {
      auditUnavailable('红包 / 转账', '红包与转账尚未接入本地钱包，不能发送或保存资金类票据。');
    };
    window.composeSpecial = function (type) {
      if (type !== 'location') {
        auditUnavailable(type === 'anniversary' ? '纪念日' : '礼物', '该功能尚未接入本地聊天，不会创建或伪造任何内容。');
        return;
      }
      closeMatrix();
      showOverlay('<div class="sysheader"><span>LOCATION</span><span>REAL</span></div>' +
        '<p class="serif" style="font-size:14px;line-height:2">只有获得浏览器定位授权后才会发送真实坐标；没有授权时不会发送任何位置。</p>' +
        '<p class="sub" id="v21LocStatus"></p>' +
        '<div class="actions"><button onclick="closeOverlay()">[ CANCEL ]</button><button class="primary" onclick="window.v21SendLocation()">[ 获取当前位置 ]</button></div>');
    };
    window.v21SendLocation = function () {
      var status = document.getElementById('v21LocStatus');
      if (!navigator.geolocation) { if (status) status.textContent = '当前浏览器不支持定位，未发送位置。'; return; }
      if (status) status.textContent = '正在请求定位…';
      navigator.geolocation.getCurrentPosition(function (pos) {
        var lat = Number(pos.coords.latitude.toFixed(5));
        var lng = Number(pos.coords.longitude.toFixed(5));
        runtime.appendOutgoing({ type: 'location', text: '当前位置', address: lat + ', ' + lng, location: { lat: lat, lng: lng } }).then(function (saved) {
          if (saved && saved.ok !== false) closeOverlay();
          else if (status) status.textContent = '位置未保存，请重试。';
        }).catch(function () { if (status) status.textContent = '位置未保存，请重试。'; });
      }, function () {
        if (status) status.textContent = '未获得定位权限或当前位置不可用，未发送任何内容。';
      }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
    };
    var prevExtraMatrix = window.extraMatrixAction;
    window.extraMatrixAction = function (i) {
      var labels = ['转账', '礼物', '表情包', '语音输入', '赴约', '重玩', '纪念日', '旁白动作', '直播间', '聊天模式', '继续聊天', '群投票', '群接龙', '群通话'];
      if (i === 2) { closeMatrix(); return window.chatStickerMenu(); }
      if (i === 3) { closeMatrix(); return window.b1VoiceInput(); }
      if (i === 4) { closeMatrix(); return window.openRoleDate('chat'); }
      if (i === 9) { closeMatrix(); return window.showChatModeMenu(); }
      if (i === 10) { closeMatrix(); return window.v19GenerateReply(); }
      if (i === 0 || i === 1 || i === 5 || i === 6 || i === 7 || i === 8 || i === 11 || i === 12 || i === 13) {
        return auditUnavailable(labels[i] || '功能', '该入口尚未接入本地正式业务，不会创建或伪造任何内容与成功状态。');
      }
      return prevExtraMatrix ? prevExtraMatrix.apply(this, arguments) : undefined;
    };
    window.matrixAction = function (i) {
      closeMatrix();
      if (i === 0 || i === 1) { window.pickChatPhoto(i === 1); return; }
      if (i === 2) { window.chatFileMenu(); return; }
      if (i === 3) { auditUnavailable('音乐', '聊天内音乐分享尚未接入本地正式业务，不会创建或伪造任何内容与成功状态。'); return; }
      if (i === 4) { if (typeof window.go === 'function') window.go('favorites'); return; }
      if (i === 5) { if (typeof window.b1RecordSheet === 'function') window.b1RecordSheet(); return; }
      if (i === 6) { if (typeof window.b1CallMenu === 'function') window.b1CallMenu(); return; }
      if (i === 7) { window.composeSpecial('location'); return; }
      if (i === 8) { auditUnavailable('名片', '聊天内发送名片尚未接入本地正式业务，不会创建或伪造任何内容与成功状态。'); return; }
      if (i === 9) { window.moneyOverlay(); return; }
      auditUnavailable('聊天工具', '该入口尚未接入本地正式业务，不会创建或伪造任何内容与成功状态。');
    };
    window.b2Location = function () { auditUnavailable('位置', '请通过聊天加号中的位置入口获取真实定位，不会手动伪造坐标。'); };
    window.b2Card = function () { auditUnavailable('名片', '聊天内发送名片尚未接入本地正式业务，不会创建或伪造任何内容与成功状态。'); };
    window.showInnerVoice = function () {
      auditUnavailable('角色心声', '角色心声尚未接入正式生成流程，不会展示或写入演示内容。');
    };
    var copiedToast = function (text) { if (typeof window.toast === 'function') window.toast(text); };
    function copyMessageText(text) {
      text = String(text || '');
      if (!text) { copiedToast('此消息没有可复制文字'); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { copiedToast('已复制'); }).catch(function () { fallbackCopy(text); });
      } else fallbackCopy(text);
    }
    function fallbackCopy(text) {
      try {
        var area = document.createElement('textarea'); area.value = text;
        area.style.position = 'fixed'; area.style.opacity = '0'; document.body.appendChild(area);
        area.select(); document.execCommand('copy'); area.remove(); copiedToast('已复制');
      } catch (_) { copiedToast('复制失败'); }
    }
    function translateFormal(index) {
      var message = currentViewMessage(index);
      if (!message || !message.text) { auditUnavailable('翻译', '这条消息没有可翻译的文字。'); return; }
      if (!runtime || typeof runtime.translateText !== 'function') { auditUnavailable('翻译', '翻译服务尚未接入当前项目。'); return; }
      copiedToast('正在翻译…');
      runtime.translateText(message.text, 'ZH').then(function (result) {
        if (!result || result.ok === false || !result.text) {
          if (result && result.code === 'MISSING_API_KEY') auditUnavailable('翻译服务', '还没有配置可用的 API Key，无法生成译文。原文已保留。');
          else auditUnavailable('翻译服务', '翻译失败，原文未修改，请稍后重试。');
          return;
        }
        if (message.mid && typeof runtime.saveTranslation === 'function') {
          return runtime.saveTranslation(message.mid, result.text, 'ZH').then(function (saved) {
            if (!saved || saved.ok === false) { auditUnavailable('翻译服务', '译文未能保存，原文未修改。'); return; }
            try { runtime.refresh(); } catch (_) {}
            copiedToast('已翻译');
          });
        }
        message.translation = result.text; message.translationHidden = false;
        try { runtime.refresh(); } catch (_) {}
      }).catch(function () { auditUnavailable('翻译服务', '翻译失败，原文未修改，请稍后重试。'); });
    }
    var prevMessageAction = window.messageAction;
    window.messageAction = function (index, action) {
      if (action === 0) {
        var m = currentViewMessage(index);
        if (typeof closeOverlay === 'function') closeOverlay();
        copyMessageText(m && m.text);
        return;
      }
      if (action === 10) {
        if (typeof closeOverlay === 'function') closeOverlay();
        translateFormal(index);
        return;
      }
      return prevMessageAction ? prevMessageAction.apply(this, arguments) : undefined;
    };
    function forwardFormal(index) {
      var m = currentViewMessage(index);
      var st = window.__MAO_V21_R21_STATE__ || {};
      if (!m) return;
      var contacts = runtime && runtime.listContacts ? runtime.listContacts() : { roles: [], groups: [] };
      var targets = (contacts.roles || []).concat(contacts.groups || []).filter(function (c) { return c && String(c.id) !== String(st.activeId || ''); });
      if (!targets.length) { auditUnavailable('转发', '当前没有其他可转发的角色或群聊。'); return; }
      var text = m.text || (m.type === 'voice' ? ('[语音] ' + (m.transcript || '')) : '[消息]');
      var html = '<div class="sysheader"><span>FORWARD</span><span>SELECT</span></div>';
      targets.forEach(function (c, i) {
        html += '<button class="add-option" onclick="window.v21ForwardTo(' + JSON.stringify(String(c.id)).replace(/"/g, '&quot;') + ',' + JSON.stringify(String(c.name || '')).replace(/"/g, '&quot;') + ',' + JSON.stringify(String(text)).replace(/"/g, '&quot;') + ')">' + esc(c.name || '未命名') + '<span class="mono idx">' + String(i + 1).padStart(2, '0') + '</span></button>';
      });
      html += '<div class="actions"><button class="close" onclick="closeOverlay()">[ CANCEL ]</button></div>';
      showOverlay(html);
    }
    window.v21ForwardTo = function (targetId, targetName, text) {
      closeOverlay();
      var entry = { mid: 'mid_fwd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), role: 'user', from: 'me', type: 'text', text: '[转发] ' + String(text || ''), time: Date.now() };
      var done = function () { copiedToast('已转发给 ' + targetName); };
      if (window.ChatHistoryAtomic && typeof window.ChatHistoryAtomic.appendManyIf === 'function') {
        window.ChatHistoryAtomic.appendManyIf(String(targetId), [entry], null, []).then(function (res) {
          if (res && res.ok !== false) done(); else auditUnavailable('转发', '转发未保存，请稍后重试。');
        }).catch(function () { auditUnavailable('转发', '转发未保存，请稍后重试。'); });
        return;
      }
      try {
        var key = 'chat_history_' + String(targetId);
        var list = JSON.parse(localStorage.getItem(key) || '[]');
        if (!Array.isArray(list)) list = [];
        list.push(entry); localStorage.setItem(key, JSON.stringify(list)); done();
      } catch (_) { auditUnavailable('转发', '转发未保存，请稍后重试。'); }
    };
    var prevExtraMessageAction = window.extraMessageAction;
    window.extraMessageAction = function (index, action) {
      if (action === 4) { if (typeof closeOverlay === 'function') closeOverlay(); forwardFormal(index); return; }
      if (action === 5) { auditUnavailable('改写消息', '消息改写尚未接入本地聊天，原消息不会被修改。'); return; }
      if (action === 9) { auditUnavailable('角色心声', '角色心声尚未接入正式生成流程，不会展示或写入演示内容。'); return; }
      return prevExtraMessageAction ? prevExtraMessageAction.apply(this, arguments) : undefined;
    };
  }

  function install() {
    window.newGroup = window.v21OpenGroupCreator;
    if (isR34) {
      window.v21R34OpenChat.__wrapped = true;
      window.openChat = function (id) { return window.v21R34OpenChat(id); };
    }
    if (isR21) installR21();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();