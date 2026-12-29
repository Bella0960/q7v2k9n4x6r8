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
  function r4CanonicalSettings(group) {
    if (!group) return {};
    try {
      if (window.MaoV21Chat && typeof window.MaoV21Chat.groupSettings === 'function') {
        return window.MaoV21Chat.groupSettings(group);
      }
    } catch (_) {}
    var raw = group.settings && typeof group.settings === 'object' ? group.settings : {};
    return Object.assign({
      scheduleEnabled: false, memorySharing: false, spectatorMode: false, allowRoleActions: false,
      allowRoleInvitations: true, allowPrivateMessages: true, autoTalkEnabled: false,
      relationshipDynamicsEnabled: true, followUpEnabled: false, autoTalkTotalRounds: 2,
      sharedHistory: true, secretIdentity: false, chatMode: 'online'
    }, raw);
  }
  function r4MemberMuted(member) {
    try {
      if (window.MaoV21Chat && typeof window.MaoV21Chat.isGroupMemberMuted === 'function') {
        return !!window.MaoV21Chat.isGroupMemberMuted(member);
      }
    } catch (_) {}
    if (!member) return false;
    var active = typeof member.muted === 'boolean' ? member.muted
      : (typeof member.isMuted === 'boolean' ? member.isMuted : !!(member.meta && member.meta.muted));
    if (!active) return false;
    return !(Number(member.mutedUntil) > 0) || Number(member.mutedUntil) > Date.now();
  }
  function r4MemberAdmin(member) {
    try {
      if (window.MaoV21Chat && typeof window.MaoV21Chat.isGroupMemberAdmin === 'function') {
        return !!window.MaoV21Chat.isGroupMemberAdmin(member);
      }
    } catch (_) {}
    if (!member) return false;
    if (typeof member.isAdmin === 'boolean') return member.isAdmin;
    return member.memberRole === 'admin' || !!(member.meta && member.meta.admin === true);
  }
  function r4MemberSecret(group, member) {
    try {
      if (window.MaoV21Chat && typeof window.MaoV21Chat.isGroupMemberSecret === 'function') {
        return !!window.MaoV21Chat.isGroupMemberSecret(group, member);
      }
    } catch (_) {}
    return !!(member && (member.secretIdentity === true || (member.meta && member.meta.secretIdentity === true)));
  }
  function r4MemberAlias(group, member) {
    try {
      if (window.MaoV21Chat && typeof window.MaoV21Chat.groupMemberAlias === 'function') {
        return window.MaoV21Chat.groupMemberAlias(group, member);
      }
    } catch (_) {}
    return '成员';
  }
  function r4MemberRaw(group, roleIdValue) {
    var raw = Array.isArray(group && group.members) ? group.members : [];
    return raw.find(function (m) { return m && String(m.id || m.roleId) === String(roleIdValue); }) || null;
  }
  function r4MirrorLegacyGroupSettings(id, group) {
    var settings = r4CanonicalSettings(group);
    var saved = readJSON('v21_group_settings_' + String(id), {});
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
    saved.syncPrivateMemory = settings.memorySharing === true;
    saved.spectatorMode = settings.spectatorMode === true;
    saved.roleManage = settings.allowRoleActions === true;
    saved.allowInvite = settings.allowRoleInvitations !== false;
    saved.allowRolePrivate = settings.allowPrivateMessages !== false;
    saved.roleAutoReply = settings.autoTalkEnabled === true;
    saved.dynamicRelation = settings.relationshipDynamicsEnabled !== false;
    saved.groupFollowUp = settings.followUpEnabled === true;
    saved.secretIdentity = settings.secretIdentity === true;
    saved.sharedHistory = settings.sharedHistory !== false;
    saved.chatMode = settings.chatMode === 'offline' ? '线下' : '线上';
    var total = Number(settings.autoTalkTotalRounds);
    if (!isFinite(total)) total = 2;
    total = Math.max(0, Math.min(3, Math.round(total)));
    saved.maxAutoTurns = total <= 0 ? '关闭' : total + ' 轮';
    writeJSON('v21_group_settings_' + String(id), saved);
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
  function chatAliases(roleId) {
    var raw = readJSON('chat_alias_' + String(roleId), {});
    var data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var roleAlias = Object.prototype.hasOwnProperty.call(data, 'roleAlias') ? data.roleAlias : data.otherAlias;
    return {
      myAlias: typeof data.myAlias === 'string' ? data.myAlias.trim() : '',
      roleAlias: typeof roleAlias === 'string' ? roleAlias.trim() : ''
    };
  }
  function selfIdentity(roleId) {
    var p = selfProfile();
    var myAlias = chatAliases(roleId).myAlias;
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
    // 第五轮 P0-04：正式数据模型里 group.members 只保存 AI 角色（运行时据此自动生成），
    // 本人以统一成员视图加入：计入总数、展示本人头像昵称与群主身份，但绝不写回 AI 成员数组。
    var rawOwner = group && (group.ownerId != null ? group.ownerId : group.owner);
    var ownerId = '';
    if (rawOwner != null && ['me', 'user', 'self', ''].indexOf(String(rawOwner)) < 0) ownerId = String(rawOwner);
    if (!ownerId) {
      var legacyOwner = raw.filter(function (m) {
        return m && typeof m === 'object' && (m.role === 'owner' || m.memberRole === 'owner');
      })[0];
      if (legacyOwner) ownerId = String(legacyOwner.id || legacyOwner.roleId || '');
    }
    var roleItems = raw.map(function (member) {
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
    }).filter(function (item) { return item.id && item.id !== 'user' && item.id !== 'me'; }).map(function (item, index, list) {
      item.secret = r4MemberSecret(group, item.raw);
      item.alias = '成员 ' + String(index + 1).padStart(2, '0');
      item.displayName = item.secret ? item.alias : item.name;
      item.owner = !!ownerId && item.id === ownerId;
      item.admin = item.owner ? false : r4MemberAdmin(item.raw);
      item.muted = r4MemberMuted(item.raw);
      item.isSelf = false;
      item.roleLabel = item.owner ? '群主' : item.admin ? '管理员' : '成员';
      item.role = item.owner ? 'owner' : item.admin ? 'admin' : 'member';
      return item;
    });
    var p = selfProfile();
    var selfName = String(p.nickname || p.name || '').trim() || '我';
    var selfHandle = String(p.wechatId || p.account || '').trim();
    var selfIsOwner = !ownerId; // 默认创建者/历史未记录群主均归本人；已明确转让则按 ownerId
    var selfItem = {
      id: 'me', name: selfName, displayName: selfName,
      handle: selfHandle ? '@' + selfHandle.replace(/^@/, '') : '',
      avatar: safeAvatar(p.avatar || p.avatarUrl || p.portrait),
      missing: false, raw: { id: 'me', name: selfName, role: selfIsOwner ? 'owner' : 'member' },
      secret: false, alias: '我', owner: selfIsOwner, admin: false, muted: false,
      isSelf: true, roleLabel: selfIsOwner ? '群主' : '成员', role: selfIsOwner ? 'owner' : 'member'
    };
    return [selfItem].concat(roleItems);
  }
  function groupAiMemberCount(group) {
    return groupDisplayMembers(group).filter(function (m) { return !m.isSelf; }).length;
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
    try { if (window.MaoV21Chat.refresh) window.MaoV21Chat.refresh(); } catch (_) {}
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
        '<span class="v21-group-pick-name serif" style="display:block;font-family:var(--serif,\'Songti SC\',\'STSong\',\'Noto Serif SC\',\'SimSun\',serif);font-size:13px;font-weight:400;letter-spacing:1px;line-height:1.45;color:var(--ink,#111)">' + esc(name) + '</span>' +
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
  window.v21R34OpenChat = function (id, mid) {
    var meta = (window.__MAO_V21_META__ || {})[id] || {};
    var query = new URLSearchParams({ chat: String(id), name: meta.name || id, type: meta.type || 'role' });
    if(mid!=null&&mid!=='')query.set('mid',String(mid));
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
      id: String(active.id), name: name, type: kind === 'video' ? 'video' : 'voice',
      callId: (options && options.callId) || ('call_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8))
    });
    if (options && options.incoming) params.set('mode', 'incoming');
    if (options && options.accepted) params.set('accepted', '1');
    if (options && options.userInitiated && !options.incoming && !options.accepted) params.set('origin', 'user');
    closeMatrix(); closeOverlay();
    location.href = '../call/' + (kind === 'video' ? 'video-call.html' : 'voice-call.html') + '?' + params.toString();
  };

  /* ---------------- R21 正式路由与页面 ---------------- */
  function installR21() {
    var runtime = window.MaoV21Chat;
    if (!runtime) return;
    // 第四轮：红包/转账领取状态写回正式聊天历史（r21 原稿 openPacket 仅改内存视图）
    if (typeof window.openPacket === 'function' && !window.openPacket.__r4Persist) {
      var r4OrigOpenPacket = window.openPacket;
      window.openPacket = function (i) {
        var persistMid = '';
        try {
          var st = window.__MAO_V21_R21_STATE__;
          var m = st && st.messages && st.messages[st.contact] && st.messages[st.contact][i];
          if (m && m.mid && (m.type === 'packet' || m.type === 'transfer') && m.from === 'them' && !m.opened && !m.opening) persistMid = m.mid;
        } catch (_) {}
        if (persistMid && m.paymentId) {
          m.opening = true;
          return runtime.receivePayment(persistMid).catch(function () { return false; }).then(function (ok) {
            delete m.opening;
            if (!ok) toast('收款状态未确认，请核对钱包后重试');
          });
        }
        var ret = r4OrigOpenPacket.apply(this, arguments);
        if (persistMid) {
          try { Promise.resolve(runtime.markPacketOpened(persistMid)).catch(function () {}); } catch (_) {}
        }
        return ret;
      };
      window.openPacket.__r4Persist = true;
    }
    var RETURN_KEY = 'v21_chat_return_state';
    var restoredStateId = '';
    function chatReturnAccount() { return String((window.__MAO_ACCOUNT_SCOPE__ || {}).accountId || ''); }
    function chatReturnOwner(active) { return JSON.stringify([chatReturnAccount(),active.type,String(active.id)]); }
    // Persist every draft synchronously. A keystroke does not move chat history;
    // reuse the screen geometry until a scroll, render or viewport change.
    // Explicit saves still take a fresh anchor for navigation.
    var draftGeometry=null, draftStreamChanges=null;
    function invalidateDraftGeometry(){draftGeometry=null;}
    function saveChatReturnState(draftOnly) {
      var active = activeConversation(); if (!active) return;
      var input = document.getElementById('messageInput');
      var stream = document.getElementById('chatStream');
      try {
        var owner=chatReturnOwner(active), scroll=stream?stream.scrollTop:0;
        // A programmatic scroll or DOM change can precede its observer event.
        // Never reuse the previous anchor at a different position.
        if(draftStreamChanges&&draftStreamChanges.takeRecords().length)invalidateDraftGeometry();
        // A split view or IME resize can rewrap every row before ResizeObserver
        // fires. Validate the live viewport, including fractional CSS pixels.
        var bounds=stream && stream.getBoundingClientRect();
        var geo=draftOnly===true && bounds && draftGeometry &&
          draftGeometry.owner===owner && draftGeometry.stream===stream &&
          draftGeometry.scroll===scroll && draftGeometry.width===bounds.width &&
          draftGeometry.height===bounds.height ? draftGeometry : null;
        if(!geo) {
          geo={owner:owner,stream:stream,scroll:scroll,width:bounds?.width,height:bounds?.height,
            anchor:window.currentChatHistoryAnchor?.()||null};
          draftGeometry=geo;
        }
        sessionStorage.setItem(RETURN_KEY, JSON.stringify({
          id:String(active.id), name:active.name, type:active.type, account:chatReturnAccount(),
          draft:input ? input.value : '',
          scroll:geo.scroll, anchor:geo.anchor
        }));
      } catch (_) {}
    }
    function restoreChatReturnState() {
      var active = activeConversation(); if (!active) return;
      var owner=chatReturnOwner(active);
      if(restoredStateId===owner)return;
      var raw=null,stored=null;
      try { stored=sessionStorage.getItem(RETURN_KEY);raw=JSON.parse(stored||'null'); } catch (_) {}
      if (!raw || String(raw.id)!==String(active.id) ||
          (raw.type!=null&&raw.type!==active.type) ||
          (raw.account!=null&&raw.account!==chatReturnAccount())) return;
      var range=window.chatLoadedRange?.();
      // The 28-row bootstrap does not contain persisted MIDs. Restore only
      // after the bound runtime has provided the complete indexed views.
      if(raw.anchor?.mid&&(!range||!range.list?.some(function(view){return view?.mid!=null;})))return;
      restoredStateId=owner;
      var input=document.getElementById('messageInput');
      if(input&&!input.value&&raw.draft)input.value=raw.draft;
      setTimeout(function () {
        var current=activeConversation(),st=window.__MAO_V21_R21_STATE__;
        if(!current||chatReturnOwner(current)!==owner||st?.page!=='chat')return;
        var restored=raw.anchor?.mid&&window.scrollToHistoryMid?.(raw.anchor.mid,raw.anchor.offset);
        if(!restored&&typeof raw.scroll==='number'&&raw.scroll>0)window.restoreChatHistoryScroll?.(raw.scroll);
        try { if(sessionStorage.getItem(RETURN_KEY)===stored)sessionStorage.removeItem(RETURN_KEY); } catch (_) {}
      },120);
    }
    window.v21SaveChatReturnState=saveChatReturnState;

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
    window.__MAO_CHAT_NAME_ACTION__ = function ($event) {
      if ($event && typeof $event.preventDefault === 'function') $event.preventDefault();
      // 第五轮 P0-01：恢复 R21 原稿的角色名称选择菜单，不直接跳转赴约。
      if (typeof window.showChatModeMenu === 'function') window.showChatModeMenu();
    };
    window.v21SelectOnlineChat = function () {
      // 线上聊天是当前已打开的正式会话：保留角色身份、历史、背景、草稿与滚动位置。
      if (typeof closeOverlay === 'function') closeOverlay();
      var active = activeConversation();
      if (active && active.type === 'role') {
        try { window.__MAO_V21_ONLINE_MODE__ = { id: String(active.id), at: Date.now() }; } catch (_) {}
      }
      return true;
    };

    // Direct formal startCall replaces legacy call-ui/call.html.
    window.startCall = function (kind) {
      if (kind !== 'voice' && kind !== 'video') {
        try {
          var activeForCall = activeConversation();
          if (activeForCall && activeForCall.type === 'role') {
            var rawCall = readJSON(settingStorageKey(activeForCall.id), {}) || {};
            if (rawCall.callMode === '视频通话') kind = 'video';
            else if (rawCall.callMode === '语音通话') kind = 'voice';
            else if (window.PhoneCallSettings && typeof window.PhoneCallSettings.defaultKind === 'function') kind = window.PhoneCallSettings.defaultKind();
          }
        } catch (_) {}
      }
      if (kind !== 'video') kind = 'voice';
      window.v21StartCall(kind, { userInitiated: true });
    };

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
        var avatarStatus = typeof window.chatAvatarStatus === 'function' ? window.chatAvatarStatus() : '[ OFF ]';
        showOverlay('<div id="chatModeSheet"><div class="sysheader"><span>CHAT MODE</span><span>SELECT</span></div>' +
          '<p class="mode-caption">' + esc(active.name) + '</p>' +
          '<button class="setting-row" data-chat-mode="online" onclick="window.v21SelectOnlineChat()"><span>01 线上聊天</span><span class="value">[ ON ]</span></button>' +
          '<button class="setting-row" data-chat-mode="offline" onclick="closeOverlay();window.openRoleDate(\'chat\')"><span>02 线下 · 赴约</span><span class="value">[ SELECT ]</span></button>' +
          '<button class="setting-row" data-chat-mode="profile" onclick="closeOverlay();window.viewProfile(\'' + esc(active.name).replace(/'/g, '\\\'') + '\')"><span>03 角色档案</span><span class="value">[ VIEW ]</span></button>' +
          '<button class="setting-row" data-chat-mode="avatar" onclick="closeOverlay();if(typeof window.showChatAvatarSettings===\'function\')window.showChatAvatarSettings()"><span>04 聊天头像</span><span class="value">' + esc(avatarStatus) + '</span></button>' +
          '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button></div>');
      }
    };

    // Display preference only: never use this value as a role lookup or route key.
    function profileDisplayId(role) {
      var id = String(role.id || '');
      var n = 2166136261;
      for (var i = 0; i < id.length; i++) n = Math.imul(n ^ id.charCodeAt(i), 16777619);
      return String(role.wechatId || role.account || ('R-' + (n >>> 0).toString(36).toUpperCase().padStart(7,'0')));
    }
    function bindRoleDisplayId(role) {
      var opener = document.getElementById('r21RoleDisplayId');
      var form = document.getElementById('r21RoleDisplayIdForm');
      if (!opener || !form || !role.id) return;
      var key = 'v21_role_profile_display_id:' + String(role.id);
      var owner = window.__MAO_ACCOUNT_SCOPE__;
      var declared = document.querySelector('meta[name="mao-account-id"]')?.content;
      function ready() { return window.__MAO_ACCOUNT_SCOPE__ === owner && (!declared || (owner?.ready && owner.accountId === declared)); }
      var saved = '';
      try { if (ready()) saved = localStorage.getItem(key) || ''; } catch (_) {}
      var input = form.elements.displayId;
      var msg = form.querySelector('[role=status]');
      function showValue() { opener.textContent = 'ID ' + (saved || profileDisplayId(role)); }
      function closeEditor() { form.hidden = true; opener.setAttribute('aria-expanded','false'); opener.focus(); }
      function write(value) {
        if (!ready()) { msg.textContent = '账号已切换，请重新打开角色档案。'; return; }
        try {
          if (value) localStorage.setItem(key, value); else localStorage.removeItem(key);
          saved = value; showValue(); closeEditor();
        } catch (_) { msg.textContent = '未能保存，请重试。'; }
      }
      showValue();
      opener.onclick = function () {
        if (!form.hidden) { closeEditor(); return; }
        form.hidden = false; opener.setAttribute('aria-expanded','true'); input.value = saved; msg.textContent = ''; input.focus();
      };
      form.onsubmit = function (e) {
        e.preventDefault();
        var value = input.value.trim();
        if (!value || value.length > 18 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) { msg.textContent = '请输入 1–18 个可见字符。'; return; }
        write(value);
      };
      form.querySelector('[data-id-cancel]').onclick = closeEditor;
      form.querySelector('[data-id-reset]').onclick = function () { write(''); };
    }

    // Formal profile sheet for role / self, replacing sample members data.
    window.viewProfile = function (name) {
      var active = activeConversation();
      var activeRole = active && active.type === 'role' ? active.entity : null;
      var role = (activeRole && String(active.name) === String(name) ? activeRole : roleByName(name)) || activeRole;
      var isSelf = !role || String(name) === profileName() || String(name) === '';
      if (isSelf) {
        var p = profileRaw();
        showOverlay('<div class="sysheader"><span>PROFILE</span><span>LOCAL ACCOUNT</span></div>' +
          '<div class="profile-sheet"><span class="photo small-avatar photo-gray"' + photoStyle(p.avatarAvatar || p.avatar || p.avatarUrl) + '></span>' +
          '<div><div class="serif" style="font-size:22px;letter-spacing:2px;margin-bottom:6px">' + esc(profileName()) + '</div>' +
          '<span class="mono muted">' + esc(p.wechatId || p.account || '本地账号') + '</span></div></div>' +
          '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">' + esc(p.sign || p.signature || p.signatureText || '尚未设置个性签名。') + '</p>' +
          '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button></div>');
        var ownSheet = document.querySelector('#overlayContent .profile-sheet');
        if (ownSheet) ownSheet.setAttribute('data-identity', 'self');
        return;
      }
      var persona = String(role.persona || role.description || role.signature || '').trim();
      showOverlay('<div class="sysheader"><span>PROFILE</span><span>ROLE</span></div>' +
        '<div class="profile-sheet"><span class="photo small-avatar photo-gray"' + photoStyle(role.avatar || role.avatarUrl || role.portrait) + '></span>' +
        '<div><div class="serif" style="font-size:22px;letter-spacing:2px;margin-bottom:6px">' + esc(roleName(role)) + '</div>' +
        '<button type="button" id="r21RoleDisplayId" class="mono muted" aria-label="修改显示 ID" aria-expanded="false" aria-controls="r21RoleDisplayIdForm">ID ' + esc(profileDisplayId(role)) + '</button></div></div>' +
        '<form id="r21RoleDisplayIdForm" hidden><input name="displayId" maxlength="18" aria-label="自定义显示 ID" placeholder="自定义显示 ID" autocomplete="off">' +
        '<div class="actions"><button type="button" data-id-cancel>[ 取消 ]</button><button type="button" data-id-reset>[ 恢复默认 ]</button><button type="submit">[ 保存 ]</button></div><span role="status" aria-live="polite"></span></form>' +
        '<p class="quote r21-role-profile-intro" tabindex="0" aria-label="角色简介" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">' + esc(persona || '尚未填写人设简介。') + '</p>' +
        '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button>' +
        (active && active.type === 'role' && String(active.id) === String(role.id) ? '<button class="primary" onclick="closeOverlay();window.openRoleDate(\'chat\')">[ 赴约 ]</button>' : '') +
        '</div>');
      bindRoleDisplayId(role);
    };

    // Keep drawer state only while rebuilding this mounted settings page for the same conversation.
    // Numbered headings belong to the signed templates and do not depend on labels or saved values.
    var settingsPageOwner = new WeakMap();
    function settingsOwnerKey(type, id) { return type + ':' + String(id); }
    function hasVisibleSettingsOwner(page, owner) {
      // changeRoute calls the renderer before activating a newly opened page.
      // An inactive page is a real re-entry and retains signed defaults.
      return !!page && !page.inert && page.classList.contains('active') && settingsPageOwner.get(page) === owner;
    }
    function settingsFolderKey(folder) {
      var number = folder.querySelector(':scope > .folder-head > .folder-title > small:first-child');
      return number ? number.textContent.trim() : '';
    }
    function snapshotSettingsDrawers(page, type, id) {
      var owner = settingsOwnerKey(type, id);
      if (!hasVisibleSettingsOwner(page, owner)) return { owner: owner };
      var folds = new Map();
      page.querySelectorAll('.folder').forEach(function (folder) {
        var key = settingsFolderKey(folder);
        if (key) folds.set(key, folder.classList.contains('open'));
      });
      var scroll = page.querySelector('.scroll');
      return { owner: owner, folds: folds, top: scroll ? scroll.scrollTop : 0 };
    }
    function restoreSettingsDrawers(page, prior) {
      settingsPageOwner.set(page, prior.owner);
      if (!prior.folds) return;
      page.querySelectorAll('.folder').forEach(function (folder) {
        var key = settingsFolderKey(folder);
        if (prior.folds.has(key)) folder.classList.toggle('open', prior.folds.get(key));
        if (typeof window.syncDrawer === 'function') window.syncDrawer(folder);
      });
      var scroll = page.querySelector('.scroll');
      if (scroll) scroll.scrollTop = prior.top;
    }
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
      var active = activeConversation();
      if (active && active.type === 'role' && hasVisibleSettingsOwner(document.getElementById('p-chatSettings'), settingsOwnerKey('role', active.id)))
      document.querySelectorAll('#p-chatSettings .folder.open > .folder-head > .folder-title').forEach(function (el) { openFolders.push(el.textContent); });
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
      var active = activeConversation(); if (!active || active.type !== 'role') return;
      var roleId = String(active.id);
      var bindings = window.RoleWorldbookBindings;
      var scope = window.__MAO_ACCOUNT_SCOPE__;
      function readBooks() {
        try {
          var r = window.PhoneStorage.result.getWorldbooks();
          if (!r.ok && r.error && r.error.code === 'NOT_FOUND') return [];
          if (!r.ok || !Array.isArray(r.value)) return null;
          var seen = new Set();
          return r.value.filter(function (book) {
            if (!book || book.id == null || !String(book.id).trim() || seen.has(String(book.id))) return false;
            seen.add(String(book.id));
            return true;
          });
        } catch (_) { return null; }
      }
      var books = readBooks();
      var mounted = bindings && bindings.read(roleId);
      var ready = books && mounted && mounted.ok && mounted.role;
      var rows = !ready ? '<p class="sub">暂时无法读取挂载记录，请关闭后重试。</p>' :
        !books.length ? '<p class="sub">还没有世界书。可到世界书中添加。</p>' :
        books.map(function (book, index) {
          var on = mounted.ids.includes(String(book.id));
          var label = String(book.name || book.title || '未命名世界书');
          return '<button type="button" class="setting-row" data-i="' + String(index + 1).padStart(2, '0') +
            '" data-worldbook-index="' + index + '" aria-pressed="' + on + '"><span>' +
            esc(label + (book.enabled === false ? '（已停用）' : '')) + '</span><span class="value">' +
            (on ? '[ ✓ ]' : '[ ]') + '</span></button>';
        }).join('');
      showOverlay('<div id="v21WorldbookPicker"><div class="sysheader"><span>WORLD BOOK</span><span>ROLE</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:15px">挂载世界书</p>' +
        '<div style="max-height:42vh;overflow:auto">' + rows + '</div><p class="sub" role="status"></p>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CLOSE ]</button>' +
        '<button type="button" class="primary" data-open-worldbook>[ 打开世界书 ]</button></div></div>');
      var picker = document.getElementById('v21WorldbookPicker');
      function usable() {
        var current = activeConversation();
        return picker && picker.closest('#overlay.active') && current && current.type === 'role' &&
          String(current.id) === roleId && window.__MAO_ACCOUNT_SCOPE__ === scope;
      }
      picker.querySelector('[data-open-worldbook]').onclick = function () {
        if (usable()) location.href = '../../worldbook/worldbook/worldbook.html?id=' + encodeURIComponent(roleId);
      };
      if (!ready) return;
      function updateRows(ids) {
        picker.querySelectorAll('[data-worldbook-index]').forEach(function (button) {
          var on = ids.includes(String(books[Number(button.dataset.worldbookIndex)].id));
          button.setAttribute('aria-pressed', String(on));
          button.querySelector('.value').textContent = on ? '[ ✓ ]' : '[ ]';
        });
      }
      picker.addEventListener('click', function (e) {
        var row = e.target.closest('[data-worldbook-index]');
        if (!row || !picker.contains(row) || !usable()) return;
        var state = bindings.read(roleId), fresh = readBooks();
        var status = picker.querySelector('[role=status]');
        var id = String(books[Number(row.dataset.worldbookIndex)].id);
        if (!state.ok || !state.role || !fresh || !fresh.some(function (book) { return String(book.id) === id; })) {
          status.textContent = '世界书或挂载记录已变化，未保存。请关闭后重试。';
          return;
        }
        var on = state.ids.includes(id);
        if (on !== (row.getAttribute('aria-pressed') === 'true')) {
          updateRows(state.ids);
          status.textContent = '挂载记录已更新，请核对后再勾选。';
          return;
        }
        var saved = bindings.save(roleId, on ? state.ids.filter(function (x) { return x !== id; }) : state.ids.concat(id), {requireRole:true});
        if (!saved.ok) {
          status.textContent = '未能保存挂载，请稍后重试。';
          return;
        }
        updateRows(saved.ids);
        status.textContent = '';
      });
    };

/* ---------- 第四轮：单聊对话设置完整恢复（R21 原稿 00 设置目录 › 01—07） ----------
     * 原稿来源：chat/v21/r21.html 第 297 行 create('chatSettings') 与 V19-R21(2).html。
     * 全部 01—07 板块、每板块全部子项、顺序、名称、默认值与原稿逐项一致；
     * 每项持久化到 v21_chat_settings_<roleId>（沿用既有存储键，不新建重复存储）。 */
    function rerenderChatSettings() {
      var openFolders = [];
      var active = activeConversation();
      if (active && active.type === 'role' && hasVisibleSettingsOwner(document.getElementById('p-chatSettings'), settingsOwnerKey('role', active.id)))
      document.querySelectorAll('#p-chatSettings .folder.open > .folder-head > .folder-title').forEach(function (el) { openFolders.push(el.textContent); });
      window.v21RenderChatSettings();
      document.querySelectorAll('#p-chatSettings .folder').forEach(function (folder) {
        var title = folder.querySelector('.folder-title');
        if (title && openFolders.indexOf(title.textContent) >= 0) folder.classList.add('open');
        try { if (typeof window.syncDrawer === 'function') window.syncDrawer(folder); } catch (_) {}
      });
    }
    function r4SettingsRaw(id) {
      var s = readJSON(settingStorageKey(id), {});
      s = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
      if (window.MaoChatTimeSettings) s.timeAwareness = window.MaoChatTimeSettings.read(id).label;
      if (typeof s.proactive !== 'boolean') s.proactive = localStorage.getItem('chat_proactive_contact_' + id) === 'true';
      if (typeof s.autoCall !== 'boolean') s.autoCall = localStorage.getItem('chat_auto_call_' + id) === 'true';
      if (typeof s.followUp !== 'boolean') s.followUp = localStorage.getItem('chat_followup_enabled_' + id) === 'true';
      if (typeof s.roleAutoInteract !== 'boolean') s.roleAutoInteract = localStorage.getItem('chat_auto_interact_' + id) === 'true';
      return s;
    }
    function r4Bool(raw, key, def) { return raw[key] === undefined ? !!def : !!raw[key]; }
    var R4_DISPLAY = {
      contextCount: function (v) { return String(v).replace(' 条', ''); },
      bubbleMode: function (v) { return ({ '自动': 'AUTO', '单条': 'SINGLE', '连续多条': 'MULTI' })[v] || v; },
      timeAwareness: function (v) { return ({ '真实时间': 'REAL', '关闭': 'OFF', '虚拟时间': 'VIRTUAL' })[v] || v; },
      soundMode: function (v) { return ({ '跟随全局默认': 'DEFAULT', '静音': 'MUTE' })[v] || v; }
    };
    function r4Choice(raw, key, def) {
      var v = raw[key] === undefined ? def : raw[key];
      var f = R4_DISPLAY[key];
      return '[ ' + (f ? f(v) : v) + ' ]';
    }
    function r4ApplyChatSettingSideEffects(id, key, value) {
      // 正式 runtime 消费链路：v21_chat_settings_<roleId> 同步写入既有正式业务键/权限。
      try {
        var rid = String(id);
        if (key === 'contextCount') {
          var n = parseInt(String(value).replace(/\D+/g, ''), 10);
          if ([10, 20, 30, 50].indexOf(n) >= 0) localStorage.setItem('chat_memory_limit_' + rid, String(n));
        } else if (key === 'memorySummary') {
          localStorage.setItem('chat_memory_summary_' + rid, String(value));
        } else if (key === 'proactive') {
          localStorage.setItem('chat_proactive_contact_' + rid, value ? 'true' : 'false');
        } else if (key === 'contactInterval') {
          var h = parseInt(String(value), 10);
          if ([24, 48, 72].indexOf(h) >= 0) localStorage.setItem('chat_proactive_interval_' + rid, String(h));
        } else if (key === 'followUp') {
          localStorage.setItem('chat_followup_enabled_' + rid, value ? 'true' : 'false');
          if (!value) { try { localStorage.removeItem('chat_followup_state_private_' + rid); } catch (_) {} }
        } else if (key === 'autoPost') {
          localStorage.setItem('chat_auto_moment_' + rid, JSON.stringify(!!value));
        } else if (key === 'autoCommentMoments') {
          localStorage.setItem('chat_auto_comment_' + rid, JSON.stringify(!!value));
        } else if (key === 'roleAutoInteract') {
          localStorage.setItem('chat_auto_interact_' + rid, JSON.stringify(!!value));
        } else if (key === 'autoCall') {
          localStorage.setItem('chat_auto_call_' + rid, JSON.stringify(!!value));
        } else if (key === 'autoChat') {
          localStorage.setItem('chat_auto_chat_' + rid, JSON.stringify(!!value));
        } else if (key === 'callMode') {
          localStorage.setItem('chat_call_mode_' + rid, String(value));
        } else if (key === 'soundMode') {
          localStorage.setItem('chat_sound_mode_' + rid, String(value));
        } else if (key === 'walletRead' && window.PhoneContext &&
                   typeof window.PhoneContext.setWalletContextPermission === 'function') {
          window.PhoneContext.setWalletContextPermission(rid, !!value);
        }
      } catch (_) {}
    }
    function r4EmitChange(id, key, value) {
      r4ApplyChatSettingSideEffects(id, key, value);
      try { if (runtime.refresh) runtime.refresh(); } catch (_) {}
      try { window.dispatchEvent(new CustomEvent('mao:chat-setting-change', { detail: { id: id, key: key, value: value } })); } catch (_) {}
    }
    function syncSnowRow(page, id, value) {
      var row = document.querySelector(page + ' .setting-row[onclick*="textSnow"]');
      if (row) {
        row.querySelector('.value').textContent = value ? '[ 开 ]' : '[ 关 ]';
        row.setAttribute('aria-pressed', String(value));
      }
      window.dispatchEvent(new CustomEvent('mao:chat-setting-change', { detail: { id: id, key: 'textSnow', value: value } }));
    }
    window.v21R4Toggle = function (id, key, def) {
      if (key === 'roleThoughtDisplay' || key === 'autoCall' || key === 'followUp' || key === 'roleAutoInteract') { var owner=activeConversation(); if (!owner || owner.type !== 'role' || String(owner.id) !== String(id)) return; }
      var saved = r4SettingsRaw(id);
      saved[key] = !r4Bool(saved, key, def);
      if (!writeJSON(settingStorageKey(id), saved)) { toast('设置保存失败'); return; }
      if (key === 'textSnow') return syncSnowRow('#p-chatSettings', id, saved[key]);
      rerenderChatSettings();
      r4EmitChange(id, key, saved[key]);
    };
    window.v21R4Pick = function (id, key, title, options) {
      var saved = r4SettingsRaw(id);
      if(key==='replyTiming' && !currentRoleSettingOwner(id))return;
      var current = saved[key] || (key==='replyTiming'?'每条回复':undefined);
      var html = '<div class="sysheader"><span>CHAT SETTING</span><span>SELECT</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:15px">' + esc(title) + '</p>';
      (options || []).forEach(function (option, i) {
        var on = current !== undefined && String(current) === String(option);
        html += '<button type="button" class="setting-row" data-i="' + String(i + 1).padStart(2, '0') + '" onclick="window.v21R4Set(\'' + esc(id) + '\',\'' + key + '\',\'' + String(option).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\')">' +
          '<span>' + esc(option) + '</span><span class="value">' + (on ? '[ ✓ ]' : '[ ]') + '</span></button>';
      });
      html += '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button>';
      showOverlay(html);
    };
    function currentRoleSettingOwner(id) {
      var active=activeConversation();
      return active && active.type==='role' && String(active.id)===String(id);
    }
    function saveTimeChoice(id,mode,text) {
      if (!currentRoleSettingOwner(id)) { closeOverlay(); return; }
      var time=window.MaoChatTimeSettings;
      if (!time || !time.save(id,mode,text)) { toast('时间感知设置保存失败，请检查输入'); return; }
      closeOverlay();
      // Only the next AI request uses this setting; leave the existing chat DOM untouched.
      var row=Array.from(document.querySelectorAll('#p-chatSettings .setting-row')).find(function (item) {
        return item.firstElementChild && item.firstElementChild.textContent==='时间感知';
      });
      if (row && row.querySelector('.value')) {
        row.querySelector('.value').textContent=r4Choice({timeAwareness:time.read(id).label},'timeAwareness','真实时间');
      } else rerenderChatSettings();
      window.dispatchEvent(new CustomEvent('mao:chat-setting-change',{detail:{id:String(id),key:'timeAwareness',value:time.read(id).label}}));
    }
    function openVirtualTime(id) {
      if (!currentRoleSettingOwner(id) || !window.MaoChatTimeSettings) return;
      var value=window.MaoChatTimeSettings.read(id).virtualTimeStr;
      showOverlay('<div class="sysheader"><span>CHAT SETTING</span><span>TIME</span></div>'+
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:15px">虚拟时间</p>'+
        '<label class="archive-field">时间与场景<textarea id="r21VirtualTime" rows="3" maxlength="60" placeholder="例如：深秋的傍晚，下着小雨">'+esc(value)+'</textarea></label>'+
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>'+
        '<button type="button" class="primary" id="r21VirtualTimeSave">[ SAVE ]</button></div>',true);
      var save=document.getElementById('r21VirtualTimeSave');
      if(save) save.addEventListener('click',function(){
        var input=document.getElementById('r21VirtualTime');
        var value=input?input.value.trim():'';
        if(!value||value.length>60){toast('请填写60字以内的虚拟时间描述');return;}
        saveTimeChoice(id,'virtual',value);
      });
    }
    // These two settings are consumed when building the next model request.
    // Neither changes the currently rendered history or the active chat layout.
    // Update the existing setting row and keep its drawer, focus and scroll state.
    function saveRolePromptLimit(id, key, value) {
      if (!currentRoleSettingOwner(id)) { closeOverlay(); return; }
      var choices = key === 'contextCount' ? ['10 条','20 条','30 条','50 条'] :
        ['最近 30 条记录','最近 100 条记录','全部记录'];
      if (choices.indexOf(value) === -1) return;
      var saved = r4SettingsRaw(id);
      saved[key] = value;
      if (!writeJSON(settingStorageKey(id), saved)) { toast('设置保存失败'); return; }
      r4ApplyChatSettingSideEffects(id, key, value);
      closeOverlay();
      var label = key === 'contextCount' ? '上下文条数' : '记忆总结';
      var row = Array.from(document.querySelectorAll('#p-chatSettings .setting-row')).find(function (item) {
        return item.firstElementChild && item.firstElementChild.textContent === label;
      });
      if (row && row.querySelector('.value')) {
        row.querySelector('.value').textContent = r4Choice(saved, key, choices[0]);
      } else rerenderChatSettings();
      try { window.dispatchEvent(new CustomEvent('mao:chat-setting-change', {detail:{id:id,key:key,value:value}})); } catch (_) {}
    }
    window.v21R4Set = function (id, key, value) {
      if (key === 'contextCount' || key === 'memorySummary') return saveRolePromptLimit(id, key, value);
      if(key==='replyTiming'){
        if(!currentRoleSettingOwner(id) || ['手动续写','每条回复','累计 2 条','累计 3 条','累计 4 条','累计 5 条'].indexOf(value)<0)return;
        var raw=r4SettingsRaw(id);raw.replyTiming=value;
        if(!writeJSON(settingStorageKey(id),raw)){toast('设置保存失败');return;}
        closeOverlay();rerenderChatSettings();r4EmitChange(id,key,value);return;
      }
      if(key==='timeAwareness'){
        if(!currentRoleSettingOwner(id) || !window.MaoChatTimeSettings) return;
        var config=window.MaoChatTimeSettings.read(id);
        var mode=window.MaoChatTimeSettings.modeFor(value);
        if(mode==='virtual') return openVirtualTime(id);
        if(mode) return saveTimeChoice(id,mode,config.virtualTimeStr);
        return;
      }
      var saved = r4SettingsRaw(id);
      saved[key] = value;
      writeJSON(settingStorageKey(id), saved);
      closeOverlay();
      rerenderChatSettings();
      r4EmitChange(id, key, value);
    };
    /* 01 双方备注：正式读写既有 chat_alias_<roleId>（{myAlias, roleAlias}） */
    window.v21R4Alias = function (id) {
      var alias = chatAliases(id);
      showOverlay('<div class="sysheader"><span>ALIAS</span><span>SELECT</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:15px">双方备注</p>' +
        '<label class="archive-field">我的备注<input id="aliasMine" placeholder="…" value="' + esc(alias.myAlias || '') + '"></label>' +
        '<label class="archive-field">对方备注<input id="aliasOther" placeholder="…" value="' + esc(alias.roleAlias) + '"></label>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4SaveAlias(\'' + esc(id) + '\')">[ SAVE ]</button></div>');
    };
    window.v21R4SaveAlias = function (id) {
      var mine = (document.getElementById('aliasMine') || {}).value || '';
      var other = (document.getElementById('aliasOther') || {}).value || '';
      var active = activeConversation();
      if (!active || active.type !== 'role' || String(active.id) !== String(id)) return;
      var previous = readJSON('chat_alias_' + id, {});
      var alias = Object.assign({}, previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {},
        { myAlias: mine.trim(), roleAlias: other.trim() });
      if (!writeJSON('chat_alias_' + id, alias)) return toast('备注未保存，请重试');
      updateChatChrome();
      closeOverlay();
      rerenderChatSettings();
      r4EmitChange(id, 'alias', alias);
      toast('备注已保存');
    };
    /* 通用确认浮层（沿用 R21 原稿 confirmAction 的居中确认外观） */
    window.v21R4Confirm = function (title, text, actionKey) {
      window.__v21R4PendingAction = actionKey;
      showOverlay('<div class="sysheader"><span>CONFIRM</span><span>LOCAL</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.9;margin:12px 0">' + esc(title) + '</p>' +
        '<p class="sub" style="line-height:1.9">' + esc(text) + '</p>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4ConfirmGo()">[ CONFIRM ]</button></div>');
    };
    window.v21R4ConfirmGo = function () {
      var key = window.__v21R4PendingAction; window.__v21R4PendingAction = '';
      closeOverlay();
      if (!key) return;
      if (String(key).indexOf('transferOwner:') === 0) {
        var newOwner = String(key).slice('transferOwner:'.length);
        var g = activeGroup(); if (!g) return;
        var updatedOwner = updateGroup(groupId(g), function (grp) {
          grp.owner = newOwner;
          grp.ownerId = newOwner;
          (Array.isArray(grp.members) ? grp.members : []).forEach(function (m) {
            if (!m) return;
            var mid = String(m.id || m.roleId);
            if (mid === newOwner) { m.role = 'owner'; m.isAdmin = false; }
            else if (m.role === 'owner' || m.memberRole === 'owner') { m.role = 'member'; }
          });
        });
        if (updatedOwner) { try { refreshRuntimeGroup(updatedOwner); } catch (_) {} toast('群主已转让'); window.v21RenderGroupSettings(); }
        return;
      }
      if (key === 'clearChat') window.v21R4ClearChat();
      else if (key === 'deleteChat') window.v21R4DeleteChat();
      else if (key === 'blockRole') window.v21R4BlockRole();
    };
    window.v21R4ClearChat = function () {
      var active = activeConversation(); if (!active) return;
      var id = active.id;
      var initial = readJSON('chat_history_' + id, []);
      if (!Array.isArray(initial)) initial = [];
      if (!initial.length) { toast('当前对话没有聊天记录'); return; }
      if (!window.ChatHistoryAtomic || typeof window.ChatHistoryAtomic.replaceIfUnchanged !== 'function') { toast('本地记录暂时无法清空'); return; }
      window.ChatHistoryAtomic.replaceIfUnchanged(String(id), initial, []).then(function (res) {
        if (!res || res.ok === false) { toast('聊天记录已变化，请重试'); return; }
        var activeConversationRef = runtime.current ? runtime.current() : active;
        if (typeof runtime.releaseConversationMedia === 'function') {
          runtime.releaseConversationMedia(activeConversationRef || active, initial).catch(function () {});
        }
        try { if (runtime.refresh) runtime.refresh(); } catch (_) {}
        toast('聊天记录已清空');
      }).catch(function () { toast('本地记录暂时无法清空'); });
    };
    window.v21R4Danger = function () {
      var active = activeConversation(); if (!active) return;
      var blocked = runtime.chatSettings(active.id).blocked;
      showOverlay('<div class="sysheader"><span>MANAGE</span><span>ARCHIVE</span></div>' +
        '<button class="setting-row" onclick="closeOverlay();window.v21R4Confirm(\'拉黑该角色？\',\'拉黑只标记关系状态，不会删除聊天记录。\',\'blockRole\')"><span>拉黑 TA</span><span class="value">' + (blocked ? '[ 已拉黑 ]' : '[ SELECT ]') + '</span></button>' +
        '<button class="setting-row" onclick="closeOverlay();window.v21R4Confirm(\'删除该会话？\',\'将清空当前对话的本地聊天记录；角色资料不会被删除。\',\'deleteChat\')"><span>删除会话</span><span class="value">[ SELECT ]</span></button>' +
        '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button>');
    };
    window.v21R4BlockRole = function () {
      var active = activeConversation(); if (!active || active.type !== 'role') return;
      var target = !runtime.chatSettings(active.id).blocked;
      if (!window.PhoneStorage?.BlockedRoles?.set(active.id,target)) { toast('黑名单保存失败，请重试'); return; }
      r4EmitChange(active.id, 'blocked', target);
      toast(target ? '已拉黑（聊天记录保留）' : '已取消拉黑');
    };
    window.v21R4DeleteChat = function () {
      var active = activeConversation(); if (!active) return;
      var id = active.id;
      var initial = readJSON('chat_history_' + id, []);
      if (!Array.isArray(initial)) initial = [];
      if (!window.ChatHistoryAtomic || typeof window.ChatHistoryAtomic.replaceIfUnchanged !== 'function') { toast('本地记录暂时无法删除'); return; }
      window.ChatHistoryAtomic.replaceIfUnchanged(String(id), initial, []).then(function (res) {
        if (!res || res.ok === false) { toast('聊天记录已变化，请重试'); return; }
        var activeConversationRef = runtime.current ? runtime.current() : active;
        var release = typeof runtime.releaseConversationMedia === 'function'
          ? runtime.releaseConversationMedia(activeConversationRef || active, initial).catch(function () {})
          : Promise.resolve(false);
        return release.then(function () {
          try { if (runtime.refresh) runtime.refresh(); } catch (_) {}
          if (typeof window.go === 'function') window.go('home', true);
          toast('会话已删除');
        });
      }).catch(function () { toast('本地记录暂时无法删除'); });
    };
    /* 07 导出聊天记录：真实读取当前对话历史并生成本地 TXT 文件 */
    window.v21R4ExportChat = function () {
      var active = activeConversation(); if (!active) return;
      var list = readJSON('chat_history_' + active.id, []);
      if (!Array.isArray(list) || !list.length) { toast('当前对话没有可导出的聊天记录'); return; }
      var lines = [];
      lines.push('MAOMAO 聊天记录导出');
      lines.push('对话：' + (active.name || active.id));
      lines.push('时间：' + new Date().toLocaleString('zh-CN'));
      lines.push('');
      list.forEach(function (m) {
        if (!m || typeof m !== 'object' || m.hiddenInV21 === true) return;
        var who = (m.role === 'user' || m.from === 'me') ? (profileName() || '我') : (m.name || m.authorName || active.name || '对方');
        var when = m.time ? new Date(m.time).toLocaleString('zh-CN') : '';
        var body = m.text != null ? String(m.text) : (m.content != null ? String(m.content) : '[' + (m.type || '消息') + ']');
        if (m.type === 'voice') body = '[语音 ' + (m.duration || m.voiceDuration || 0) + '秒] ' + (m.transcript || '');
        if (m.type === 'packet') body = '[红包] ¥' + (m.amount != null ? Number(m.amount).toFixed(2) : '');
        if (m.type === 'transfer') body = '[转账] ¥' + (m.amount != null ? Number(m.amount).toFixed(2) : '');
        if (m.type === 'card' && m.card) body = '[名片] ' + (m.card.name || '');
        if (m.type === 'location') body = '[位置] ' + (m.text || m.address || '');
        if (m.type === 'file' && m.file) body = '[文件] ' + (m.file.name || '');
        lines.push('[' + when + '] ' + who + '：' + body);
      });
      var text = lines.join('\n');
      var safeName = String(active.name || 'chat').replace(/[\\/:*?"<>|]/g, '_');
      try {
        var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = safeName + '_聊天记录.txt';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 3000);
        toast('已导出 TXT 聊天记录');
      } catch (_) {
        v21ChatSettingInfo('导出聊天记录', text.slice(0, 4000));
      }
    };
    /* 04 模拟来电：本机本地状态机（不伪造真实来电，不写入聊天记录） */
    window.v21R4Incoming = function () {
      var active = activeConversation(); if (!active) return;
      var role = active.entity || roleById(active.id) || {};
      var avatar = role.avatar || role.avatarUrl || role.portrait || '';
      var incomingMode = (readJSON(settingStorageKey(active.id), {}) || {}).callMode;
      var acceptKind = incomingMode === '视频通话' ? 'video' : 'voice';
      showOverlay('<div class="sysheader"><span>INCOMING CALL</span><span>LOCAL TEST</span></div>' +
        '<div class="profile-sheet"><span class="photo small-avatar photo-gray"' + photoStyle(avatar) + '></span>' +
        '<div><div class="serif" style="font-size:20px">' + esc(roleName(role) || active.name) + '</div><span class="sub">模拟来电 · 本机测试</span></div></div>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ DECLINE ]</button>' +
        '<button type="button" class="primary" onclick="closeOverlay();window.startCall(\'' + acceptKind + '\')">[ ACCEPT ]</button></div>');
    };
    window.v21R4Footprints = function (id) {
      var list = readJSON('chat_footprints_' + id, []);
      var text = Array.isArray(list) && list.length ? list.slice(-12).map(function (f) {
        return '· ' + (f && (f.text || f.title || f.note) || '');
      }).filter(function (s) { return s.length > 2; }).join('\n') : '当前对话还没有足迹记录。';
      v21ChatSettingInfo('足迹', text);
    };
    var maskEditor = null;
    function maskEditorError(message) {
      var error = document.getElementById('r21MaskError');
      if (error) error.textContent = message;
    }
    window.v21R4Mask = function () {
      var active = activeConversation(), system = window.MaskSystem;
      if (!active || active.type !== 'role' || !system || typeof system.saveActivePersona !== 'function') return;
      var identity = system.getActiveIdentity(), profile = identity.profile || {};
      var persona = String(profile.about != null ? profile.about : (profile.persona || '')).trim();
      maskEditor = { conversation: active, maskId: identity.maskId, persona: persona };
      var masks = system.getMasks().filter(function (m) { return m && m.id != null && String(m.id); });
      var options = masks.map(function (mask, index) {
        var selected = String(mask.id) === identity.maskId;
        return '<button type="button" class="setting-row" data-mask-index="' + index + '" aria-pressed="' + selected +
          '" onclick="window.v21R21SwitchMask(this.dataset.maskIndex)"><span>' + esc(mask.name || mask.nickname || '面具') +
          '</span><span class="value">' + (selected ? '[ 使用中 ]' : '[ 切换 ]') + '</span></button>';
      }).join('');
      maskEditor.ids = masks.map(function (mask) { return String(mask.id); });
      showOverlay('<div id="r21MaskEditor"><div class="sysheader"><span>IDENTITY / PERSONA</span><span>面具</span></div>' +
        '<p class="serif" style="margin:12px 0">当前身份：' + esc(identity.maskName || profile.nickname || profile.name || '本人') + '</p>' +
        '<label class="archive-field" for="r21SelfPersona">我的人设<textarea id="r21SelfPersona" rows="4" maxlength="3000" placeholder="写下我的性格、背景和说话习惯…">' +
        esc(persona) + '</textarea></label>' +
        '<p class="sub">只保存到当前身份。切换面具会切换小手机的当前身份，只影响之后的聊天。</p>' +
        '<p class="sub" id="r21MaskError" role="status"></p>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CLOSE ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R21SavePersona()">[ 保存人设 ]</button></div>' +
        '<div style="max-height:24vh;overflow:auto">' + (options || '<p class="sub">当前使用本人资料，还没有可切换的面具。</p>') + '</div>' +
        '<button type="button" class="close" onclick="window.v21R21ManageMasks()">[ 管理面具 ]</button></div>', true);
    };
    function maskAction(requireClean) {
      var active = activeConversation(), field = document.getElementById('r21SelfPersona'), system = window.MaskSystem;
      if (!maskEditor || !field || !active || active !== maskEditor.conversation || !system) return null;
      if (runtime.isBusy && runtime.isBusy(active.id)) { maskEditorError('角色正在回复，请等这条回复结束。'); return null; }
      var currentIdentity = system.getActiveIdentity();
      var currentProfile = currentIdentity.profile || {};
      var old = String(currentProfile.about != null ? currentProfile.about : (currentProfile.persona || '')).trim();
      if (currentIdentity.maskId !== maskEditor.maskId || old !== maskEditor.persona) {
        maskEditorError('当前身份或人设已变化。请关闭后重新打开面具。'); return null;
      }
      if (requireClean && field.value.trim() !== maskEditor.persona) {
        maskEditorError('先保存这份人设，或关闭放弃未保存的修改。'); return null;
      }
      return { system: system, text: field.value };
    }
    function refreshMaskIdentity() {
      rerenderChatSettings();
      try { runtime.refresh(); } catch (_) {}
    }
    window.v21R21SavePersona = function () {
      var action = maskAction(false); if (!action) return;
      if (!action.system.saveActivePersona(action.text, maskEditor.maskId, maskEditor.persona)) {
        maskEditorError('人设没保存成功。请确认当前身份后重试。'); return;
      }
      refreshMaskIdentity();
      window.v21R4Mask();
      maskEditorError('人设已保存。');
    };
    window.v21R21SwitchMask = function (index) {
      var action = maskAction(true); if (!action) return;
      var id = maskEditor.ids[Number(index)];
      if (!id || id === maskEditor.maskId) return;
      if (!action.system.applyMask(id)) { maskEditorError('面具未切换，请检查本地保存状态。'); return; }
      refreshMaskIdentity();
      window.v21R4Mask();
      maskEditorError('已切换面具。');
    };
    window.v21R21ManageMasks = function () {
      if (!maskAction(true)) return;
      location.href = '../../worldbook/mask/mask.html';
    };

    window.v21RenderChatSettings = function () {
      var page = document.getElementById('p-chatSettings');
      if (!page) return;
      var active = activeConversation();
      if (!active || active.type !== 'role') {
        settingsPageOwner.delete(page);
        page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Chat Settings</span><span></span></header>' +
          '<div class="scroll pad"><p class="list-empty">请选择一个角色对话。</p></div>';
        return;
      }
      var role = active.entity || roleById(active.id) || {};
      var name = roleName(role) || active.name;
      var priorDrawers = snapshotSettingsDrawers(page, 'role', active.id);
      // 身份区属于「我」：读本人在当前会话的身份（会话专属备注优先，其次 myProfile），不再写聊天对象资料。
      var self = selfIdentity(active.id);
      var st = chatSettingsState(active.id);
      var saved = r4SettingsRaw(active.id);
      var alias = chatAliases(active.id);
      var hasAlias = !!(alias.myAlias || alias.roleAlias);
      var idJs = String(active.id).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      var rowHtml = function (i, label, value, onclick) {
        return '<button class="setting-row" data-i="' + i + '"' + (value==='[ 开 ]'||value==='[ 关 ]'?' aria-pressed="'+String(value==='[ 开 ]')+'"':'') + ' onclick="' + esc(onclick).replace(/"/g, '&quot;') + '"><span>' + esc(label) + '</span><span class="value">' + esc(value) + '</span></button>';
      };
      var tg = function (key, def, i, label) {
        return rowHtml(i, label, r4Bool(saved, key, def) ? '[ 开 ]' : '[ 关 ]', 'window.v21R4Toggle(\'' + idJs + '\',\'' + key + '\',' + (def ? 'true' : 'false') + ')');
      };
      var pk = function (key, def, i, label, options) {
        var opts = options.map(function (o) { return "'" + String(o).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }).join(',');
        return rowHtml(i, label, r4Choice(saved, key, def), 'window.v21R4Pick(\'' + idJs + '\',\'' + key + '\',\'' + label.replace(/'/g, "\\'") + '\',[' + opts + '])');
      };
      var folderHtml = function (i, title, en, rows, open, cls) {
        return '<div class="folder' + (open ? ' open' : '') + (cls ? ' ' + cls : '') + '"><button type="button" class="folder-head" onclick="toggleOpen(this.parentElement)">' +
          '<span class="folder-title"><small>' + i + '</small>' + title + '<small>' + en + '</small></span><span class="folder-sign">+</span></button>' +
          '<div class="drawer"><div>' + rows + '</div></div></div>';
      };
      var f01 = folderHtml('01', '角色与记忆', 'MEMORY',
        rowHtml('01', '角色资料', '[ VIEW ]', "window.viewProfile('" + String(name).replace(/'/g, "\\'") + "')") +
        rowHtml('02', '记忆空间', '[ ARCHIVE ]', 'window.v21ShowMemories()') +
        rowHtml('03', '挂载世界书', '[ VIEW ]', 'window.v21ShowWorldbooks()') +
        tg('proactive', true, '04', '主动联系') +
        pk('contextCount', '20 条', '05', '上下文条数', ['10 条', '20 条', '30 条', '50 条']) +
        pk('memorySummary', '最近 30 条记录', '06', '记忆总结', ['最近 30 条记录', '最近 100 条记录', '全部记录']) +
        tg('walletRead', false, '07', '角色钱包活动读取权限'));
      var f02 = folderHtml('02', '消息偏好', 'NOTIFY',
        tg('autoChat', false, '01', '自动聊天') +
        tg('multiBubble', true, '02', '多气泡') +
        rowHtml('03', '消息免打扰', st.mute ? '[ 开 ]' : '[ 关 ]', "window.v21ChatSettingPick('消息免打扰','mute',[{label:'开启',value:true},{label:'关闭',value:false}])") +
        rowHtml('04', '置顶对话', st.pinned ? '[ 开 ]' : '[ 关 ]', "window.v21SaveChatSetting('" + idJs + "','pinned'," + (st.pinned ? 'false' : 'true') + ")") +
        pk('timeAwareness', '真实时间', '05', '时间感知', ['关闭', '真实时间', '虚拟时间']) +
        pk('stickerScope', '角色表情', '06', '挂载表情包', ['角色表情', '全部表情']) +
        pk('bubbleMode', '自动', '07', '回复气泡模式', ['自动', '单条', '连续多条']) +
        pk('soundMode', '跟随全局默认', '08', '消息音效', ['跟随全局默认', '静音']) +
        tg('roleThoughtDisplay', false, '09', '角色思考') +
        pk('replyTiming', '每条回复', '10', '回复时机', ['每条回复','手动续写','累计 2 条','累计 3 条','累计 4 条','累计 5 条']));
      var f03 = folderHtml('03', '归档', 'ARCHIVE',
        rowHtml('01', '查找聊天记录', '[ SEARCH ]', "go('search')") +
        rowHtml('02', '聊天背景', '[ VIEW ]', "go('wallpaper')") +
        rowHtml('03', '共享文件', '[ FILES ]', "go('files')") +
        rowHtml('04', '清空聊天记录', '[ CLEAR ]', "window.v21R4Confirm('清空聊天记录？','仅清空当前对话的本地聊天记录，角色资料与记忆不会被删除。','clearChat')"));
      var f04 = folderHtml('04', '通话', 'CALL',
        rowHtml('01', '语音通话', '[ VOICE ]', "window.startCall('voice')") +
        rowHtml('02', '视频通话', '[ VIDEO ]', "window.startCall('video')") +
        rowHtml('03', '模拟来电', '[ TEST ]', 'window.v21R4Incoming()') +
        tg('autoCall', false, '04', '自动来电') +
        pk('callMode', '跟随全局设置', '05', '通话设置', ['跟随全局设置', '语音通话', '视频通话']));
      var f05 = folderHtml('05', '基本设置', 'BASIC',
        rowHtml('01', '双方备注', hasAlias ? '[ 已设定 ]' : '[ EDIT ]', 'window.v21R4Alias(\'' + idJs + '\')') +
        rowHtml('02', '头像管理', '[ VIEW ]', "go('avatarArchive')") +
        tg('chatAvatar', false, '03', '聊天头像') +
        tg('textSnow', true, '04', '文字积雪'));
      var f06 = folderHtml('06', '动态与主动互动', 'SOCIAL',
        tg('autoPost', false, '01', '自动发动态') +
        pk('contactInterval', '24 小时', '02', '最短联系间隔', ['24 小时', '48 小时', '72 小时']) +
        tg('followUp', false, '03', '自然追问') +
        tg('autoCommentMoments', false, '04', '自动评论我的动态') +
        tg('roleAutoInteract', false, '05', '角色自动互动') +
        rowHtml('06', '查看时刻', '[ VIEW ]', "go('moments')") +
        pk('moments', '开启', '07', '时刻', ['开启', '关闭']));
      var f07 = folderHtml('07', '聊天工具', 'TOOLS',
        rowHtml('01', '足迹', '[ VIEW ]', 'window.v21R4Footprints(\'' + idJs + '\')') +
        rowHtml('02', '面具', '[ 人设 / 切换 ]', 'window.v21R4Mask()') +
        rowHtml('03', '导出聊天记录', '[ TXT ]', 'window.v21R4ExportChat()'));
      var danger = '<div class="danger-zone"><button type="button" class="danger" onclick="window.v21R4Danger()">[ MANAGE ]</button></div>';
      var html = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Chat Settings</span><span></span></header>' +
        '<div class="scroll">' +
        '<div class="hero"><div class="photo forest"></div><div class="hero-title">对话设置<small>PERSONAL ARCHIVE</small></div></div>' +
        '<div class="pad" style="padding-top:0">' +
        '<button class="profile-sheet" type="button" disabled><span class="small-avatar photo photo-gray"' + photoStyle(self.avatar) + '></span>' +
        '<span><span class="serif" style="font-size:22px;letter-spacing:2px;display:block" id="settingsName">' + esc(self.name) + '</span>' +
        '<span class="sub">' + esc(self.handle) + '</span></span></button>' +
        folderHtml('00', '设置目录', 'SETTINGS INDEX', f01 + f02 + f03 + f04 + f05 + f06 + f07 + danger, true, 'settings-index-root') +
        '</div></div>';
      page.innerHTML = html;
      var card = page.querySelector('#p-chatSettings .profile-sheet, .profile-sheet');
      if (card) card.dataset.identity = 'self';
      if (window.v21LoadSettingsCover) window.v21LoadSettingsCover();
      var drawer = page.querySelector('.folder.settings-index-root > .drawer');
      if (drawer) { drawer.inert = false; drawer.setAttribute('aria-hidden', 'false'); }
      restoreSettingsDrawers(page, priorDrawers);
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
          '<button class="setting-row" onclick="location.href=\'../../theme-studio/workbench.html?area=chat\'"><span>聊天美化</span><span class="value">[ OPEN ]</span></button>' +
          '<button class="setting-row" onclick="go(\'contacts\')"><span>通讯录</span><span class="value">[ OPEN ]</span></button>') +
        '<button class="danger" onclick="location.href=\'../../index.html\'">[ 返回桌面 ]</button></div>';
    };

    /* ---------- Group settings / manage / notices ---------- */
/* ---------- 第四轮：群聊对话设置完整恢复（R21 原稿 01—04 + b3 挂载世界书） ---------- */
    function r4GroupRaw(id) {
      var s = readJSON('v21_group_settings_' + String(id), {});
      s = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
      // The chat home and standalone group settings already use this formal key.
      // Explicit true AND false take precedence over the older group drawer value.
      try {
        var pin = localStorage.getItem('chat_pin_' + String(id));
        if (pin !== null) s.pinned = pin === 'true';
      } catch (_) {}
      return s;
    }
    var R4_CANONICAL_GROUP_KEYS = {
      scheduleEnabled: true, memorySharing: true, spectatorMode: true, allowRoleActions: true,
      allowRoleInvitations: true, allowPrivateMessages: true, autoTalkEnabled: true,
      relationshipDynamicsEnabled: true, followUpEnabled: true, autoTalkRounds: true,
      autoTalkTotalRounds: true, chatMode: true, sharedHistory: true, secretIdentity: true,
      autoTalkDelayMs: true, allowInvite: true, maxAutoTurns: true
    };
    function r4AutoTalkTotal(value) {
      if (typeof value === 'number') return Number.isFinite(value) ? Math.max(0, Math.min(3, Math.round(value))) : 0;
      var text = String(value == null ? '' : value).trim();
      if (!text || /关闭/.test(text)) return 0;
      var matched = text.match(/\d+/);
      return matched ? Math.max(0, Math.min(3, Math.round(Number(matched[0])))) : 0;
    }
    function r4ApplyGroupSetting(id, key, value) {
      var canonicalKey = key === 'allowInvite' ? 'allowRoleInvitations' : key;
      if (canonicalKey === 'maxAutoTurns') canonicalKey = 'autoTalkTotalRounds';
      var updated = updateGroup(id, function (g) {
        if (!g.settings || typeof g.settings !== 'object') g.settings = {};
        if (canonicalKey === 'autoTalkTotalRounds') {
          var total = r4AutoTalkTotal(value);
          g.settings.autoTalkTotalRounds = total;
          g.settings.autoTalkRounds = total <= 0 ? 0 : Math.min(2, total - 1);
          return;
        }
        if (canonicalKey === 'chatMode') {
          g.settings.chatMode = (value === 'offline' || value === '线下') ? 'offline' : 'online';
          return;
        }
        g.settings[canonicalKey] = value;
      });
      if (updated) r4MirrorLegacyGroupSettings(id, updated);
      return updated;
    }
    function r4RefreshOpenGroupPlay() {
      if (window.__r4GroupPlayType && document.getElementById('r4GroupPlaySheet')) {
        window.groupPlay(window.__r4GroupPlayType);
      }
    }
    function updateGroupNoticePreference(id,patch,label,value) {
      var group=activeGroup(),prefs=window.MaoGroupNotificationPrefs;
      if(!group||groupId(group)!==String(id)||!prefs)return false;
      if(!prefs.save(id,patch)){toast('群聊设置保存失败');return false;}
      var active=activeConversation();if(active)active.entity=groupById(id)||active.entity;
      var row=Array.from(document.querySelectorAll('#p-groupSettings .setting-row')).find(function(item){return item.firstElementChild&&item.firstElementChild.textContent===label;});
      if(row&&row.querySelector('.value')){
        row.querySelector('.value').textContent=value;
        if(typeof patch.muted==='boolean')row.setAttribute('aria-pressed',String(patch.muted));
      }else window.v21RenderGroupSettings();
      return true;
    }
    function r4GroupToggle(id, key, def) {
      if(key==='mute'){
        var current=window.MaoGroupNotificationPrefs&&window.MaoGroupNotificationPrefs.read(id);
        if(current)updateGroupNoticePreference(id,{muted:!current.muted},'消息免打扰',current.muted?'[ 关 ]':'[ 开 ]');
        return;
      }
      if (key === 'pinned') {
        var active = activeGroup();
        if (!active || groupId(active) !== String(id)) return;
        var pinned = r4GroupRaw(id).pinned === true;
        try {
          localStorage.setItem('chat_pin_' + String(id), pinned ? 'false' : 'true');
        } catch (_) { toast('置顶设置保存失败'); return; }
        // Pinning is a conversation list preference, not a history mutation.
        // The list reads this key on entry; do not rebuild a hidden chat stream.
        var row = Array.from(document.querySelectorAll('#p-groupSettings .setting-row')).find(function (item) {
          return item.firstElementChild && item.firstElementChild.textContent === '置顶聊天';
        });
        if (row && row.querySelector('.value')) {
          row.querySelector('.value').textContent = pinned ? '[ 关 ]' : '[ 开 ]';
          row.setAttribute('aria-pressed', String(!pinned));
        } else window.v21RenderGroupSettings();
        return;
      }
      if (key === 'textSnow') {
        var owner = activeGroup();
        if (!owner || groupId(owner) !== String(id)) return;
        var enabled = !r4CanonicalSettings(owner).textSnow;
        var changed = r4ApplyGroupSetting(id, key, enabled);
        if (!changed) { toast('群聊设置保存失败'); return; }
        activeConversation().entity = changed;
        return syncSnowRow('#p-groupSettings', id, enabled);
      }
      if (R4_CANONICAL_GROUP_KEYS[key]) {
        var group = groupById(id);
        if (!group) { toast('群聊不存在或已删除'); return; }
        var canonicalKey = key === 'allowInvite' ? 'allowRoleInvitations' : key;
        var settings = r4CanonicalSettings(group);
        var current = settings[canonicalKey];
        if (typeof current !== 'boolean') current = !!def;
        var next = !current;
        var updated = r4ApplyGroupSetting(id, canonicalKey, next);
        if (!updated) { toast('群聊设置保存失败'); return; }
        try { refreshRuntimeGroup(updated); } catch (_) {}
        window.v21RenderGroupSettings();
        r4EmitChange(id, canonicalKey, next);
        r4RefreshOpenGroupPlay();
        return;
      }
      var saved = r4GroupRaw(id);
      saved[key] = saved[key] === undefined ? !def : !saved[key];
      writeJSON('v21_group_settings_' + String(id), saved);
      window.v21RenderGroupSettings();
      r4EmitChange(id, key, saved[key]);
      r4RefreshOpenGroupPlay();
    }
    function r4GroupPick(id, key, title, options) {
      var saved = r4GroupRaw(id);
      var group = groupById(id);
      var settings = r4CanonicalSettings(group);
      var current = saved[key];
      if(key==='sound'&&window.MaoGroupNotificationPrefs){var notice=window.MaoGroupNotificationPrefs.read(id);if(notice)current=notice.sound;}
      if (key === 'chatMode') current = settings.chatMode === 'offline' ? '线下' : '线上';
      else if (key === 'maxAutoTurns') {
        var total = Number(settings.autoTalkTotalRounds);
        if (!isFinite(total)) total = 2;
        total = Math.max(0, Math.min(3, Math.round(total)));
        current = total <= 0 ? '关闭' : total + ' 轮';
      }
      var html = '<div class="sysheader"><span>GROUP SETTING</span><span>SELECT</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:15px">' + esc(title) + '</p>';
      (options || []).forEach(function (option, i) {
        var on = current !== undefined && String(current) === String(option);
        html += '<button type="button" class="setting-row" data-i="' + String(i + 1).padStart(2, '0') + '" onclick="window.v21R4GroupSet(\'' + esc(id) + '\',\'' + key + '\',\'' + String(option).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\')">' +
          '<span>' + esc(option) + '</span><span class="value">' + (on ? '[ ✓ ]' : '[ ]') + '</span></button>';
      });
      html += '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button>';
      showOverlay(html);
    }
    window.v21R4GroupSet = function (id, key, value) {
      if(key==='sound'){
        if(updateGroupNoticePreference(id,{sound:value},'消息提示音','[ '+value+' ]'))closeOverlay();
        return;
      }
      if (R4_CANONICAL_GROUP_KEYS[key]) {
        var updated = r4ApplyGroupSetting(id, key, value);
        if (!updated) { toast('群聊设置保存失败'); return; }
        closeOverlay();
        try { refreshRuntimeGroup(updated); } catch (_) {}
        window.v21RenderGroupSettings();
        r4EmitChange(id, key === 'allowInvite' ? 'allowRoleInvitations' : key, key === 'maxAutoTurns' ? r4AutoTalkTotal(value) : value);
        return;
      }
      var saved = r4GroupRaw(id);
      saved[key] = value;
      writeJSON('v21_group_settings_' + String(id), saved);
      closeOverlay();
      window.v21RenderGroupSettings();
      r4EmitChange(id, key, value);
    };
    window.r4GroupToggle = r4GroupToggle;
    window.r4GroupPick = r4GroupPick;

    window.v21R4GroupNick = function () {
      var group = activeGroup(); if (!group) return;
      var id = groupId(group);
      var value = String((group.preferences && group.preferences.myNickname) || r4GroupRaw(id).myNickname || '').trim();
      showOverlay('<div class="sysheader"><span>NICKNAME</span><span>EDIT</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:15px">我在本群的昵称</p>' +
        '<label class="archive-field">群内昵称<input id="v21GroupNickInput" maxlength="24" placeholder="留空则使用我的昵称" value="' + esc(value) + '"></label>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4GroupNickSave()">[ SAVE ]</button></div>', true);
    };
    window.v21R4GroupNickSave = function () {
      var group = activeGroup(); if (!group) return;
      var id = groupId(group);
      var input = document.getElementById('v21GroupNickInput');
      var value = input ? input.value.trim() : '';
      var saved = r4GroupRaw(id); saved.myNickname = value;
      writeJSON('v21_group_settings_' + String(id), saved);
      var updated = updateGroup(id, function (g) {
        if (!g.preferences || typeof g.preferences !== 'object') g.preferences = {};
        g.preferences.myNickname = value;
      });
      closeOverlay();
      if (updated) { try { refreshRuntimeGroup(updated); } catch (_) {} }
      window.v21RenderGroupSettings();
      toast(value ? '群昵称已保存' : '已恢复使用我的昵称');
    };

    window.v21R4GroupMemory = function () {
      var group = activeGroup(); if (!group) return;
      var id = groupId(group);
      var settings = r4CanonicalSettings(group);
      var list = readJSON('chat_memories_' + id, []);
      var publicList = Array.isArray(list) ? list.filter(function (m) {
        return m && m.status !== 'deleted' && m.visibility !== 'private' && m.visibility !== 'role_only' &&
          String(m.content || m.text || '').trim();
      }) : [];
      var memoryUrl = '../../worldbook/memory/memory-legacy.html?view=groups&groupId=' + encodeURIComponent(id);
      var rowBtn = function (index, label, key, enabled) {
        return '<button type="button" class="setting-row" data-r4-memory-toggle="' + key + '" onclick="window.v21R4GroupMemoryToggle(\'' + key + '\')">' +
          '<span>' + index + ' ' + esc(label) + '</span><span class="value">' + (enabled ? '[ 开 ]' : '[ 关 ]') + '</span></button>';
      };
      showOverlay('<div id="r4GroupMemorySheet">' +
        '<div class="sysheader"><span>MEMORY</span><span>GROUP ARCHIVE</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:10px">' + esc(groupName(group)) + '</p>' +
        rowBtn('01', '共享群聊历史', 'sharedHistory', settings.sharedHistory !== false) +
        rowBtn('02', '同步成员的单聊记忆', 'memorySharing', settings.memorySharing === true) +
        '<button type="button" class="setting-row" data-r4-open-memory="1" onclick="location.href=\'' + esc(memoryUrl) + '\'">' +
        '<span>03 打开记忆空间</span><span class="value">[ OPEN ]</span></button>' +
        '<p class="sub" style="line-height:1.9">已保存 ' + publicList.length + ' 条本群共同回忆。共享群聊历史只读取本群公开共同记忆；同步成员单聊记忆只允许当前发言者参考自己的单聊记忆，不会泄露给其他成员。</p>' +
        '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button></div>');
    };
    window.v21R4GroupMemoryToggle = function (key) {
      if (key !== 'sharedHistory' && key !== 'memorySharing') return;
      var group = activeGroup(); if (!group) return;
      var settings = r4CanonicalSettings(group);
      var current = key === 'sharedHistory' ? settings.sharedHistory !== false : settings.memorySharing === true;
      var updated = r4ApplyGroupSetting(groupId(group), key, !current);
      if (!updated) { toast('群聊设置保存失败'); return; }
      try { refreshRuntimeGroup(updated); } catch (_) {}
      window.v21RenderGroupSettings();
      window.v21R4GroupMemory();
      r4EmitChange(groupId(group), key, !current);
    };

    window.v21R4GroupWorldbooks = function () {
      var group = activeGroup(); if (!group) return;
      var id = groupId(group);
      var saved = r4GroupRaw(id);
      var bound = arrayOfWorldbookNames(saved.worldbook || group.worldbooks || group.worldBookNames);
      showOverlay('<div class="sysheader"><span>WORLD BOOK</span><span>GROUP</span></div>' +
        '<p class="serif" style="font-size:15px;margin-bottom:10px">挂载世界书</p>' +
        '<p class="sub" style="line-height:1.9;white-space:pre-wrap">' + esc(bound.length ? bound.join('\n') : '当前群聊尚未挂载世界书。') + '</p>' +
        '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button>' +
        '<button class="primary" onclick="location.href=\'../../worldbook/worldbook/worldbook.html\'">[ 打开世界书 ]</button></div>');
    };
    function arrayOfWorldbookNames(value) {
      var list = value;
      if (!Array.isArray(list)) list = list ? [list] : [];
      return list.map(function (x) { return typeof x === 'string' ? x : (x && (x.name || x.title || x.id)) || ''; }).filter(Boolean);
    }

    window.v21GroupQrPayload = function (idValue) {
      // 仅携带本机群标识，不包含账号、令牌、聊天记录或角色资料。
      return 'mao://group?id=' + encodeURIComponent(String(idValue == null ? '' : idValue));
    };
    function buildGroupQrSvg(idValue) {
      if (typeof qrcode !== 'function') return '';
      var qr = qrcode(0, 'M');
      qr.addData(window.v21GroupQrPayload(idValue));
      qr.make();
      var n = qr.getModuleCount(), quiet = 4, size = n + quiet * 2, d = [];
      for (var r = 0; r < n; r++) {
        var c = 0;
        while (c < n) {
          if (!qr.isDark(r, c)) { c++; continue; }
          var start = c;
          while (c < n && qr.isDark(r, c)) c++;
          d.push('M' + (start + quiet) + ' ' + (r + quiet) + 'h' + (c - start) + 'v1h-' + (c - start) + 'z');
        }
      }
      return '<svg class="group-qr-symbol" viewBox="0 0 ' + size + ' ' + size + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="群聊二维码" shape-rendering="crispEdges">' +
        '<rect width="' + size + '" height="' + size + '" fill="#f7f7f7"/><path fill="#886060" d="' + d.join(' ') + '"/></svg>';
    }
    var groupQrLoad = null;
    function ensureGroupQrGenerator() {
      if (typeof qrcode === 'function') return Promise.resolve(true);
      if (!groupQrLoad) {
        groupQrLoad = new Promise(function (resolve) {
          var script = document.createElement('script');
          var generatorUrl = new URL('../../shared/js/phone/qrcode-generator.js?v=r7qr1', document.baseURI);
          var mainScript = document.querySelector('script[src*="chat-v21-p0.js"]');
          var release = mainScript && new URL(mainScript.src).searchParams.get('mao_rev');
          if (release) generatorUrl.searchParams.set('mao_rev', release);
          script.src = generatorUrl.href;
          script.onload = function () { resolve(typeof qrcode === 'function'); };
          script.onerror = function () { script.remove(); resolve(false); };
          document.head.appendChild(script);
        }).then(function (ok) { if (!ok) groupQrLoad = null; return ok; });
      }
      return groupQrLoad;
    }
    var groupQrOpenRevision = 0;
    window.v21R4GroupQr = async function () {
      var group = activeGroup(); if (!group) { toast('请先打开群聊'); return; }
      var id = groupId(group), owner = activeConversation(), revision = ++groupQrOpenRevision;
      // Preserve the actual clicked group and page while the generator downloads.
      if (!await ensureGroupQrGenerator()) {
        if (revision === groupQrOpenRevision && activeConversation() === owner && document.querySelector('#p-groupSettings.active')) toast('二维码组件未加载');
        return;
      }
      if (revision !== groupQrOpenRevision || activeConversation() !== owner || !document.querySelector('#p-groupSettings.active')) return;
      group = activeGroup();
      if (!group || groupId(group) !== id) return;
      var title = groupName(group);
      closeOverlay();
      var host = document.getElementById('mao-group-qr-preview');
      if (!host) {
        host = document.createElement('div');
        host.id = 'mao-group-qr-preview';
        host.innerHTML = '<dialog id="qr-dialog" aria-labelledby="qr-title" aria-describedby="qr-name">' +
          '<div class="sysheader"><span id="qr-title">GROUP QR</span><span>PREVIEW</span></div>' +
          '<h1 class="qr-group-name" id="qr-name"></h1>' +
          '<div id="qr-symbol-host"></div>' +
          '<button class="close" type="button" id="qr-close" autofocus>[ CLOSE ]</button></dialog>';
        document.body.appendChild(host);
        var dlg = host.querySelector('#qr-dialog');
        dlg.addEventListener('click', function (e) {
          if (e.target !== dlg) return;
          var rect = dlg.getBoundingClientRect();
          if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) dlg.close();
        });
        dlg.addEventListener('close', function () {
          var target = host.__returnFocus;
          host.__returnFocus = null;
          if (target && target.isConnected && typeof target.focus === 'function') {
            try { target.focus({ preventScroll: true }); } catch (_) {}
          }
        });
        host.querySelector('#qr-close').addEventListener('click', function () { dlg.close(); });
      }
      var dialog = host.querySelector('#qr-dialog');
      host.__returnFocus = document.activeElement && document.activeElement.focus ? document.activeElement : null;
      host.querySelector('#qr-name').textContent = title;
      host.querySelector('#qr-symbol-host').innerHTML = buildGroupQrSvg(id);
      if (!dialog.open) dialog.showModal();
    };

    /* 原稿 04 群聊玩法 › 01 群聊机制 / 02 群主与权限 */
    var R4_GROUP_MECHANISM = ['群聊模式', '同步成员的单聊记忆', '旁观模式', '允许角色自主管理群聊', '允许角色私聊', '角色自主接话', '动态关系变化', '群聊自然追问', '秘密身份', '共享群聊历史', '最多自动接话次数'];
    var R4_GROUP_OWNER = ['转让群主', '允许角色向我发起群邀请', '退出群聊'];
    window.groupPlay = function (type) {
      var group = activeGroup(); if (!group) return;
      var id = groupId(group);
      var settings = r4CanonicalSettings(group);
      window.__r4GroupPlayType = type;
      if (type === 'owner') {
        showOverlay('<div id="r4GroupPlaySheet">' +
          '<div class="sysheader"><span>OWNER / ADMIN</span><span>LOCAL</span></div>' +
          '<button class="setting-row" onclick="window.v21R4TransferOwner()"><span>01 转让群主</span><span class="value">[ VIEW ]</span></button>' +
          '<button class="setting-row" onclick="window.r4GroupToggle(\'' + esc(id) + '\',\'allowRoleInvitations\',true)"><span>02 允许角色向我发起群邀请</span><span class="value">' + (settings.allowRoleInvitations !== false ? '[ 开 ]' : '[ 关 ]') + '</span></button>' +
          '<button class="setting-row" onclick="closeOverlay();window.v21LeaveGroup()"><span>03 退出群聊</span><span class="value">[ EXIT ]</span></button>' +
          '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button></div>');
        return;
      }
      var r = function (i, label, value, onclick) {
        return '<button class="setting-row" data-i="' + String(i + 1).padStart(2, '0') + '" onclick="' + esc(onclick) + '"><span>' + esc(label) + '</span><span class="value">' + esc(value) + '</span></button>';
      };
      var tg = function (key, def, i, label) {
        var enabled = typeof settings[key] === 'boolean' ? settings[key] : def;
        return r(i, label, enabled ? '[ 开 ]' : '[ 关 ]', 'window.r4GroupToggle(\'' + id.replace(/'/g, "\\'") + '\',\'' + key + '\',' + (def ? 'true' : 'false') + ')');
      };
      var totalTurns = Number(settings.autoTalkTotalRounds);
      if (!isFinite(totalTurns)) totalTurns = 2;
      totalTurns = Math.max(0, Math.min(3, Math.round(totalTurns)));
      var turnsLabel = totalTurns <= 0 ? '关闭' : totalTurns + ' 轮';
      var html = '<div id="r4GroupPlaySheet">' +
        '<div class="sysheader"><span>GROUP MECHANISM</span><span>LOCAL</span></div>' +
        r(0, '群聊模式', settings.chatMode === 'offline' ? '线下' : '线上', 'window.r4GroupPick(\'' + id.replace(/'/g, "\\'") + '\',\'chatMode\',\'群聊模式\',[\'线上\',\'线下\'])') +
        tg('memorySharing', false, 1, '同步成员的单聊记忆') +
        tg('spectatorMode', false, 2, '旁观模式') +
        tg('allowRoleActions', false, 3, '允许角色自主管理群聊') +
        tg('allowPrivateMessages', true, 4, '允许角色私聊') +
        tg('autoTalkEnabled', false, 5, '角色自主接话') +
        tg('relationshipDynamicsEnabled', true, 6, '动态关系变化') +
        tg('followUpEnabled', false, 7, '群聊自然追问') +
        tg('secretIdentity', false, 8, '秘密身份') +
        tg('sharedHistory', true, 9, '共享群聊历史') +
        r(10, '最多自动接话次数', '[ ' + turnsLabel + ' ]', 'window.r4GroupPick(\'' + id.replace(/'/g, "\\'") + '\',\'maxAutoTurns\',\'最多自动接话次数\',[\'关闭\',\'1 轮\',\'2 轮\',\'3 轮\'])') +
        '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button></div>';
      showOverlay(html);
    };
    window.v21R4TransferOwner = function () {
      var group = activeGroup(); if (!group) return;
      var currentOwner = groupDisplayMembers(group).filter(function (m) { return m.owner; })[0];
      var members = groupDisplayMembers(group).filter(function (m) { return !m.isSelf && !m.owner; });
      if (!members.length) { toast('群内暂无可转让的角色成员'); return; }
      var html = '<div class="sysheader"><span>TRANSFER OWNER</span><span>SELECT</span></div>';
      members.forEach(function (m, i) {
        html += '<button class="setting-row" onclick="window.v21R4TransferOwnerTo(\'' + esc(m.id) + '\')"><span>' + String(i + 1).padStart(2, '0') + ' ' + esc(m.displayName || m.name) + ' · ' + esc(m.roleLabel || '成员') + '</span><span class="value">[ SELECT ]</span></button>';
      });
      html += '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button>';
      showOverlay(html);
    };
    window.v21R4TransferOwnerTo = function (roleIdValue) {
      var group = activeGroup(); if (!group) return;
      if (String(roleIdValue) === 'me' || String(roleIdValue) === 'user') { toast('不能将群主转让给本人'); return; }
      var role = roleById(roleIdValue);
      if (!role) { toast('该成员对应的角色档案已不存在'); return; }
      var label = roleName(role);
      window.v21R4Confirm('转让群主？', '将群主转让给「' + label + '」，转让后你仍保留成员身份。', 'transferOwner:' + roleIdValue);
    };

    /* 原稿 04 群聊玩法 › 03 成员资料与发言 / 04 成员关系与熟悉度 */
    window.chooseGroupMember = function (relationship) {
      var group = activeGroup(); if (!group) return;
      var members = (Array.isArray(group.members) ? group.members : []).filter(function (m) { return m && (m.id || m.roleId) && m.id !== 'user' && m.id !== 'me' && m.role !== 'own'; });
      if (!members.length) { toast('群内暂无可设置的成员'); return; }
      var rel = relationship === true;
      var html = '<div class="sysheader"><span>' + (rel ? 'RELATIONSHIPS' : 'IDENTITY / HOURS') + '</span><span>LOCAL</span></div>';
      members.forEach(function (m, i) {
        var role = roleById(m.id || m.roleId) || {};
        var nm = m.name || roleName(role) || String(m.id || m.roleId);
        if (r4MemberSecret(group, m)) nm = r4MemberAlias(group, m);
        html += '<button class="setting-row" onclick="window.v21R4GroupMemberFields(\'' + esc(String(m.id || m.roleId)) + '\',' + (rel ? 'true' : 'false') + ')"><span>' + String(i + 1).padStart(2, '0') + ' ' + esc(nm) + '</span><span class="value">[ VIEW ]</span></button>';
      });
      html += '<button class="close" onclick="closeOverlay()">[ CLOSE ]</button>';
      showOverlay(html);
    };
    window.v21R4GroupMemberFields = function (roleIdValue, relationship) {
      var group = activeGroup(); if (!group) return;
      var raw = r4MemberRaw(group, roleIdValue);
      var role = roleById(roleIdValue) || {};
      if (!raw) { toast('成员不存在'); return; }
      var memberSecretOnly = raw.secretIdentity === true || !!(raw.meta && raw.meta.secretIdentity === true);
      var nm = r4MemberSecret(group, raw) ? r4MemberAlias(group, raw) : (raw.name || roleName(role) || roleIdValue);
      var meta = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
      var idJs = String(roleIdValue).replace(/'/g, "\\'");
      var tg = function (key, i, label, enabled) {
        return '<button class="setting-row" data-r4-member-toggle="' + key + '" onclick="window.v21R4GroupMemberToggle(\'' + idJs + '\',\'' + key + '\')"><span>' + i + ' ' + label + '</span><span class="value">' + (enabled ? '[ 开 ]' : '[ 关 ]') + '</span></button>';
      };
      if (relationship === true) {
        showOverlay('<div class="sysheader"><span>' + esc(nm) + '</span><span>RELATIONSHIPS</span></div>' +
          '<label class="archive-field">与我的关系<input id="r4MemberRelation" placeholder="例如：同事 / 旧友" value="' + esc(meta.relation || '') + '"></label>' +
          '<label class="archive-field">熟悉度（0—100）<input id="r4MemberFamiliarity" type="number" min="0" max="100" value="' + esc(meta.familiarity == null ? '' : meta.familiarity) + '"></label>' +
          '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
          '<button type="button" class="primary" onclick="window.v21R4GroupMemberSave(\'' + idJs + '\')">[ SAVE ]</button></div>');
        return;
      }
      showOverlay('<div id="r4GroupMemberFields">' +
        '<div class="sysheader"><span>' + esc(nm) + '</span><span>IDENTITY / HOURS</span></div>' +
        '<label class="archive-field">群昵称<input id="r4MemberNick" placeholder="…" maxlength="24" value="' + esc(meta.nickname || raw.nickname || '') + '"></label>' +
        '<label class="archive-field">专属头衔<input id="r4MemberTitle" placeholder="例如：观测员 / 管理员" maxlength="24" value="' + esc(meta.title || raw.title || '') + '"></label>' +
        tg('admin', '03', '管理员', r4MemberAdmin(raw)) +
        tg('muted', '04', '禁言', r4MemberMuted(raw)) +
        tg('secretIdentity', '05', '秘密身份', memberSecretOnly) +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4GroupMemberSave(\'' + idJs + '\')">[ SAVE ]</button></div></div>');
    };
    window.v21R4GroupMemberToggle = function (roleIdValue, key) {
      var group = activeGroup(); if (!group) return;
      var raw = r4MemberRaw(group, roleIdValue);
      if (!raw) { toast('成员不存在'); return; }
      var memberSecretOnly = raw.secretIdentity === true || !!(raw.meta && raw.meta.secretIdentity === true);
      var next;
      if (key === 'admin') next = !r4MemberAdmin(raw);
      else if (key === 'muted') next = !r4MemberMuted(raw);
      else if (key === 'secretIdentity') next = !memberSecretOnly;
      else return;
      var updated = updateGroup(groupId(group), function (g) {
        var m = r4MemberRaw(g, roleIdValue);
        if (!m) return;
        if (!m.meta || typeof m.meta !== 'object') m.meta = {};
        if (key === 'admin') {
          m.isAdmin = next;
          m.memberRole = next ? 'admin' : 'member';
          m.meta.admin = next;
          if (next) {
            if (!g.settings || typeof g.settings !== 'object') g.settings = {};
            g.settings.allowRoleActions = true;
          }
        } else if (key === 'muted') {
          m.muted = next;
          m.isMuted = next;
          m.mutedUntil = 0;
          m.meta.muted = next;
        } else {
          m.secretIdentity = next;
          m.meta.secretIdentity = next;
        }
      });
      if (!updated) { toast('成员设置保存失败'); return; }
      if (key === 'admin' && next) r4MirrorLegacyGroupSettings(groupId(updated), updated);
      try { refreshRuntimeGroup(updated); } catch (_) {}
      window.v21RenderGroupSettings();
      window.v21R4GroupMemberFields(roleIdValue, false);
    };
    window.v21R4GroupMemberSave = function (roleIdValue) {
      var group = activeGroup(); if (!group) return;
      var nickEl = document.getElementById('r4MemberNick');
      var titleEl = document.getElementById('r4MemberTitle');
      var relEl = document.getElementById('r4MemberRelation');
      var famEl = document.getElementById('r4MemberFamiliarity');
      var updated = updateGroup(groupId(group), function (g) {
        (Array.isArray(g.members) ? g.members : []).forEach(function (m) {
          if (!m || String(m.id || m.roleId) !== String(roleIdValue)) return;
          if (!m.meta || typeof m.meta !== 'object') m.meta = {};
          if (nickEl) { m.meta.nickname = nickEl.value.trim(); m.nickname = m.meta.nickname; }
          if (titleEl) { m.meta.title = titleEl.value.trim(); m.title = m.meta.title; }
          if (relEl) m.meta.relation = relEl.value.trim();
          if (famEl) {
            var n = famEl.value.trim() === '' ? NaN : Number(famEl.value);
            m.meta.familiarity = Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : '';
          }
        });
      });
      if (!updated) { toast('成员设置保存失败'); return; }
      closeOverlay();
      try { refreshRuntimeGroup(updated); } catch (_) {}
      window.v21RenderGroupSettings();
      toast('成员设置已保存');
    };

    function renderGroupSettings() {
      var page = document.getElementById('p-groupSettings');
      if (!page) return;
      var active = activeConversation();
      var group = active && active.type === 'group' ? (groupById(active.id) || active.entity) : null;
      if (!group) {
        settingsPageOwner.delete(page);
        page.innerHTML = '<header class="nav"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Group Settings</span><span></span></header>' +
          '<div class="scroll pad"><p class="list-empty">请选择一个群聊。</p></div>';
        return;
      }
      var id = groupId(group), name = groupName(group), idJs = String(id).replace(/'/g, "\\'");
      var priorDrawers = snapshotSettingsDrawers(page, 'group', id);
      var members = groupDisplayMembers(group);
      var noticeCount = (Array.isArray(group.notices) ? group.notices.length : 0) + (group.notice ? 1 : 0);
      var cover = group.cover && /^(snow|forest|ridge)$/.test(group.cover) ? group.cover : 'snow';
      var saved = r4GroupRaw(id);
      saved.textSnow = r4CanonicalSettings(group).textSnow;
      var noticePrefs=window.MaoGroupNotificationPrefs&&window.MaoGroupNotificationPrefs.read(id);
      if(noticePrefs){saved.mute=noticePrefs.muted;saved.sound=noticePrefs.sound;}
      var myNick = String((group.preferences && group.preferences.myNickname) || saved.myNickname || '').trim();
      var handle = String(group.handle || group.wechatId || '').trim();
      var memberHtml = members.length ? members.map(function (member, i) {
        return '<button class="member" data-member-id="' + esc(member.id) + '" data-member-role="' + esc(member.role || 'member') + '" aria-label="' + esc((member.displayName || member.name) + ' · ' + (member.roleLabel || '成员')) + '" title="' + esc((member.displayName || member.name) + ' · ' + (member.roleLabel || '成员')) + '" onclick="window.v21GroupMemberSheet(\'' + esc(member.id) + '\')">' +
          '<span class="mono">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<span class="photo photo-gray"' + photoStyle(member.avatar) + '></span>' +
          '<span class="serif">' + esc(member.displayName || member.name) + '</span></button>';
      }).join('') : '<p class="list-empty" style="grid-column:1/-1">群内暂无成员。</p>';
      var row = function (i, label, value, onclick) {
        return '<button class="setting-row" data-i="' + i + '"' +
          (label === '置顶聊天' ? ' data-v21-formal-group-pin aria-pressed="' + String(value === '[ 开 ]' || value === '[ ON ]') + '"' : '') + (label!=='置顶聊天'&&(value==='[ 开 ]'||value==='[ 关 ]')?' aria-pressed="'+String(value==='[ 开 ]')+'"':'') +
          ' onclick="' + esc(onclick).replace(/"/g, '&quot;') + '"><span>' + esc(label) + '</span><span class="value">' + esc(value) + '</span></button>';
      };
      var gt = function (key, def, i, label) {
        return row(i, label, (saved[key] === undefined ? def : saved[key]) ? '[ 开 ]' : '[ 关 ]', 'window.r4GroupToggle(\'' + idJs + '\',\'' + key + '\',' + (def ? 'true' : 'false') + ')');
      };
      var gp = function (key, def, i, label, options) {
        var opts = options.map(function (o) { return "'" + String(o).replace(/'/g, "\\'") + "'"; }).join(',');
        return row(i, label, '[ ' + (saved[key] === undefined ? def : saved[key]) + ' ]', 'window.r4GroupPick(\'' + idJs + '\',\'' + key + '\',\'' + label + '\',[' + opts + '])');
      };
      var folder = function (i, title, en, rows, open) {
        return '<div class="folder' + (open ? ' open' : '') + '"><button type="button" class="folder-head" onclick="toggleOpen(this.parentElement)">' +
          '<span class="folder-title"><small>' + i + '</small>' + title + '<small>' + en + '</small></span><span class="folder-sign">+</span></button>' +
          '<div class="drawer"><div>' + rows + '</div></div></div>';
      };
      page.innerHTML = '<header class="nav float"><button onclick="backPage()">[ BACK ]</button><span class="nav-title">Group Settings</span><span></span></header>' +
        '<div class="scroll">' +
        '<div class="moment-cover group-cover"><button id="groupCover" type="button" class="photo ' + cover + '" style="width:100%" onclick="window.v21CycleGroupCover()" aria-label="更换封面"></button></div>' +
        '<div class="group-profile"><button type="button" style="position:relative" onclick="window.v21PickGroupAvatar()" aria-label="更换群头像"><span class="index">G:' + esc(String(id).slice(-3).toUpperCase()) + '</span>' +
        '<div class="photo sheet-photo photo-gray"' + photoStyle(group.avatar) + '></div></button>' +
        '<div><div class="group-name">' + esc(name) + '</div>' +
        '<div class="group-meta">' + (handle ? '@' + esc(handle) + ' · ' : '') + '<button type="button" onclick="window.v21ToggleGroupMembers()">' + members.length + ' MEMBERS</button></div></div></div>' +
        '<div class="pad" style="padding-top:0">' +
        '<div class="section-label"><span>MEMBERS</span><button type="button" id="memberToggle" onclick="window.v21ToggleGroupMembers()">' + members.length + ' <span class="fold-glyph">+</span></button></div>' +
        '<div class="member-window" id="memberWindow"><div class="member-grid">' + memberHtml + '</div></div>' +
        '<div class="member-actions" id="memberActions" inert aria-hidden="true"><button type="button" onclick="window.v21OpenAddGroupMember()">[ + INVITE ]</button><button type="button" onclick="go(\'manage\')">[ − REMOVE ]</button></div>' +
        '<div style="height:30px"></div>' +
        '<div class="section-label"><span>SETTINGS</span><button type="button" onclick="window.v21GroupInfo()">SYSTEM</button></div>' +
        folder('01', '群资料', 'GROUP',
          row('01', '群聊名称', '[' + name + ']', 'window.v21RenameGroup()') +
          row('02', '群公告', '[ ' + (noticeCount ? String(noticeCount).padStart(2, '0') : 'NEW') + ' ]', "go('notices')") +
          row('03', '我在本群的昵称', '[' + (myNick || '未设置') + ']', 'window.v21R4GroupNick()') +
          row('04', '群二维码', '[ QR ]', 'window.v21R4GroupQr()') +
          row('05', '群成员管理', '[ VIEW ]', "go('manage')") +
          row('06', '挂载世界书', '[ VIEW ]', 'window.v21R4GroupWorldbooks()') +
          row('07', '群聊记忆空间', '[ VIEW ]', 'window.v21R4GroupMemory()'), true) +
        folder('02', '通知', 'NOTIFY',
          gt('pinned', false, '01', '置顶聊天') +
          gt('mute', false, '02', '消息免打扰') +
          gp('sound', 'CHIME', '03', '消息提示音', ['CHIME', '跟随全局默认', '静音']) +
          gt('textSnow', true, '04', '文字积雪')) +
        folder('03', '归档', 'ARCHIVE',
          row('01', '查找聊天记录', '[ SEARCH ]', "go('search')") +
          row('02', '共享文件', '[ FILES ]', "go('files')") +
          row('03', '聊天背景', '[ WALLPAPER ]', "go('wallpaper')") +
          row('04', '群相册', '[ VIEW ]', "go('library')") +
          row('05', '导出聊天记录', '[ TXT ]', 'window.v21R4ExportChat()') +
          row('06', '清空聊天记录', '[ CLEAR ]', "window.v21R4Confirm('清空群聊记录？','仅清空当前群聊的本地聊天记录，成员与群资料不会被删除。','clearChat')")) +
        folder('04', '群聊玩法', 'GROUP PLAY',
          row('01', '群聊机制', '[ VIEW ]', "window.groupPlay('mechanism')") +
          row('02', '群主与权限', '[ VIEW ]', "window.groupPlay('owner')") +
          row('03', '成员资料与发言', '[ VIEW ]', 'window.chooseGroupMember(false)') +
          row('04', '成员关系与熟悉度', '[ VIEW ]', 'window.chooseGroupMember(true)')) +
        '<div style="height:24px"></div>' +
        '<button class="danger" onclick="window.v21LeaveGroup()">DELETE AND LEAVE</button>' +
        '<div style="height:40px"></div></div></div>';
      restoreSettingsDrawers(page, priorDrawers);
    }
    window.v21RenderGroupSettings = renderGroupSettings;
    /* 群头像：点击顶部方形头像直接打开系统本地选图，不再弹出 GROUP INFO / LOCAL。
       只更新当前群的 group.avatar，复用群组正式存储；封面与聊天背景仍走各自独立链路。 */
    function readGroupAvatarFile(file) {
      return new Promise(function (resolve, reject) {
        if (!file) return resolve('');
        if (!/^image\//i.test(file.type || '')) return reject(new Error('INVALID_IMAGE'));
        if (Number(file.size || 0) > 12 * 1024 * 1024) return reject(new Error('IMAGE_TOO_LARGE'));
        var reader = new FileReader();
        reader.onerror = function () { reject(new Error('READ_FAILED')); };
        reader.onload = function () {
          var img = new Image();
          img.onerror = function () { reject(new Error('DECODE_FAILED')); };
          img.onload = function () {
            try {
              var maxSide = 720;
              var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
              var scale = Math.min(1, maxSide / Math.max(w, h || 1));
              var canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(w * scale));
              canvas.height = Math.max(1, Math.round(h * scale));
              canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL('image/jpeg', 0.86));
            } catch (_) { resolve(String(reader.result || '')); }
          };
          img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      });
    }
    function syncGroupAvatarViews(group, dataUrl) {
      var id = groupId(group);
      var avatar = String(dataUrl || group.avatar || '');
      try {
        var meta = window.__MAO_V21_META__ && window.__MAO_V21_META__[id];
        if (meta) meta.avatar = avatar;
        var rows = window.__MAO_V21_CONVERSATIONS__ || [];
        var row = rows.find(function (item) { return item && String(item[5]) === id; });
        if (row) row[3] = avatar ? 'v21-avatar:' + id : '';
        var avatars = window.__MAO_V21_AVATARS__;
        if (avatars && typeof avatars.set === 'function' && avatar) avatars.set('v21-avatar:' + id, avatar);
      } catch (_) {}
      try { if (typeof window.renderHome === 'function') window.renderHome(); } catch (_) {}
      try { if (typeof window.__MAO_V21_SYNC_DIRECTORY__ === 'function') window.__MAO_V21_SYNC_DIRECTORY__(); } catch (_) {}
    }
    window.v21PickGroupAvatar = function () {
      var group = activeGroup();
      if (!group) { toast('请先打开群聊'); return; }
      var targetId = groupId(group);
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      input.style.top = '-9999px';
      input.style.width = '1px';
      input.style.height = '1px';
      input.style.opacity = '0';
      document.body.appendChild(input);
      function cleanup() { try { input.remove(); } catch (_) {} }
      input.addEventListener('cancel', cleanup);
      input.onchange = function () {
        var file = input.files && input.files[0];
        if (!file) { cleanup(); return; } // 取消选择：保留原头像
        readGroupAvatarFile(file).then(function (dataUrl) {
          cleanup();
          if (!dataUrl) return;
          var active = activeGroup();
          if (!active || groupId(active) !== targetId) return;
          var updated = updateGroup(targetId, function (g) { g.avatar = dataUrl; });
          if (!updated) { toast('群头像保存失败，请重试'); return; }
          var btn = document.querySelector('#p-groupSettings .group-profile .sheet-photo');
          if (btn) btn.style.backgroundImage = 'url("' + dataUrl.replace(/"/g, '\\"') + '")';
          refreshRuntimeGroup(updated);
          syncGroupAvatarViews(updated, dataUrl);
          toast('群头像已更新');
        }).catch(function () { cleanup(); toast('图片读取失败，请重试'); });
      };
      input.click();
    };
    window.v21SetGroupAvatarForTest = function (dataUrl) {
      var group = activeGroup(); if (!group) return false;
      var updated = updateGroup(groupId(group), function (g) { g.avatar = String(dataUrl || ''); });
      if (!updated) return false;
      refreshRuntimeGroup(updated);
      syncGroupAvatarViews(updated, dataUrl);
      return true;
    };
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
    window.v21OpenGroupPrivate = function (roleIdValue) {
      var group = activeGroup();
      if (!group) { toast('请先打开群聊'); return false; }
      if (String(roleIdValue) === 'me' || String(roleIdValue) === 'user') { toast('不能与本人建立角色私聊'); return false; }
      var raw = r4MemberRaw(group, roleIdValue);
      if (!raw) { toast('成员不存在'); return false; }
      var settings = r4CanonicalSettings(group);
      if (settings.allowPrivateMessages === false) {
        toast('当前群聊已关闭角色私聊');
        return false;
      }
      if (settings.secretIdentity === true || r4MemberSecret(group, raw)) {
        toast('当前群聊私聊入口不可用');
        return false;
      }
      var role = roleById(roleIdValue);
      if (!role) { toast('该成员对应的角色档案已不存在'); return false; }
      closeOverlay();
      if (window.v21OpenConversation) window.v21OpenConversation(role.id, 'role', roleName(role));
      return true;
    };
    window.v21GroupMemberSheet = function (roleIdValue) {
      var group = activeGroup();
      if (String(roleIdValue) === 'me' || String(roleIdValue) === 'user') {
        var selfShown = group ? groupDisplayMembers(group).filter(function (m) { return m.isSelf; })[0] : null;
        var selfInfo = selfProfile();
        var sName = selfShown ? selfShown.name : (String(selfInfo.nickname || selfInfo.name || '').trim() || '我');
        var sHandle = selfShown ? selfShown.handle : '';
        var sRole = selfShown ? selfShown.roleLabel : '成员';
        showOverlay('<div class="sysheader"><span>MEMBER</span><span>YOU</span></div>' +
          '<div class="profile-sheet"><span class="photo small-avatar photo-gray"' + photoStyle(selfShown ? selfShown.avatar : '') + '></span>' +
          '<div><div class="serif" style="font-size:20px">' + esc(sName) + '</div>' +
          '<span class="sub">' + esc(sRole) + (sHandle ? ' · ' + esc(sHandle) : '') + '</span></div></div>' +
          '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">本人账号成员（非 AI 角色）。群主与管理员身份由本群成员关系统一维护。</p>' +
          '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button></div>');
        return;
      }
      var role = roleById(roleIdValue);
      if (!role) { toast('该成员对应的角色档案已不存在'); return; }
      var raw = group ? r4MemberRaw(group, roleIdValue) : null;
      if (group && raw && r4MemberSecret(group, raw)) {
        var alias = r4MemberAlias(group, raw);
        showOverlay('<div class="sysheader"><span>MEMBER</span><span>HIDDEN</span></div>' +
          '<div class="profile-sheet"><span class="photo small-avatar photo-gray"></span>' +
          '<div><div class="serif" style="font-size:20px">' + esc(alias) + '</div>' +
          '<span class="sub">IDENTITY / HIDDEN</span></div></div>' +
          '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">秘密身份仅影响本机群聊展示，不会读取或暴露真实资料。</p>' +
          '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button></div>');
        return;
      }
      var persona = String(role.persona || role.description || role.signature || '').trim();
      showOverlay('<div class="sysheader"><span>MEMBER</span><span>ROLE</span></div>' +
        '<div class="profile-sheet"><span class="photo small-avatar photo-gray"' + photoStyle(role.avatar || role.avatarUrl || role.portrait) + '></span>' +
        '<div><div class="serif" style="font-size:20px">' + esc(roleName(role)) + '</div>' +
        '<span class="sub">' + (function(){ var sh = groupDisplayMembers(group).filter(function (m) { return m.id === String(role.id); })[0]; return esc((sh && sh.roleLabel || '成员') + ' · ') + esc(role.wechatId || role.account || ('ID ' + role.id)); })() + '</span></div></div>' +
        '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0">' + esc(persona.slice(0, 160) || '尚未填写人设简介。') + '</p>' +
        '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button>' +
        '<button class="primary" onclick="window.v21OpenGroupPrivate(\'' + esc(role.id) + '\')">[ 私聊 ]</button></div>');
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
        var roleText = member.roleLabel || (member.owner ? '群主' : member.admin ? '管理员' : '成员');
        var metaText = member.secret ? 'IDENTITY / HIDDEN' : (member.isSelf ? (member.handle ? member.handle + ' · 我' : '我') : (member.handle || 'ROLE'));
        return '<div class="contact" data-v21-manage-member="' + esc(member.id) + '" data-member-role="' + esc(member.role || 'member') + '">' +
          '<button class="contact-head" type="button" onclick="toggleContact(this)">' +
          '<span style="position:relative"><span class="index">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<span class="photo sheet-photo photo-gray"' + photoStyle(member.avatar) + '></span></span>' +
          '<span class="info"><span class="name" style="display:block">' + esc(member.displayName || member.name) + '</span>' +
          '<span class="mono muted">' + esc(metaText) + ' · <span class="role-label">' + esc(roleText) + '</span>' + (member.muted ? ' · 已禁言' : '') + '</span></span>' +
          '<span class="mono muted fold-glyph">⋯</span></button>' +
          '<div class="drawer"><div><div class="contact-actions" style="flex-direction:column;gap:4px">' +
          '<button type="button" onclick="window.v21GroupMemberSheet(\'' + esc(member.id) + '\')">[ 查看资料 ]</button>' +
          (member.isSelf ? '' : '<button type="button" class="accent" onclick="window.v21RemoveGroupMember(\'' + esc(member.id) + '\')">[ 移出群聊 ]</button>') +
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
      if (String(roleIdValue) === 'me' || String(roleIdValue) === 'user') { toast('不能在成员管理中移出本人'); return; }
      var shown = groupDisplayMembers(group).filter(function (m) { return m.id === String(roleIdValue); })[0];
      if (shown && shown.owner) { toast('群主不能被移出群聊，请先转让群主'); return; }
      var role = roleById(roleIdValue);
      var memberLabel = role ? roleName(role) : '该成员';
      if (typeof window.confirmAction === 'function') {
        window.confirmAction('移出群聊？', '确认将「' + memberLabel + '」移出当前群聊？成员资料与历史消息不会被删除。', function () {
          var current = activeGroup(); if (!current) return;
          var rawList = (Array.isArray(current.members) ? current.members : []).filter(function (m) {
            var mid = m && typeof m === 'object' ? String(m.id) : String(m);
            return mid && mid !== 'me' && mid !== 'user';
          });
          var remaining = rawList.filter(function (m) {
            var mid = m && typeof m === 'object' ? String(m.id) : String(m);
            return mid !== String(roleIdValue);
          });
          if (!remaining.length) { toast('群聊至少需要保留一位角色成员'); return; }
          var updated = updateGroup(groupId(current), function (g) {
            g.members = remaining; // 仅重写 AI 角色成员，本人不在 group.members 中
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
        var mh = moment.querySelector('[data-moment-handle]');
        var handle = String(p.wechatId || p.wechat_id || '').trim().replace(/^@+/, '');
        if (mh) { mh.textContent = handle ? '@' + handle : ''; mh.hidden = !handle; }
        var ma = moment.querySelector('.sheet-photo');
        if (ma) {
          var src = safeAvatar(p.avatar || p.avatarUrl || p.portrait);
          ma.style.backgroundImage = src ? 'url(' + JSON.stringify(src) + ')' : '';
        }
        var friends = moment.querySelector('[data-moment-friends]');
        if (friends) friends.textContent = String(roles().length).padStart(2, '0');
      }
      var me = document.querySelector('#p-me .me-hero .name'); if (me) me.textContent = profileName();
      var mh2 = document.querySelector('#p-me .me-hero .mono.muted'); if (mh2 && p.wechatId) mh2.textContent = p.wechatId;
      var ownPhoto = document.querySelector('#p-me .me-portrait .sheet-photo');
      if (ownPhoto) {
        var ownSource = safeAvatar(p.avatar || p.avatarUrl || p.portrait);
        ownPhoto.style.backgroundImage = ownSource ? 'url(' + JSON.stringify(ownSource) + ')' : 'none';
        var ownPhotoOpening = ownPhoto.closest('button');
        if (ownPhotoOpening && !ownPhotoOpening.hasAttribute('data-mao-own-photo-opening')) {
          ownPhotoOpening.setAttribute('data-mao-own-photo-opening', '');
          ownPhotoOpening.addEventListener('click', function (event) {
            var current = profileRaw();
            var src = safeAvatar(current.avatar || current.avatarUrl || current.portrait);
            if (!src || typeof window.imageOverlay !== 'function') return;
            event.stopImmediatePropagation();
            window.imageOverlay('una');
            var photoPreview = document.querySelector('#overlayContent .fullphoto');
            if (!photoPreview) return;
            photoPreview.style.backgroundImage = 'url(' + JSON.stringify(src) + ')';
            photoPreview.setAttribute('data-mao-own-avatar', '');
          }, true);
        }
      }
    }
    // Formal profile photos override only the existing avatar surface. Pair B
    // is a per-conversation asset, not the user's global profile photo.
    var chatPortraitPaint = null;
    function resolvedPortrait(sources) {
      return safeAvatar(sources && (sources.avatar || sources.avatarUrl || sources.avatar_url || sources.portrait));
    }
    function applyPaintedPortrait(node, src) {
      var photo = node.querySelector('.photo');
      if (!photo) return;
      if (src) {
        photo.style.backgroundImage = 'url(' + JSON.stringify(src) + ')';
        photo.setAttribute('data-mao-formal-portrait', '');
      } else if (photo.hasAttribute('data-mao-formal-portrait')) {
        photo.style.removeProperty('background-image');
        photo.removeAttribute('data-mao-formal-portrait');
      }
    }
    function portraitOverrides(roleId) {
      var saved = readJSON(settingStorageKey(roleId), {});
      return (saved && saved.chatPortraitImages) || {};
    }
    function appliedPortraitPairKey(roleId) {
      try {
        var pair = window.RoleAvatarLibrary && window.RoleAvatarLibrary.getChatPairDisplayedUserSelection(roleId);
        return pair && pair.assetId && pair.pairId ? pair.pairId + ':' + pair.assetId : '';
      } catch (_) { return ''; }
    }
    window.v21SaveChatPortraitChoice = function (side, cssImage) {
      var active = activeConversation();
      if (!active || active.type !== 'role' || ['left','right','current'].indexOf(side) < 0) return;
      // The existing photo picker supplies a local Blob URL; never load
      // remote CSS or a preset as an uploaded chat portrait.
      var match = /^url\(['"]?(blob:[^'")]+|data:image\/[^'")]+)['"]?\)$/i.exec(String(cssImage || ''));
      if (!match) return;
      var roleId = String(active.id), pairAtPick = appliedPortraitPairKey(roleId);
      var img = new Image();
      img.onload = function () {
        var current = activeConversation();
        if (!current || current.type !== 'role' || String(current.id) !== roleId ||
            appliedPortraitPairKey(roleId) !== pairAtPick) return;
        try {
          var canvas = document.createElement('canvas');
          var scale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          var saved = readJSON(settingStorageKey(roleId), {});
          if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
          var choices = Object.assign({}, portraitOverrides(roleId));
          choices[side === 'right' ? 'self' : 'role'] = { url: canvas.toDataURL('image/jpeg', .86), pair: pairAtPick };
          saved.chatPortraitImages = choices;
          if (!writeJSON(settingStorageKey(roleId), saved)) throw new Error('storage');
          refreshVisibleChatPortraits();
          toast('聊天头像已保存，仅用于这段对话');
        } catch (_) { toast('聊天头像未保存，请重试'); }
      };
      img.onerror = function () { toast('头像图片未能打开'); };
      img.src = match[1];
    };

    function getChatPortraitDisplay(active, from) {
      var roleId = String(active.id);
      var cached = chatPortraitPaint;
      if (cached && cached.roleId === roleId && Number.isInteger(from)) return cached;
      if (!cached || cached.roleId !== roleId) {
        cached = {roleId: roleId, key: '', pair: '', self: '', role: ''};
        chatPortraitPaint = cached;
      }
      var base = selfProfile(), effective = base;
      try {
        if (window.MaskSystem && typeof window.MaskSystem.getEffectiveProfile === 'function') {
          effective = window.MaskSystem.getEffectiveProfile(base);
        }
      } catch (_) {}
      cached.self = resolvedPortrait(effective);
      cached.role = resolvedPortrait(roleById(roleId) || active.entity);
      var library = window.RoleAvatarLibrary;
      var selection = function () {
        try { return library && library.getChatPairDisplayedUserSelection(roleId); }
        catch (_) { return null; }
      };
      var selected = selection();
      var key = selected && selected.assetId && selected.pairId ? selected.pairId + ':' + selected.assetId : '';
      var overrides = portraitOverrides(roleId);
      cached.ownPick = overrides.self && overrides.self.pair === key ? safeAvatar(overrides.self.url) : '';
      cached.rolePick = overrides.role && overrides.role.pair === key ? safeAvatar(overrides.role.url) : '';
      if (key !== cached.key) {
        cached.key = key;
        cached.pair = '';
        if (key && typeof library.toDataUrl === 'function') {
          var ticket = {};
          cached.ticket = ticket;
          Promise.resolve().then(function () { return library.toDataUrl(selected.assetId); }).then(function (r) {
            var current = activeConversation(), latest = selection();
            if (chatPortraitPaint !== cached || cached.ticket !== ticket ||
                !current || current.type !== 'role' || String(current.id) !== roleId ||
                !latest || latest.assetId !== selected.assetId || latest.pairId !== selected.pairId) return;
            cached.pair = r && r.ok && /^data:image\//i.test(r.value || '') ? safeAvatar(r.value) : '';
            document.querySelectorAll('#chatStream .msg.me .chat-avatar-mini').forEach(function (portrait) {
              applyPaintedPortrait(portrait, cached.pair || cached.self);
              if (cached.ownPick) applyPaintedPortrait(portrait, cached.ownPick);
            });
          }).catch(function () {});
        }
      }
      return cached;
    }
    function refreshVisibleChatPortraits() {
      if (document.querySelector('#p-chat.active')) updateChatChrome();
    }
    window.addEventListener('pageshow', refreshVisibleChatPortraits);
    window.addEventListener('focus', refreshVisibleChatPortraits);
    window.addEventListener('storage', function () { refreshVisibleChatPortraits(); });

    // formal chat chrome
    function updateChatChrome(from) {
      var active = activeConversation();
      if (!active || (Number.isInteger(from) && active.type !== 'role')) return;
      var alias = active.type === 'role' ? chatAliases(active.id) : null;
      var nameEl = document.getElementById('chatName');
      var displayName = (alias && alias.roleAlias) || active.name;
      if (nameEl && nameEl.textContent !== displayName) nameEl.textContent = displayName;
      if (alias) {
        var images = getChatPortraitDisplay(active, from);
        var paintPortrait = function (portrait, row) {
          var mine = row.classList.contains('me');
          applyPaintedPortrait(portrait, mine ? images.pair || images.self : images.role);
          var chosen = mine ? images.ownPick : images.rolePick;
          if (chosen) applyPaintedPortrait(portrait, chosen);
          var remark = mine ? alias.myAlias : alias.roleAlias;
          var base = mine ? '我的头像' : '角色头像';
          portrait.setAttribute('aria-label', remark ? base + '：' + remark : base);
          if (remark) portrait.title = remark;
          else portrait.removeAttribute('title');
        };
        var stream = document.getElementById('chatStream');
        if (stream && Number.isInteger(from)) {
          // Keep append-only rendering cheap: walk back over only new rows.
          for (var row = stream.lastElementChild; row; row = row.previousElementSibling) {
            if (!row.hasAttribute('data-archive-message')) continue;
            if (Number(row.dataset.archiveMessage) < from) break;
            var portrait = row.querySelector('.chat-avatar-mini');
            if (portrait) paintPortrait(portrait, row);
          }
        } else if (stream) {
          stream.querySelectorAll('[data-archive-message] .chat-avatar-mini').forEach(function (portrait) {
            paintPortrait(portrait, portrait.closest('[data-archive-message]'));
          });
        }
      }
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

    // Group archive is a read-only projection of existing group attachments.
    // The signed sample layout remains untouched; never present demo rows as live files.
    function groupArchiveContext(owner, scope) {
      if (!owner || owner.type !== 'group' || activeConversation() !== owner ||
          !scope?.ready || !scope.accountId || window.__MAO_ACCOUNT_SCOPE__ !== scope) return null;
      var group = groupById(owner.id);
      return group && !['left','declined'].includes(group.userMembership) ? group : null;
    }
    function groupArchiveRecords(owner, scope) {
      if (!groupArchiveContext(owner, scope)) return [];
      var records = readJSON('chat_history_' + owner.id, []);
      return Array.isArray(records) ? records.filter(function(m) {
        return m && m.mid && !m.hidden && !m.hiddenInV21 && !m.deleted && !m.recalled && !m.privateRoleId &&
          m.mode !== 'date' && !['private','role_only','hidden'].includes(m.visibility) &&
          (!m.groupId || String(m.groupId) === String(owner.id));
      }) : [];
    }
    function groupArchiveAuthor(m, group) {
      var member = (Array.isArray(group.members)?group.members:[]).find(function(r) { return r && String(r.id) === String(m.memberId || m.senderId || ''); });
      if (m.role === 'user' || m.from === 'me') return m.userName || m.authorName || profileName() || '我';
      if (member) return runtime.isGroupMemberSecret(group, member) ? runtime.groupMemberAlias(group, member) : (m.name || member.name || '群成员');
      return '群成员';
    }
    function groupFileArchiveRows(owner, scope) {
      var group = groupArchiveContext(owner, scope);
      if (!group) return [];
      return groupArchiveRecords(owner, scope).filter(function(m) {
        return m.type === 'file' && m.file && typeof m.file.name === 'string';
      }).map(function(m) {
        return { mid: String(m.mid), author: groupArchiveAuthor(m,group), file: Object.assign({},m.file,{assetId:m.file.assetId||m.fileAssetId||''}) };
      });
    }
    function groupImageArchiveRows(owner, scope) {
      var group = groupArchiveContext(owner, scope);
      if (!group) return [];
      return groupArchiveRecords(owner, scope).filter(function(m) {
        return m.type === 'image';
      }).map(function(m) {
        return { mid:String(m.mid), author:groupArchiveAuthor(m,group), assetId:String(m.photoAssetId||''), photo:String(m.image||m.photo||m.url||m.img||'') };
      });
    }
    function archiveImageSource(value) {
      return /^data:image\/(?:jpeg|png|webp|gif|avif|bmp);base64,[a-z0-9+/=\s]+$/i.test(value || '') ? value : '';
    }
    var libraryPreview = null, librarySelection = null;
    function libraryRowStillValid(owner,scope,account,row) {
      if (!document.querySelector('#p-library.active') || scope?.accountId !== account) return false;
      var fresh = groupImageArchiveRows(owner,scope).find(function(x){return x.mid===row.mid;});
      return !!fresh && fresh.assetId===row.assetId && fresh.photo===row.photo && fresh.author===row.author;
    }
    function closeStaleLibraryPreview() {
      if (libraryPreview && !libraryPreview.valid()) {
        if (document.querySelector('#overlay.active #groupArchiveImage')) closeOverlay();
        libraryPreview=null;
      }
    }
    window.addEventListener('storage',closeStaleLibraryPreview);
    window.addEventListener('mao:conversation-open',closeStaleLibraryPreview);
    window.addEventListener('focus',closeStaleLibraryPreview);
    function paintGroupLibrary() {
      var page=document.getElementById('p-library'), host=page?.querySelector('.scroll');
      if (!host) return;
      var owner=activeConversation(),scope=window.__MAO_ACCOUNT_SCOPE__,account=scope?.accountId;
      var images=groupImageArchiveRows(owner,scope),files=groupFileArchiveRows(owner,scope);
      librarySelection=null;
      host.replaceChildren();
      function heading(text) {
        var el=document.createElement('div');el.className='section-label';
        var span=document.createElement('span');span.textContent=text;el.appendChild(span);host.appendChild(el);
      }
      function empty(text) {var p=document.createElement('p');p.className='list-empty';p.textContent=text;host.appendChild(p);}
      heading('IMAGES / '+images.length);
      if(!images.length)empty('暂无群聊图片');
      images.forEach(function(row,index){
        var item=document.createElement('button');item.type='button';item.className='search-result';item.dataset.groupArchiveImage=row.mid;
        item.innerHTML='<span><span class="mono muted">'+String(index+1).padStart(2,'0')+'</span>　'+esc(row.author)+' · 图片</span><span>[ IMG ]</span>';
        item.onclick=async function(){
          var ticket={};librarySelection=ticket;
          var valid=function(){return librarySelection===ticket&&libraryRowStillValid(owner,scope,account,row);};
          if(!valid()){paintGroupLibrary();return;}
          var url=archiveImageSource(row.photo);
          if(row.assetId&&typeof runtime.mediaDataUrl==='function')try{url=archiveImageSource(await runtime.mediaDataUrl(row.assetId))||url;}catch(_){}
          if(!valid()){if(librarySelection===ticket&&document.querySelector('#p-library.active'))paintGroupLibrary();return;}
          showOverlay('<div class="sysheader"><span>IMAGES</span><span>'+esc(row.author)+'</span></div><div id="groupArchiveImage"></div><div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button></div>');
          var content=document.getElementById('groupArchiveImage');
          if(url){var img=document.createElement('img');img.alt='群聊图片';img.style.cssText='display:block;width:100%;max-height:60dvh;object-fit:contain';img.src=url;content.appendChild(img);}
          else{var p=document.createElement('p');p.className='sub';p.textContent='图片暂不可读取';content.appendChild(p);}
          libraryPreview={valid:valid};
        };
        host.appendChild(item);
      });
      var gap=document.createElement('div');gap.style.height='30px';host.appendChild(gap);
      heading('DOCUMENTS / '+files.length);
      if(!files.length)empty('暂无共享文件');
      files.forEach(function(row){
        var item=document.createElement('button');item.type='button';item.className='search-result';item.dataset.groupArchiveDocument=row.mid;
        item.innerHTML='<span>'+esc(row.file.name)+'</span><span>[ '+esc(row.file.kind||'FILE')+' ]</span>';
        item.onclick=function(){
          if(!groupArchiveContext(owner,scope)||scope.accountId!==account||!groupFileArchiveRows(owner,scope).some(function(x){return x.mid===row.mid;})){paintGroupLibrary();return;}
          window.go('files');
          var target=Array.from(document.querySelectorAll('#p-files .file-row')).find(function(x){return x.dataset.groupArchiveFile===row.mid;});
          if(target)target.click();
        };
        host.appendChild(item);
      });
      var add=page.querySelector('.nav button:last-child');
      if(add){add.disabled=!groupArchiveContext(owner,scope);add.onclick=function(){
        if(!groupArchiveContext(owner,scope)||scope.accountId!==account)return;
        showOverlay('<div class="sysheader"><span>ARCHIVE</span><span>ADD</span></div><p class="sub">新增图片将通过当前群聊发送并存入相册。</p><div class="actions"><button onclick="closeOverlay()">[ CANCEL ]</button><button id="groupArchiveAdd">[ 选图 ]</button></div>');
        document.getElementById('groupArchiveAdd').onclick=function(){
          closeOverlay();
          if(!groupArchiveContext(owner,scope)||scope.accountId!==account||!document.querySelector('#p-library.active'))return;
          window.go('chat');window.pickChatPhoto(false);
        };
      };}
    }
    function paintGroupFileArchive() {
      var host = document.querySelector('#p-files .scroll > .pad');
      if (!host) return;
      var owner = activeConversation(), scope = window.__MAO_ACCOUNT_SCOPE__, account = scope?.accountId;
      var rows = groupFileArchiveRows(owner, scope);
      var count = document.querySelector('#p-files .hero-title small');
      if (count) count.textContent = 'SHARED FILES / ' + String(rows.length).padStart(2,'0');
      host.replaceChildren();
      if (!rows.length) { var empty = document.createElement('p'); empty.className = 'list-empty'; empty.textContent = '暂无共享文件'; host.appendChild(empty); return; }
      rows.forEach(function(row,index){
        var f=row.file, size=Number(f.size)||0, item=document.createElement('button');
        item.type='button';item.className='file-row';item.dataset.groupArchiveFile=row.mid;
        item.innerHTML='<span class="file-meta"><span>F-'+String(index+1).padStart(2,'0')+'</span><span>'+esc(window.chatFileSize(size))+'</span></span><div class="file-name">'+esc(f.name)+'</div><span class="file-footer"><span>POSTED BY: '+esc(row.author)+'</span><span class="file-type">[ '+esc(f.kind||'FILE')+' ]</span></span>';
        item.onclick=async function(){
          function live(){return document.querySelector('#p-files.active')&&scope.accountId===account&&groupFileArchiveRows(owner,scope).find(function(x){return x.mid===row.mid;});}
          var fresh=live();
          if(!fresh||JSON.stringify(fresh.file)!==JSON.stringify(f)){paintGroupFileArchive();return;}
          var url=typeof f.url==='string'?f.url:'';
          if(f.assetId&&typeof runtime.mediaDataUrl==='function')try{url=await runtime.mediaDataUrl(f.assetId)||url;}catch(_){}
          fresh=live();
          if(!fresh||JSON.stringify(fresh.file)!==JSON.stringify(f)){if(document.querySelector('#p-files.active'))paintGroupFileArchive();return;}
          // Local attachment downloads only. Never navigate to a stored remote or script URL.
          var downloadable=/^data:[^,]*,/i.test(url);
          showOverlay('<div class="sysheader"><span>FILE ARCHIVE</span><span>'+esc(f.kind||'FILE')+'</span></div><p class="serif" style="overflow-wrap:anywhere;line-height:1.8">'+esc(f.name)+'</p><p class="sub">'+esc(window.chatFileSize(size))+'</p>'+(f.created&&typeof f.text==='string'?'<div class="chat-file-content">'+esc(f.text)+'</div>':'')+(downloadable?'<a class="chat-file-download" href="'+esc(url)+'" download="'+esc(f.name)+'">[ 保存文件 ]</a>':'<p class="sub">附件暂不可读取</p>')+'<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button></div>');
          var link=document.querySelector('#overlay .chat-file-download');
          if(link)link.addEventListener('click',function(event){var latest=live();if(!latest||JSON.stringify(latest.file)!==JSON.stringify(f)){event.preventDefault();closeOverlay();paintGroupFileArchive();}});
        };
        host.appendChild(item);
      });
    }

    // Wrap routes after bridge installs; chains keep earlier behaviors.
    var prevRoute = window.renderRoute;
    window.renderRoute = function (page) {
      var result;
      // 原稿部分演示页在群聊/无演示成员时会抛错；先完成本页正式渲染，保证路由不被旧逻辑阻断。
      if (page === 'composeMoment') { try { window.renderMomentRoles(); } catch (_) {} }
      if (page === 'chatSettings') window.v21RenderChatSettings();
      if (page === 'groupSettings') window.v21RenderGroupSettings();
      if (page === 'manage') window.v21RenderManage();
      if (page === 'notices') window.v21RenderNotices();
      if (page === 'settings') window.v21RenderFormalSettings();
      if (page === 'moments') syncProfileHeaders();
      if (page === 'me') syncProfileHeaders();
      if (page === 'chat') updateChatChrome();
      try { result = prevRoute ? prevRoute.apply(this, arguments) : undefined; } catch (error) { console.warn('[V21 formal route]', page, error && error.message); }
      // 原稿渲染可能覆盖 chatSettings；再写一次正式内容。
      if (page === 'chatSettings') window.v21RenderChatSettings();
      if (page === 'files') paintGroupFileArchive();
      if (page === 'library') paintGroupLibrary();
      closeStaleLibraryPreview();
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
    // These R21 change listeners also call their private demo sync directly.
    // Repaint the existing formal identity after that synchronous dispatch.
    window.addEventListener('mao:chat-setting-change', function (event) {
      var detail = event && event.detail;
      var active = activeConversation();
      if (!detail || !active || active.type !== 'role' || String(active.id) !== String(detail.id) ||
          ['autoChat', 'multiBubble', 'chatAvatar'].indexOf(detail.key) < 0 ||
          !document.querySelector('#p-chatSettings.active')) return;
      paintSelfCard();
    });
    var prevRenderChat = window.renderChat;
    window.renderChat = function () {
      var result = prevRenderChat ? prevRenderChat.apply(this, arguments) : undefined;
      var from = arguments[0] && arguments[0].from;
      updateChatChrome(from);
      if (!Number.isInteger(from) && !arguments[0]?.older && !arguments[0]?.mediaRows && !arguments[0]?.anchorMid) restoreChatReturnState();
      return result;
    };
    // 离开聊天页前保存当前草稿，返回桌面或进入其它页面后再次打开仍可恢复。
    var msgInput = document.getElementById('messageInput');
    var watchedStream=document.getElementById('chatStream');
    if(watchedStream) {
      watchedStream.addEventListener('scroll',invalidateDraftGeometry,{passive:true});
      watchedStream.addEventListener('load',invalidateDraftGeometry,true);
      if(window.MutationObserver){
        draftStreamChanges=new MutationObserver(invalidateDraftGeometry);
        draftStreamChanges.observe(watchedStream,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style','hidden','open','src']});
      }
      if(window.ResizeObserver)new ResizeObserver(invalidateDraftGeometry).observe(watchedStream);
      window.addEventListener('resize',invalidateDraftGeometry,{passive:true});
      if(window.visualViewport)window.visualViewport.addEventListener('resize',invalidateDraftGeometry,{passive:true});
      if(document.fonts?.addEventListener)document.fonts.addEventListener('loadingdone',invalidateDraftGeometry);
    }
    if(msgInput)msgInput.addEventListener('input',function(){saveChatReturnState(true);});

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
    // 兼容旧签收附件契约：小载荷在 assetId 之外保留原 data URL 镜像（绝不保存 blob URL）；
    // 大媒体只存 assetId，由 IndexedDB 媒体仓储负责持久化，避免占满 localStorage。
    var LEGACY_IMAGE_MIRROR_MAX = 64000;
    var LEGACY_FILE_MIRROR_MAX = 180000;
    function legacyMediaMirror(url, max) {
      return typeof url === 'string' && url && url.length <= max ? url : '';
    }
    window.pickChatPhoto = function (camera) {
      closeMatrix();
      var owner=runtime.current(), ownerScope=window.__MAO_ACCOUNT_SCOPE__,ownerAccount=ownerScope&&ownerScope.accountId;
      function sameOwner(){var now=runtime.current();return !!owner&&now===owner&&window.__MAO_ACCOUNT_SCOPE__===ownerScope&&(!ownerScope||(ownerScope.ready===true&&ownerScope.accountId===ownerAccount));}
      var input = document.createElement('input');
      input.type = 'file'; input.accept = 'image/*';
      if (camera) input.setAttribute('capture', 'environment');
      input.style.display = 'none';
      document.body.appendChild(input);
      input.onchange = function () {
        var file = input.files && input.files[0];
        input.remove();
        if (!file || !sameOwner()) return;
        if (!String(file.type || '').startsWith('image/')) { toast('请选择图片文件'); return; }
        compressImage(file, 960).then(function (dataUrl) {
          if(!sameOwner())return {ok:false,silence:true};
          if (!dataUrl) throw new Error('EMPTY_IMAGE');
          // 优先写入正式 IndexedDB 媒体仓储，历史只保留 assetId；旧 data URL 路径仅作仓储不可用兜底。
          var prepare = typeof runtime.prepareOutgoingMedia === 'function'
            ? runtime.prepareOutgoingMedia(dataUrl, 'image/jpeg')
            : Promise.resolve({ ok: false, code: 'MEDIA_UNAVAILABLE' });
          return prepare.then(function (prepared) {
            if(!sameOwner()){
              if(prepared?.ok && window.__MAO_ACCOUNT_SCOPE__===ownerScope && (!ownerScope||ownerScope.accountId===ownerAccount))runtime.releasePreparedMedia(prepared).catch(function(){});
              return {ok:false,silence:true};
            }
            if (!prepared || !prepared.ok) {
              if (dataUrl.length > 1500000) {
                return { ok: false, silence: true };
              }
              return runtime.appendOutgoing({ type: 'image', photo: dataUrl, text: '[图片]' });
            }
            return runtime.appendOutgoing({
              type: 'image', mid: prepared.mid,
              photo: legacyMediaMirror(dataUrl, LEGACY_IMAGE_MIRROR_MAX),
              photoAssetId: prepared.assetId, text: '[图片]'
            }).then(function (saved) {
              if (!saved || saved.ok === false) {
                if (typeof runtime.releasePreparedMedia === 'function') runtime.releasePreparedMedia(prepared).catch(function () {});
                return saved;
              }
              return saved;
            }).catch(function (err) {
              if (typeof runtime.releasePreparedMedia === 'function') runtime.releasePreparedMedia(prepared).catch(function () {});
              throw err;
            });
          });
        }).then(function (saved) {
          if (!saved || saved.ok === false) {
            if (!saved || !saved.silence) toast('图片未保存，请重试');
          }
        }).catch(function () { toast('图片读取失败，未发送'); });
      };
      input.click();
    };
    var livePhotoEditor=null,livePhotoPlayback=null,pendingLiveRefresh=null;
    window.releaseChatLivePhoto=function(){
      var item=livePhotoPlayback;livePhotoPlayback=null;
      if(item){item.video.pause();item.video.removeAttribute('src');item.video.load();if(item.url)URL.revokeObjectURL(item.url);}
      if(livePhotoEditor){livePhotoEditor.cancelled=true;livePhotoEditor=null;}
    };
    document.addEventListener('visibilitychange',function(){if(document.hidden&&livePhotoPlayback)closeOverlay();else if(!document.hidden&&pendingLiveRefresh){var ctx=pendingLiveRefresh;pendingLiveRefresh=null;if(ctx.active())runtime.refresh?.();}});
    window.addEventListener('pagehide',window.releaseChatLivePhoto);
    window.addEventListener('mao:conversation-open',function(){if(livePhotoEditor||livePhotoPlayback)closeOverlay();});
    window.pickChatLivePhoto=function(){
      var ctx=runtime.captureLivePhotoContext?.();if(!ctx){toast('动态照片暂不可用');return;}
      showOverlay('<div class="sysheader"><span>LIVE PHOTO</span><span>LOCAL</span></div>'+
        '<div id="chatLivePhotoPicker" class="live-photo-picker"><p class="sub">安卓可选一张标准JPEG动态照片原文件，或手动选择照片与对应0.5–6秒 MP4/MOV（照片≤8MB，视频≤12MB）。苹果网页相册未必提供原生配对。</p>'+
        '<label class="archive-field">安卓原始动态照片<input id="chatLiveMotionFile" type="file" accept="image/jpeg,.jpg,.jpeg"></label>'+
        '<span class="sub">或手动配对</span>'+
        '<label class="archive-field">照片<input id="chatLiveCover" type="file" accept="image/jpeg,image/png,image/webp"></label>'+
        '<label class="archive-field">短视频<input id="chatLiveClip" type="file" accept="video/mp4,video/quicktime,.mov,.mp4"></label>'+
        '<p id="chatLivePhotoError" class="sub" role="status"></p></div>'+
        '<div class="actions"><button class="close" onclick="closeOverlay()">[ CANCEL ]</button><button id="chatLiveSend" onclick="sendChatLivePhoto()">[ SEND ]</button></div>');
      livePhotoEditor={ctx:ctx,cancelled:false,busy:false};
    };
    window.sendChatLivePhoto=async function(){
      var editor=livePhotoEditor,photo=document.getElementById('chatLiveCover'),clip=document.getElementById('chatLiveClip'),original=document.getElementById('chatLiveMotionFile'),error=document.getElementById('chatLivePhotoError'),btn=document.getElementById('chatLiveSend');
      if(!editor||editor.busy||!photo||!clip||!original||!error)return;
      var file=original.files[0];
      if(file&&(photo.files[0]||clip.files[0])){error.textContent='请选择一种方式：原始动态照片或手动配对。请取消后重新选择。';return;}
      if(!file&&(!photo.files[0]||!clip.files[0])){error.textContent='请选择安卓原始动态照片，或照片和对应短视频。';return;}
      var owns=function(){return livePhotoEditor===editor&&!editor.cancelled&&editor.ctx.active()&&document.getElementById('chatLivePhotoPicker')&&document.getElementById('overlay').classList.contains('active');};
      editor.busy=true;photo.disabled=clip.disabled=original.disabled=btn.disabled=true;error.textContent='保存中…';
      try{
        var outcome=await runtime.sendLivePhoto(editor.ctx,photo.files[0],clip.files[0],owns,file);
        if(outcome?.ok){if(livePhotoEditor===editor){if(!owns())pendingLiveRefresh=editor.ctx;closeOverlay();}return;}
        if(!owns()){if(livePhotoEditor===editor&&error.isConnected)error.textContent='未发送：操作已暂停，返回后可重试。';return;}
        error.textContent=file&&/^MOTION_/.test(outcome?.code||'')?'未发送：原文件不是支持的标准JPEG动态照片，请尝试原图下载或手动配对。':'未发送：请检查配对、时长、文件格式或本机存储后重试。';
      }catch(e){if(livePhotoEditor===editor&&error.isConnected)error.textContent='未发送：照片或短视频无法读取，可重试。';}
      finally{if(livePhotoEditor===editor&&btn.isConnected){editor.busy=false;photo.disabled=clip.disabled=original.disabled=btn.disabled=false;}}
    };
    window.openChatLivePhoto=async function(index){
      var message=currentViewMessage(index),ctx=runtime.captureLivePhotoContext?.();
      if(!ctx||!message?.mid||!window.MaoLivePhoto?.descriptor(message.livePhoto))return;
      showOverlay('<div class="sysheader"><span>LIVE PHOTO</span><span>LOCAL</span></div><video id="chatLiveVideo" class="live-photo-player" controls playsinline preload="none"></video><p class="sub" id="chatLivePlaybackStatus">读取中…</p><div class="actions"><button class="close" onclick="closeOverlay()">[ CLOSE ]</button></div>');
      var video=document.getElementById('chatLiveVideo'),entry={video:video,url:'',ctx:ctx};livePhotoPlayback=entry;
      var status=document.getElementById('chatLivePlaybackStatus');
      try{
        var blob=await runtime.chatLivePhotoBlob(ctx,message.mid);
        if(livePhotoPlayback!==entry||!ctx.active()||!video.isConnected||!document.getElementById('overlay').classList.contains('active'))return;
        if(!blob){status.textContent='短视频不可用，原照片仍可保留。';return;}
        entry.url=URL.createObjectURL(blob);video.src=entry.url;status.textContent='点击播放 · '+(message.livePhoto.durationMs/1000)+' 秒';
      }catch(e){if(livePhotoPlayback===entry)status.textContent='动态照片暂不可播放。';}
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
      var prepare = typeof runtime.prepareOutgoingMedia === 'function'
        ? runtime.prepareOutgoingMedia(dataUrl, 'text/plain') : Promise.resolve({ ok: false });
      prepare.then(function (prepared) {
        if (prepared && prepared.ok) {
          return runtime.appendOutgoing({
            type: 'file', mid: prepared.mid,
            file: {
              name: name, size: text.length, kind: 'TXT',
              url: legacyMediaMirror(dataUrl, LEGACY_FILE_MIRROR_MAX),
              assetId: prepared.assetId, created: true, text: text
            }
          }).then(function (saved) {
            if (!saved || saved.ok === false) {
              if (typeof runtime.releasePreparedMedia === 'function') runtime.releasePreparedMedia(prepared).catch(function () {});
              return saved;
            }
            return saved;
          }).catch(function (err) {
            if (typeof runtime.releasePreparedMedia === 'function') runtime.releasePreparedMedia(prepared).catch(function () {});
            throw err;
          });
        }
        return runtime.appendOutgoing({ type: 'file', file: { name: name, size: text.length, kind: 'TXT', url: dataUrl, created: true, text: text } });
      }).then(function (saved) {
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
        if (file.size > 5 * 1024 * 1024) { toast('文件超过 5MB，未发送'); return; }
        readFileAsDataURL(file).then(function (dataUrl) {
          var kind = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 12);
          var prepare = typeof runtime.prepareOutgoingMedia === 'function'
            ? runtime.prepareOutgoingMedia(dataUrl, file.type || 'application/octet-stream')
            : Promise.resolve({ ok: false });
          return prepare.then(function (prepared) {
            if (prepared && prepared.ok) {
              return runtime.appendOutgoing({
                type: 'file', mid: prepared.mid,
                file: {
                  name: file.name, size: file.size, kind: kind,
                  url: legacyMediaMirror(dataUrl, LEGACY_FILE_MIRROR_MAX),
                  assetId: prepared.assetId, created: false
                }
              }).then(function (saved) {
                if (!saved || saved.ok === false) {
                  if (typeof runtime.releasePreparedMedia === 'function') runtime.releasePreparedMedia(prepared).catch(function () {});
                  return saved;
                }
                return saved;
              }).catch(function (err) {
                if (typeof runtime.releasePreparedMedia === 'function') runtime.releasePreparedMedia(prepared).catch(function () {});
                throw err;
              });
            }
            if (file.size > 360 * 1024) {
              toast('文件超过本地聊天存储上限，未发送');
              return { ok: false, silence: true };
            }
            return runtime.appendOutgoing({ type: 'file', file: { name: file.name, size: file.size, kind: kind, url: dataUrl, created: false } });
          });
        }).then(function (saved) {
          if (!saved || saved.ok === false) {
            if (!saved || !saved.silence) toast('文件未保存，请重试');
          }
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
    var restoringGroupCall=false;
    function resumeMinimizedGroupCall(){var resume=window.MaoGroupCallResume?.read(),owner=runtime.current?.();if(!restoringGroupCall&&resume&&owner?.type==='group'&&String(owner.id)===resume.cid&&runtime.callAccountId?.()===resume.account){restoringGroupCall=true;Promise.resolve(startFormalGroupCall(owner,resume)).finally(function(){restoringGroupCall=false;});}}
    window.addEventListener('mao:conversation-open',resumeMinimizedGroupCall);
    setTimeout(resumeMinimizedGroupCall,0);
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
    /* ===== 第五轮 P0-08：心声默认隐藏，仅按需从原稿入口点开并逐字解密 ===== */
    var innerVoiceState = { timer: 0, mid: '', text: '' };
    function clearInnerVoiceTimer() {
      if (innerVoiceState.timer) {
        clearInterval(innerVoiceState.timer);
        innerVoiceState.timer = 0;
      }
    }
    window.__maoInnerVoiceClear = clearInnerVoiceTimer;
    var prevCloseOverlayVoice = window.closeOverlay;
    window.closeOverlay = function () {
      clearInnerVoiceTimer();
      innerVoiceState.mid = '';
      innerVoiceState.text = '';
      return typeof prevCloseOverlayVoice === 'function' ? prevCloseOverlayVoice.apply(this, arguments) : undefined;
    };
    window.showInnerVoice = function (index) {
      var message = currentViewMessage(index);
      if (!message || message.from !== 'them') {
        copiedToast('这条消息没有可解密的心声');
        return;
      }
      var text = typeof message.innerVoice === 'string' && message.innerVoice.trim()
        ? message.innerVoice.trim()
        : '';
      if (!text && runtime && typeof runtime.heartForMessage === 'function') {
        text = String(runtime.heartForMessage(message) || '').trim();
      }
      clearInnerVoiceTimer();
      if (typeof window.closeOverlay === 'function') window.closeOverlay();
      innerVoiceState.mid = String(message.mid || '');
      innerVoiceState.text = text;
      if (!text) {
        showOverlay('<div class="sysheader"><span>INNER VOICE</span><span>ARCHIVE</span></div>' +
          '<p class="b1-hint r20-inner-empty">暂无心声记录。</p>' +
          '<button class="close" type="button" onclick="closeOverlay()">[ CLOSE ]</button>');
        return;
      }
      showOverlay('<div class="sysheader"><span>INNER VOICE</span><span>ARCHIVE</span></div>' +
        '<button type="button" class="inner-hint" onclick="decryptSpecial()">TAP TO DECRYPT INNER VOICE</button>' +
        '<div class="inner-voice" id="specialVoice" role="button" tabindex="0" aria-label="解密角色心声" ' +
        'onclick="decryptSpecial()" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();decryptSpecial()}">******</div>' +
        '<button class="close" type="button" onclick="closeOverlay()">[ CLOSE ]</button>');
      var voiceEl = document.getElementById('specialVoice');
      if (voiceEl) { voiceEl.setAttribute('data-inner-state', 'hidden'); voiceEl.setAttribute('aria-expanded', 'false'); }
    };
    window.decryptSpecial = function () {
      clearInnerVoiceTimer();
      var el = document.getElementById('specialVoice');
      if (!el) return;
      var text = innerVoiceState.text;
      if (!text) { el.textContent = '暂无心声记录。'; return; }
      el.textContent = '';
      el.setAttribute('data-inner-state', 'decrypting');
      el.setAttribute('aria-expanded', 'true');
      var cursor = 0;
      var captureText = text;
      innerVoiceState.timer = setInterval(function () {
        if (!el.isConnected || !document.getElementById('overlay') ||
            !document.getElementById('overlay').classList.contains('active') ||
            innerVoiceState.text !== captureText || cursor >= captureText.length) {
          clearInnerVoiceTimer();
          if (el.isConnected && cursor >= captureText.length) {
            el.setAttribute('data-inner-state', 'decrypted');
          }
          return;
        }
        el.textContent += captureText.charAt(cursor++);
      }, 50);
    };
    window.addEventListener('hashchange', clearInnerVoiceTimer);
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
    function setTranslationHiddenFormal(index, hidden) {
      var message = currentViewMessage(index);
      if (!message || !message.translation) return;
      if (runtime && message.mid && typeof runtime.setTranslationHidden === 'function') {
        runtime.setTranslationHidden(message.mid, hidden, message.bubbleIndex, message.legacyBubbleCount).then(function (res) {
          if (!res || res.ok === false) { copiedToast('译文状态未保存，请重试'); return; }
          // The formal mutation has already refreshed the committed view.
        }).catch(function () { copiedToast('译文状态未保存，请重试'); });
        return;
      }
      message.translationHidden = hidden === true;
      try { runtime.refresh(); } catch (_) {}
    }
    window.toggleChatTranslation = function (index) {
      var message = currentViewMessage(index);
      if (!message || !message.translation) return;
      setTranslationHiddenFormal(index, !message.translationHidden);
    };
    function translateFormal(index, requestedTarget) {
      var message = currentViewMessage(index);
      if (!message || !message.text) { auditUnavailable('翻译', '这条消息没有可翻译的文字。'); return; }
      if (requestedTarget === 'YUE' && Number(message.legacyBubbleCount) > 1) { copiedToast('旧版合并消息暂不支持指定粤语译文，原译文保留'); return; }
      if (message.translation && (!requestedTarget || message.translationLanguage === requestedTarget)) {
        setTranslationHiddenFormal(index, !message.translationHidden);
        copiedToast(message.translationHidden ? '已展开译文' : '已收起译文');
        return;
      }
      if (!runtime || typeof runtime.translateText !== 'function') { auditUnavailable('翻译', '翻译服务尚未接入当前项目。'); return; }
      // Manual translation keeps the old two-way behaviour: foreign text is
      // translated to Chinese, Chinese text to English. Automatic translation
      // (below) stays foreign -> Chinese only.
      var translateTarget = requestedTarget || 'ZH';
      if (!requestedTarget && typeof runtime.needsChineseTranslation === 'function' && !runtime.needsChineseTranslation(message.text, 'ZH')) {
        if (typeof runtime.isChineseText === 'function' && runtime.isChineseText(message.text)) {
          translateTarget = 'EN';
        } else {
          if (typeof runtime.noteTranslationSkipped === 'function') runtime.noteTranslationSkipped(message.text, 'ZH');
          copiedToast('原文已是中文，无需翻译');
          return;
        }
      }
      copiedToast('正在翻译…');
      var activeAtStart = activeConversation();
      var cidAtStart = activeAtStart ? String(activeAtStart.id) : '';
      var accountAtStart = r5AccountScope();
      var scopeAtStart = window.__MAO_ACCOUNT_SCOPE__;
      var textAtStart = message.text, oldTranslation = message.translation, oldLanguage = message.translationLanguage;
      function translationRouteCurrent() {
        var owner = activeConversation();
        return owner && String(owner.id) === cidAtStart && owner.type === activeAtStart.type && r5AccountScope() === accountAtStart && window.__MAO_ACCOUNT_SCOPE__ === scopeAtStart;
      }
      runtime.translateText(textAtStart, translateTarget).then(function (result) {
        if (result && result.skipped && result.code === 'SAME_LANGUAGE') {
          copiedToast(translateTarget === 'YUE' ? '原文已是粤语，无需翻译' : '原文已是中文，无需翻译');
          return;
        }
        if (!result || result.ok === false || !result.text) {
          if (result && result.code === 'MISSING_API_KEY') auditUnavailable('翻译服务', '还没有配置可用的 API Key，无法生成译文。原文已保留。');
          else auditUnavailable('翻译服务', '翻译失败，原文未修改，请稍后重试。');
          return;
        }
        if (!activeAtStart || !translationRouteCurrent()) return;
        if (result.text.trim() === String(textAtStart).trim()) { copiedToast('原文无需转换，原译文保留'); return; }
        if (message.mid && typeof runtime.saveTranslation === 'function') {
          var save = Number(message.legacyBubbleCount) > 1 && typeof runtime.saveBubbleTranslation === 'function'
            ? runtime.saveBubbleTranslation(message.mid, message.bubbleIndex,
                message.legacyBubbleCount, result.text, translateTarget, textAtStart, {routeGuard:translationRouteCurrent})
            : runtime.saveExplicitTranslation(message.mid, result.text, translateTarget, textAtStart, oldTranslation, oldLanguage, {routeGuard:translationRouteCurrent});
          return save.then(function (saved) {
            if (!saved || saved.ok === false) { auditUnavailable('翻译服务', '译文未能保存，原文未修改。'); return; }
            // saveTranslation already refreshed the committed message.
            copiedToast('已翻译');
          });
        }
        message.translation = result.text; message.translationHidden = false;
        try { runtime.refresh(); } catch (_) {}
      }).catch(function () { auditUnavailable('翻译服务', '翻译失败，原文未修改，请稍后重试。'); });
    }

    /* ===== 第五轮 P0-09：外语消息自动中文译文（原文在上、译文在下，默认展开，按消息ID持久化） ===== */
    function r5AccountScope() {
      try {
        var meta = document.querySelector('meta[name="mao-account-id"]');
        if (meta && meta.content) return String(meta.content);
      } catch (_) {}
      try { if (window.__MAO_ACCOUNT_SCOPE__) return String(window.__MAO_ACCOUNT_SCOPE__.accountId || 'default'); } catch (_) {}
      return 'default';
    }
    var translationWrites = Promise.resolve();
    var r5AutoPending = new Set();
    var r5AutoTransient = new Map();
    var r5AutoForced = new Set();
    var r5AutoSkipped = new Set();
    var r5AutoOwner = null;
    var r5AutoOwnerAccount = '';
    var r5AutoTimer = 0;
    var r5AutoStream = null;
    var r5AutoLastNotice = 0;
    var r5AutoLeaving = false;
    function r5AttemptsKey() { return 'v21_auto_translation_attempts_' + r5AccountScope(); }
    function r5AutoCooldown(attempt) {
      return attempt && attempt.failed === true && Date.now() - Number(attempt.at || 0) < 5 * 60 * 1000;
    }
    function r5SaveAttempts(attemptKey, cid, mid) {
      try {
        // Merge failures from other tabs. An in-flight request is not a
        // failure and must never create a persistent cooldown.
        var attempts = readJSON(r5AttemptsKey(), {}) || {};
        attempts[attemptKey] = { at: Date.now(), cid: cid, mid: mid, failed: true };
        var keys = Object.keys(attempts);
        if (keys.length > 120) keys.sort(function (a, b) {
          return Number(attempts[a]?.at || 0) - Number(attempts[b]?.at || 0);
        }).slice(0, keys.length - 120).forEach(function (key) { delete attempts[key]; });
        writeJSON(r5AttemptsKey(), attempts);
      } catch (_) {}
    }
    function r5VisibleAutoRows() {
      var indices = [];
      if (!r5AutoStream || !r5AutoStream.children.length) return indices;
      var area = r5AutoStream.getBoundingClientRect();
      if (area.height <= 0) return indices;
      var children = r5AutoStream.children, low = 0, high = children.length;
      while (low < high) {
        var mid = Math.floor((low + high) / 2);
        if (children[mid].getBoundingClientRect().bottom <= area.top) low = mid + 1;
        else high = mid;
      }
      for (var i = low; i < children.length && i < low + 28; i++) {
        var row = children[i];
        if (row.getBoundingClientRect().top >= area.bottom) break;
        if (row.hasAttribute('data-archive-message')) indices.push(Number(row.dataset.archiveMessage));
      }
      return indices;
    }
    function r5ScheduleAutoTranslation(delay) {
      if (r5AutoTimer) return;
      r5AutoTimer = window.setTimeout(function () {
        r5AutoTimer = 0;
        if (!document.hidden && r5AutoPending.size < 2) r5RunAutoTranslation(undefined, r5VisibleAutoRows());
      }, typeof delay === 'number' ? delay : 80);
    }
    document.addEventListener('visibilitychange', r5ScheduleAutoTranslation);
    window.addEventListener('pagehide', function () { r5AutoLeaving = true; });
    window.addEventListener('pageshow', function () {
      r5AutoLeaving = false;
      r5ScheduleAutoTranslation();
    });
    function r5MessageHash(text) {
      var s = String(text || ''), h = 0;
      for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
      return String(h);
    }
    function r5RunAutoTranslation(from, visibleRows) {
      if (!runtime || typeof runtime.translateText !== 'function') return;
      // The authoritative history refuses writes without Web Locks. Do not
      // spend automatic provider requests for translations we cannot save.
      if (typeof window.navigator?.locks?.request !== 'function') return;
      var state = window.__MAO_V21_R21_STATE__ || window.state;
      if (!state || state.page !== 'chat' || !state.contact) return;
      var active = activeConversation();
      if (!active || !active.id) return;
      var list = state.messages && state.messages[state.contact];
      if (!Array.isArray(list)) return;
      var cid = String(active.id);
      var acct = r5AccountScope();
      if (!Array.isArray(visibleRows)) {
        if (r5AutoOwner !== active || r5AutoOwnerAccount !== acct) {
          r5AutoOwner = active;
          r5AutoOwnerAccount = acct;
          r5AutoForced.clear();
          r5AutoSkipped.clear();
          r5AutoLastNotice = 0;
        }
        if (!r5AutoStream) {
          r5AutoStream = document.getElementById('chatStream');
          if (r5AutoStream) r5AutoStream.addEventListener('scroll', r5ScheduleAutoTranslation, { passive: true });
        }
        if (Number.isInteger(from)) list.slice(from).forEach(function (item) {
          if (item && item.from === 'them' && item.mid && !item.translation) r5AutoForced.add(String(item.mid));
        });
        r5ScheduleAutoTranslation();
        return;
      }
      if (r5AutoPending.size >= 2 || active !== r5AutoOwner || acct !== r5AutoOwnerAccount) return;
      var attempts = readJSON(r5AttemptsKey(), {}) || {};
      // Appended incoming rows get priority even while the user reads old messages.
      var candidates = new Set();
      if (r5AutoForced.size) list.forEach(function (message) {
        if (message && r5AutoForced.has(String(message.mid))) candidates.add(message);
      });
      visibleRows.forEach(function (index) { if (list[index]) candidates.add(list[index]); });
      candidates.forEach(function (message) {
        if (r5AutoPending.size >= 2) return;
        var wasForced = message.mid && r5AutoForced.delete(String(message.mid));
        if (!message || message.from !== 'them' || !message.mid) return;
        var type = message.type || 'text';
        if (type !== 'text' && type !== 'post' && type !== '') return;
        if (typeof message.text !== 'string' || !message.text.trim()) return;
        if (message.translation) return;
        if (!runtime.needsChineseTranslation(message.text)) return;
        var attemptKey = acct + ':' + cid + ':' + String(message.mid) + ':' + r5MessageHash(message.text);
        if (r5AutoPending.has(attemptKey) || r5AutoSkipped.has(attemptKey) || r5AutoCooldown(attempts[attemptKey]) || r5AutoCooldown(r5AutoTransient.get(attemptKey))) return;
        r5AutoPending.add(attemptKey);
        var retryDelay = 80;
        var mid = String(message.mid);
        var sourceText = message.text;
        var accountAtStart = acct;
        function stillHere() {
          var now = activeConversation();
          return !r5AutoLeaving && now && now.type === active.type && String(now.id) === cid && r5AccountScope() === accountAtStart;
        }
        function failed(result) {
          if (!stillHere() || document.hidden) return;
          // Browsers can report a navigation abort as a network failure
          // before pagehide. Throttle transport errors in this document only.
          if (result && (result.code === 'network' || result.code === 'abort')) {
            r5AutoTransient.set(attemptKey, { at: Date.now(), failed: true });
            if (r5AutoTransient.size > 120) r5AutoTransient.delete(r5AutoTransient.keys().next().value);
          } else r5SaveAttempts(attemptKey, cid, mid);
          if (state.page !== 'chat' || Date.now() - r5AutoLastNotice < 3000) return;
          r5AutoLastNotice = Date.now();
          toast('翻译失败，长按原文可重试');
        }
        function translateCurrent() {
          if (!stillHere()) return;
          // Recheck after acquiring the same-account cross-tab lease. Another
          // tab may have saved or genuinely failed while this page was waiting.
          var latest = runtime.autoTranslationTarget(mid, sourceText);
          if (latest !== 'ready') {
            r5AutoSkipped.add(attemptKey);
            if (latest === 'translated') runtime.refresh({ preserveScroll: true });
            return;
          }
          if (r5AutoCooldown((readJSON(r5AttemptsKey(), {}) || {})[attemptKey])) return;
          return Promise.resolve().then(function () { return runtime.translateText(sourceText, 'ZH'); }).then(function (result) {
            // Parallel requests may finish together. Serialize only history
            // writes so two translations cannot compare the same snapshot.
            translationWrites = translationWrites.catch(function () {}).then(async function () {
              if (!stillHere()) return;
              if (result && result.skipped && result.code === 'SAME_LANGUAGE') return;
              if (!result || !result.ok || !result.text || result.text.trim() === sourceText.trim()) return failed(result);
              var saved = await runtime.saveTranslation(mid, result.text, 'ZH', sourceText,
                { preserveScroll: true, routeGuard: stillHere });
              if (!saved || (!saved.ok && saved.code !== 'MUTATION_REJECTED' && saved.code !== 'STALE_CONTEXT')) failed();
            });
            return translationWrites;
          }).catch(function (error) {
            return failed({ code: error && error.name === 'AbortError' ? 'abort' : 'network' });
          });
        }
        Promise.resolve().then(async function () {
          var locks = window.navigator && window.navigator.locks;
          var digest = window.crypto && window.crypto.subtle;
          if (!locks || typeof locks.request !== 'function') return;
          if (!digest || typeof digest.digest !== 'function') return translateCurrent();
          var key = JSON.stringify([acct, active.type, cid, mid, sourceText]);
          var bytes = await digest.digest('SHA-256', new TextEncoder().encode(key));
          // Lock names are visible to scripts in other tabs of this origin.
          // Don't place account, role, message IDs or message text in a name.
          var opaqueKey = Array.from(new Uint8Array(bytes), function (value) { return value.toString(16).padStart(2, '0'); }).join('');
          return locks.request('maomao:auto-translation:' + opaqueKey, { ifAvailable: true }, function (lock) {
            if (!lock) {
              retryDelay = 400;
              if (wasForced && stillHere() && r5AutoOwner === active) r5AutoForced.add(mid);
              return;
            }
            // Keep the per-message translation lease until the guarded write
            // settles. The browser releases it when the document disappears.
            return translateCurrent();
          });
        }).catch(function () {
          if (stillHere()) r5AutoSkipped.add(attemptKey);
        }).finally(function () {
          r5AutoPending.delete(attemptKey);
          r5ScheduleAutoTranslation(retryDelay);
        });
      });
    }
    window.__maoAutoTranslateScan = r5RunAutoTranslation;
    var prevMessageAction = window.messageAction;
    window.messageAction = function (index, action) {
      if (action === 0) {
        var m = currentViewMessage(index);
        if (typeof closeOverlay === 'function') closeOverlay();
        copyMessageText(m && m.text);
        return;
      }
      if (action === 10 || action === 12) {
        if (typeof closeOverlay === 'function') closeOverlay();
        translateFormal(index, action === 12 ? 'YUE' : undefined);
        return;
      }
      return prevMessageAction ? prevMessageAction.apply(this, arguments) : undefined;
    };
    function forwardFormal(index) {
      var m = currentViewMessage(index);
      var active = activeConversation();
      if (!m || !m.mid) return;
      if (!runtime || typeof runtime.forwardMessage !== 'function') {
        auditUnavailable('转发', '转发运行时不可用，请稍后重试。');
        return;
      }
      var contacts = runtime.listContacts ? runtime.listContacts() : { roles: [], groups: [] };
      var targets = (contacts.roles || []).concat(contacts.groups || []).filter(function (c) {
        return c && (!active || String(c.id) !== String(active.id));
      });
      if (!targets.length) { auditUnavailable('转发', '当前没有其他可转发的角色或群聊。'); return; }
      window.__v21ForwardSourceMid = String(m.mid);
      var html = '<div class="sysheader"><span>FORWARD</span><span>SELECT</span></div>';
      targets.forEach(function (c, i) {
        html += '<button class="add-option" onclick="window.v21ForwardTo(' + JSON.stringify(String(c.id)).replace(/"/g, '&quot;') + ',' + JSON.stringify(String(c.name || '')).replace(/"/g, '&quot;') + ')">' + esc(c.name || '未命名') + '<span class="mono idx">' + String(i + 1).padStart(2, '0') + '</span></button>';
      });
      html += '<div class="actions"><button class="close" onclick="closeOverlay()">[ CANCEL ]</button></div>';
      showOverlay(html);
    }
    window.v21ForwardTo = function (targetId, targetName) {
      var sourceMid = window.__v21ForwardSourceMid;
      window.__v21ForwardSourceMid = '';
      closeOverlay();
      if (!sourceMid || !runtime || typeof runtime.forwardMessage !== 'function') {
        auditUnavailable('转发', '转发运行时不可用，请稍后重试。');
        return;
      }
      runtime.forwardMessage(sourceMid, targetId).then(function (res) {
        if (!res || res.ok === false) { auditUnavailable('转发', '转发未保存，请稍后重试。'); return; }
        copiedToast('已转发给 ' + targetName);
      }).catch(function () { auditUnavailable('转发', '转发未保存，请稍后重试。'); });
    };
    if (window.V19MessageRewriteBridge && typeof runtime.previewMessageRewrite === 'function') {
      window.V19MessageRewriteBridge.setAdapter(function (request) {
        var message = currentViewMessage(request.messageIndex);
        if (!message || !message.mid) return Promise.reject(new Error('MESSAGE_CHANGED'));
        return runtime.previewMessageRewrite(message.mid, request.text);
      });
    }
    var prevExtraMessageAction = window.extraMessageAction;
    window.extraMessageAction = function (index, action) {
      if (action === 4) { if (typeof closeOverlay === 'function') closeOverlay(); forwardFormal(index); return; }
      if (action === 5 && typeof window.messageAction === 'function') return window.messageAction(index, action);
      if (action === 9) { if (typeof closeOverlay === 'function') closeOverlay(); window.showInnerVoice(index); return; }
      return prevExtraMessageAction ? prevExtraMessageAction.apply(this, arguments) : undefined;
    };
/* ===== 第四轮：聊天功能菜单正式本地虚拟业务接线 =====
     * 红包/转账：项目内部虚拟钱包（workData.balance + history，复用 WalletLedger 读取/保存）
     * 名片：当前账号角色库；位置：手动虚拟地点（不调用 GPS）；语音：时长+文字（不启用麦克风）
     * 全部通过 runtime.appendOutgoing 写入正式聊天历史，刷新、退出重进后恢复。 */
    function r4WalletRead() {
      try {
        if (window.WalletLedger && typeof window.WalletLedger.read === 'function') {
          var w = window.WalletLedger.read(localStorage);
          if (w && typeof w.balance === 'number') return w;
        }
      } catch (_) {}
      try {
        var raw = localStorage.getItem('workData');
        var data = raw ? JSON.parse(raw) : { balance: 1000, history: [] };
        if (data && typeof data.balance === 'number') return data;
      } catch (_) {}
      return null;
    }
    function r4WalletSend(amount, kind, note) {
      var wallet = r4WalletRead();
      if (!wallet) return { ok: false, code: 'WALLET_UNREADABLE' };
      var cents = Math.round(Number(amount) * 100);
      var bal = Math.round(Number(wallet.balance || 0) * 100);
      if (!Number.isFinite(cents) || cents <= 0) return { ok: false, code: 'INVALID_AMOUNT' };
      if (bal < cents) return { ok: false, code: 'INSUFFICIENT_BALANCE' };
      var txnId = 'chat_' + kind + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      var entry = {
        id: txnId, txnId: txnId, type: 'expense', category: kind === 'packet' ? '红包' : '转账',
        title: (kind === 'packet' ? '发出红包' : '发起转账') + (note ? ' · ' + note : ''),
        amount: cents / 100, time: Date.now(), conversationId: String((activeConversation() || {}).id || '')
      };
      wallet.balance = (bal - cents) / 100;
      if (!Array.isArray(wallet.history)) wallet.history = [];
      wallet.history.unshift(entry);
      var saved = false;
      try {
        if (window.WalletLedger && typeof window.WalletLedger.save === 'function') saved = window.WalletLedger.save(localStorage, wallet);
      } catch (_) {}
      if (!saved) { try { localStorage.setItem('workData', JSON.stringify(wallet)); saved = true; } catch (_) {} }
      return saved ? { ok: true, txnId: txnId, balance: wallet.balance } : { ok: false, code: 'SAVE_FAILED' };
    }
    window.v21R4Money = function (type) {
      var kind = type === 'transfer' ? 'transfer' : 'packet';
      var wallet = r4WalletRead();
      var balanceText = wallet ? '¥ ' + Number(wallet.balance || 0).toFixed(2) : '钱包不可用';
      showOverlay('<div class="sysheader"><span>' + (kind === 'transfer' ? 'TRANSFER' : 'RED PACKET') + '</span><span>LOCAL WALLET</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:10px">' + (kind === 'transfer' ? '转账' : '红包') + '</p>' +
        '<p class="sub" style="margin-bottom:10px">虚拟余额：' + esc(balanceText) + '</p>' +
        '<label class="archive-field">金额 / ¥<input id="moneyAmount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.01"></label>' +
        '<label class="archive-field">' + (kind === 'transfer' ? '转账说明' : '红包祝福') + '<input id="r4MoneyNote" maxlength="40" placeholder="' + (kind === 'transfer' ? '…' : '大吉大利') + '"></label>' +
        '<p id="r4MoneyError" class="sub" style="min-height:18px"></p>' +
        '<div class="actions"><button type="button" onclick="window.v21R4Menu()">[ BACK ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4SendMoney(\'' + kind + '\')">[ SEND ]</button></div>', true);
    };
    window.v21R4SendMoney = function (kind) {
      var amountEl = document.getElementById('moneyAmount');
      var noteEl = document.getElementById('r4MoneyNote');
      var errEl = document.getElementById('r4MoneyError');
      var n = Number(amountEl ? amountEl.value : '');
      if (!amountEl || !String(amountEl.value).trim() || !Number.isFinite(n) || n < 0.01 || n > 99999 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-7) {
        if (errEl) errEl.textContent = '请输入大于 0 且最多两位小数的金额。'; return;
      }
      var note = noteEl ? noteEl.value.trim() : '';
      var res = r4WalletSend(n, kind === 'transfer' ? 'transfer' : 'packet', note);
      if (!res.ok) {
        if (errEl) errEl.textContent = res.code === 'INSUFFICIENT_BALANCE' ? '虚拟余额不足。' : '虚拟钱包保存失败，请重试。';
        return;
      }
      runtime.appendOutgoing({
        type: kind === 'transfer' ? 'transfer' : 'packet', amount: Number((Math.round(n * 100) / 100).toFixed(2)),
        packetStatus: '待领取', text: note || (kind === 'transfer' ? '转账' : '红包')
      }).then(function (saved) {
        if (!saved || saved.ok === false) { if (errEl) errEl.textContent = '消息未保存，请重试。'; return; }
        var activeConv = activeConversation();
        if (kind === 'packet' && activeConv && activeConv.type === 'group' && runtime.scheduleGroupPacketClaims && saved.message) {
          try { runtime.scheduleGroupPacketClaims(activeConv.id, saved.message.mid); } catch (_) {}
        }
        closeOverlay(); toast(kind === 'transfer' ? '转账已发送' : '红包已发送');
      }).catch(function () { if (errEl) errEl.textContent = '消息未保存，请重试。'; });
    };
    window.moneyOverlay = function (type) { closeMatrix(); window.v21R4Money(typeof type === 'string' ? type : 'packet'); };

    /* 名片：来源 = 当前账号正式角色库（+ 本人），不读真实通讯录 */
    window.b2Card = function () {
      closeMatrix();
      var list = roles().map(function (role) {
        return { id: String(role.id), name: roleName(role), handle: role.wechatId || role.account || ('ID ' + role.id), avatar: role.avatar || role.avatarUrl || role.portrait || '', self: false };
      }).filter(function (r) { return r.name; });
      var me = selfIdentity((activeConversation() || {}).id || '');
      list.unshift({ id: 'me', name: profileName() || '我', handle: me.handle, avatar: me.avatar, self: true });
      var html = '<div class="sysheader"><span>CARD</span><span>ROLE LIBRARY</span></div>';
      list.forEach(function (item, i) {
        html += '<button class="setting-row" onclick="window.v21R4SendCard(' + i + ')"><span>' + esc(item.name) + '</span><span class="value">[ SEND ]</span></button>';
      });
      if (!list.length) html += '<p class="sub">角色库暂无角色。</p>';
      html += '<button class="close" onclick="closeOverlay()">[ CANCEL ]</button>';
      window.__r4CardList = list;
      showOverlay(html);
    };
    window.v21R4SendCard = function (index) {
      var item = (window.__r4CardList || [])[index]; if (!item) return;
      runtime.appendOutgoing({ type: 'card', text: item.name, card: { name: item.name, title: item.handle, handle: item.handle, roleId: item.id, avatar: item.avatar, self: item.self === true } }).then(function (saved) {
        if (!saved || saved.ok === false) { toast('名片未保存，请重试'); return; }
        closeOverlay(); toast('名片已发送');
      }).catch(function () { toast('名片未保存，请重试'); });
    };

    /* 位置：手动输入虚拟地点，不请求 GPS，不获取真实位置 */
    window.b2Location = function () { closeMatrix(); window.composeSpecial('location'); };
    window.v21R4Location = function () {
      closeMatrix();
      showOverlay('<div class="sysheader"><span>LOCATION</span><span>VIRTUAL</span></div>' +
        '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:10px">分享位置</p>' +
        '<label class="archive-field">地点名称<input id="r4LocName" maxlength="40" placeholder="例如：旧书店二楼"></label>' +
        '<label class="archive-field">场景描述<input id="r4LocDesc" maxlength="80" placeholder="例如：窗边靠街的位置"></label>' +
        '<p class="sub">虚拟场景地点，仅作为聊天消息保存，不读取真实定位。</p>' +
        '<p id="r4LocError" class="sub" style="min-height:18px"></p>' +
        '<div class="actions"><button type="button" onclick="window.v21R4Menu()">[ BACK ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4SendLocation()">[ SEND ]</button></div>', true);
    };
    window.v21R4SendLocation = function () {
      var nameEl = document.getElementById('r4LocName');
      var descEl = document.getElementById('r4LocDesc');
      var errEl = document.getElementById('r4LocError');
      var name = nameEl ? nameEl.value.trim() : '';
      var desc = descEl ? descEl.value.trim() : '';
      if (!name) { if (errEl) errEl.textContent = '请填写地点名称。'; return; }
      runtime.appendOutgoing({ type: 'location', text: name, address: desc || name, coord: desc || name, location: { virtual: true, name: name, description: desc } }).then(function (saved) {
        if (!saved || saved.ok === false) { if (errEl) errEl.textContent = '位置未保存，请重试。'; return; }
        closeOverlay(); toast('位置已发送');
      }).catch(function () { if (errEl) errEl.textContent = '位置未保存，请重试。'; });
    };
    var giftOverlaySession;
    window.composeSpecial = function (type) {
      if (type === 'location') { window.v21R4Location(); return; }
      if (type === 'anniversary') {
        closeMatrix();
        showOverlay('<div class="sysheader"><span>ANNIVERSARY</span><span>LOCAL</span></div>' +
          '<label class="archive-field">纪念日名称<input id="r4AnniName" maxlength="30" placeholder="例如：第一次见面"></label>' +
          '<label class="archive-field">日期<input id="r4AnniDate" type="date"></label>' +
          '<p id="r4AnniError" class="sub" style="min-height:18px"></p>' +
          '<div class="actions"><button type="button" onclick="window.v21R4Menu()">[ BACK ]</button>' +
          '<button type="button" class="primary" onclick="window.v21R4SendAnni()">[ SEND ]</button></div>', true);
        return;
      }
      if (type === 'gift') {
        closeMatrix();
        var gifts = ['一束花', '一杯热咖啡', '一本书', '一张手写卡片'];
        var html = '<div class="sysheader"><span>GIFT</span><span>VIRTUAL</span></div>';
        gifts.forEach(function (g, i) {
          html += '<button class="setting-row" onclick="window.v21R4SendGift(' + i + ')"><span>' + esc(g) + '</span><span class="value">[ SEND ]</span></button>';
        });
        window.__r4Gifts = gifts;
        html += '<input id="specialText" maxlength="80" placeholder="礼物名称" aria-label="自定义礼物名称">' +
          '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
          '<button type="button" class="primary" onclick="window.v21R4SendGift()">[ SEND ]</button></div>';
        giftOverlaySession = { conversation: activeConversation(), account: window.__MAO_ACCOUNT_SCOPE__, pending: false };
        showOverlay(html);
        var giftInput = document.getElementById('specialText');
        if (giftInput) giftInput.addEventListener('keydown', function (event) {
          if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          window.v21R4SendGift();
        });
        return;
      }
      auditUnavailable('功能', '该入口暂无对应本地业务。');
    };

    window.v21R4SendAnni = function () {
      var nameEl = document.getElementById('r4AnniName'), dateEl = document.getElementById('r4AnniDate'), errEl = document.getElementById('r4AnniError');
      var name = nameEl ? nameEl.value.trim() : '', date = dateEl ? dateEl.value : '';
      if (!name || !date) { if (errEl) errEl.textContent = '请填写纪念日名称与日期。'; return; }
      runtime.appendOutgoing({ type: 'anniversary', text: name, anniversary: { name: name, date: date, daysText: runtime.anniversaryDays(date) } }).then(function (saved) {
        if (!saved || saved.ok === false) { if (errEl) errEl.textContent = '未保存，请重试。'; return; }
        closeOverlay(); toast('纪念日已发送');
      }).catch(function () { if (errEl) errEl.textContent = '未保存，请重试。'; });
    };
    window.v21R4SendGift = function (i) {
      var session = giftOverlaySession, input = document.getElementById('specialText');
      if (!session || !input || !input.closest('#overlay.active') || session.pending) return;
      if (!session.conversation || session.conversation !== activeConversation() ||
          session.account !== window.__MAO_ACCOUNT_SCOPE__) { toast('会话已切换，请重新打开礼物'); return; }
      var g = i == null ? input.value.trim() : (window.__r4Gifts || [])[i];
      if (!g || g.length > 80) { toast('请填写 1–80 字的礼物名称'); return; }
      session.pending = true;
      runtime.appendOutgoing({ type: 'gift', text: g, gift: { name: g, tag: g } }).then(function (saved) {
        if (!saved || saved.ok === false) { session.pending = false; toast('礼物未保存，请重试'); return; }
        if (giftOverlaySession === session && input.isConnected && session.conversation === activeConversation()) {
          closeOverlay(); toast('礼物已送出');
        }
      }).catch(function () { session.pending = false; toast('礼物未保存，请重试'); });
    };

    /* 聊天功能菜单：保留原 index 编号，全部指向正式本地业务 */
    window.matrixAction = function (i) {
      closeMatrix();
      if (i === 0 || i === 1) { window.pickChatPhoto(i === 1); return; }
      if (i === 2) { window.chatFileMenu(); return; }
      if (i === 3) { window.v21R4MusicShare(); return; }
      if (i === 4) { if (typeof window.go === 'function') window.go('favorites'); return; }
      if (i === 5) { if (typeof window.b1RecordSheet === 'function') window.b1RecordSheet(); return; }
      if (i === 6) { var owner=activeConversation(); if(owner?.type==='group')return startFormalGroupCall(owner); if(typeof window.b1CallMenu==='function')window.b1CallMenu();return; }
      if (i === 7) { window.v21R4Location(); return; }
      if (i === 8) { window.b2Card(); return; }
      if (i === 9) { window.v21R4Money('packet'); return; }
      window.v21R4Menu();
    };
    function localMusicCatalog() {
      try {
        var rows = JSON.parse(localStorage.getItem('music_local_tracks') || '[]');
        return Array.isArray(rows) ? rows.filter(function (row) {
          return row && (row.source == null || row.source === 'local') && /^local_[A-Za-z0-9_-]{1,150}$/.test(row.id) &&
            typeof row.name === 'string' && row.name.trim();
        }) : [];
      } catch (_) { return []; }
    }
    window.v21R4ListenTrack = function (index) {
      var m = currentViewMessage(index);
      if (m && m.musicRolePicked) { window.MaoV21Chat.toggleRoleMusic(m.mid); return; }
      var track = m && localMusicCatalog().find(function(row) { return row.id === m.musicTrackId; });
      if (!track) { toast('这首歌不在本机音乐库'); return; }
      location.href = '../../music/music.html?listenTrack=' + encodeURIComponent(track.id);
    };
    window.v21R4MusicShare = function () {
      var owner = activeConversation();
      var scope = window.__MAO_ACCOUNT_SCOPE__;
      var tracks = owner && owner.type === 'role' ? localMusicCatalog() : [];
      var library = owner && owner.type === 'role' ? '<label class="archive-field">一起听 · 音乐库<select id="r4LocalSong"><option value="">选择已上传歌曲</option>' +
        tracks.map(function (row) { return '<option value="' + esc(row.id) + '">' + esc(row.name) + '</option>'; }).join('') + '</select></label>' +
        (tracks.length ? '' : '<p class="sub">音乐库暂无上传歌曲，可先到桌面「音乐」上传。</p>') : '';
      showOverlay('<div class="sysheader"><span>MUSIC</span><span>SHARE</span></div>' + library +
        '<label class="archive-field">歌曲名称<input id="r4SongName" maxlength="40" placeholder="输入歌名"></label>' +
        '<label class="archive-field">歌手<input id="r4SongArtist" maxlength="40" placeholder="可选"></label>' +
        '<p id="r4SongError" class="sub" style="min-height:18px"></p>' +
        '<div class="actions"><button type="button" onclick="window.v21R4Menu()">[ BACK ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4SendSong()">[ SEND ]</button></div>', true);
      var picker = document.getElementById('r4LocalSong');
      var send = document.querySelector('#overlayContent button[onclick="window.v21R4SendSong()"]');
      if (picker && send) send.onclick = function () {
        if (!picker.value) { window.v21R4SendSong(); return; }
        if (send.disabled) return;
        var error = document.getElementById('r4SongError');
        var current = activeConversation();
        var row = localMusicCatalog().find(function (candidate) { return candidate.id === picker.value; });
        if (!row || !current || current.type !== 'role' || current.id !== owner.id || window.__MAO_ACCOUNT_SCOPE__ !== scope) {
          if (error) error.textContent = '歌曲或当前会话已变化，请重新选择。';
          return;
        }
        send.disabled = true;
        runtime.appendOutgoing({type:'music_invite', text:row.name,
          music:{trackId:row.id, trackName:row.name, artist:String(row.artist || ''), status:'pending'}}).then(function (saved) {
          if (!send.isConnected) return;
          if (saved && saved.ok !== false) { closeOverlay(); toast('邀请已写入聊天，点歌曲卡可在本机播放'); }
          else if (error) error.textContent = '未保存，请重试。';
        }).catch(function () { if (error) error.textContent = '未保存，请重试。'; })
          .finally(function () { send.disabled = false; });
      };

    };
    window.v21R4SendSong = function () {
      var n = document.getElementById('r4SongName'), a = document.getElementById('r4SongArtist'), e = document.getElementById('r4SongError');
      var name = n ? n.value.trim() : ''; if (!name) { if (e) e.textContent = '请输入歌曲名称。'; return; }
      var artist = a ? a.value.trim() : '';
      runtime.appendOutgoing({ type: 'music', text: name, trackName: name, artist: artist, music: { trackName: name, artist: artist } }).then(function (saved) {
        if (!saved || saved.ok === false) { if (e) e.textContent = '未保存，请重试。'; return; }
        closeOverlay(); toast('音乐已分享');
      }).catch(function () { if (e) e.textContent = '未保存，请重试。'; });
    };
    window.v21R4Narration = function () {
      showOverlay('<div class="sysheader"><span>NARRATION</span><span>WRITE</span></div>' +
        '<label class="archive-field">旁白 / 动作<input id="r4NarrText" maxlength="120" placeholder="例如：轻轻合上了窗"></label>' +
        '<div class="actions"><button type="button" onclick="window.v21R4Menu()">[ BACK ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4SendNarration()">[ SEND ]</button></div>', true);
    };
    window.v21R4SendNarration = function () {
      var el = document.getElementById('r4NarrText'); var text = el ? el.value.trim() : '';
      if (!text) return;
      runtime.appendOutgoing({ type: 'narration', text: text }).then(function (saved) {
        if (!saved || saved.ok === false) { toast('旁白未保存，请重试'); return; }
        closeOverlay(); toast('旁白已发送');
      }).catch(function () { toast('旁白未保存，请重试'); });
    };
    function r4ActiveGroup() {
      var active = activeConversation();
      return active && active.type === 'group' ? active : null;
    }
    window.composeGroupInteraction = function (type) {
      if (!r4ActiveGroup() || (type !== 'poll' && type !== 'chain')) { toast('当前会话不可发起群互动'); return; }
      showOverlay('<div class="sysheader"><span>' + (type === 'poll' ? 'POLL' : 'CHAIN') + '</span><span>ARCHIVE</span></div>' +
        '<input id="interactionTitle" maxlength="160" placeholder="' + (type === 'poll' ? '投票问题' : '接龙主题') + '">' +
        (type === 'poll' ? '<textarea id="interactionOptions" maxlength="800" placeholder="每行一个选项"></textarea>' : '') +
        '<p id="v21GroupStatus" role="status" class="sub" style="min-height:18px"></p>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.v21R4SendGroupInteraction(\'' + type + '\')">[ CREATE ]</button></div>');
    };
    window.v21R4SendGroupInteraction = function (type) {
      if (!r4ActiveGroup() || (type !== 'poll' && type !== 'chain')) return;
      var statusEl = document.getElementById('v21GroupStatus');
      var setStatus = function (text) { if (statusEl) statusEl.textContent = text; else toast(text); };
      var titleEl = document.getElementById('interactionTitle');
      var text = titleEl ? titleEl.value.trim() : '';
      if (!text) { setStatus('请输入主题。'); return; }
      var payload;
      if (type === 'poll') {
        var optionsEl = document.getElementById('interactionOptions');
        var options = (optionsEl ? optionsEl.value : '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        if (options.length < 2 || options.length > 8 || new Set(options).size !== options.length || options.some(function (x) { return x.length > 80; })) {
          setStatus('请填写 2–8 个不重复选项，每项不超过 80 字。'); return;
        }
        payload = { type: 'group_poll', text: text, poll: { question: text, options: options, votes: {}, closed: false } };
      } else {
        payload = { type: 'group_chain', text: text, chain: { title: text, entries: [], closed: false } };
      }
      runtime.appendOutgoing(payload).then(function (saved) {
        if (!saved || saved.ok === false) { setStatus('未保存，请重试。'); return; }
        closeOverlay(); toast(type === 'poll' ? '群投票已发送' : '群接龙已创建');
      }).catch(function () { setStatus('未保存，请重试。'); });
    };
    window.groupInteractionHTML = function (m, i) {
      var isGroup = !!r4ActiveGroup();
      var allowed = isGroup && !m.closed;
      var canClose = allowed && m.from === 'me';
      var options = (m.options || []).map(function (n, j) {
        return '<button class="setting-row" ' + (allowed ? '' : 'disabled') + ' aria-pressed="' + (m.vote === j) + '" onclick="voteDemo(' + i + ',' + j + ')">' +
          '<span>' + esc(n) + '</span><span class="value">[ ' + (m.vote === j ? '01' : '00') + ' ]</span></button>';
      }).join('');
      var entries = (m.entries || []).map(function (v, j) {
        return '<p>' + String(j + 1).padStart(2, '0') + '　' + esc(v) + '</p>';
      }).join('');
      return '<div class="interaction-paper mao-card-' + (m.type === 'poll' ? 'poll' : 'chain') + '"><span class="mono muted">' + (m.type === 'poll' ? 'POLL' : 'CHAIN') + ' / ARCHIVE</span>' +
        '<p>' + esc(m.text) + '</p>' +
        (m.type === 'poll' ? options : entries + (allowed ? '<button class="mono" onclick="joinDemoChain(' + i + ')">[ ' + (m.joined ? ' EDIT ' : ' JOIN ') + ' ]</button>' : '')) +
        '<div class="sub">' + (m.closed ? '[ 已结束 ]' : (canClose ? '<button onclick="endDemoInteraction(' + i + ')">[ CLOSE ]</button>' : '')) + '</div></div>';
    };
    window.voteDemo = function (i, j) {
      if (!r4ActiveGroup()) return;
      var m = currentViewMessage(i);
      if (!m || m.type !== 'poll' || m.closed || !m.mid || !runtime || typeof runtime.votePoll !== 'function') return;
      runtime.votePoll(m.mid, j).then(function (res) {
        if (!res || res.ok === false) toast('投票未保存，请重试');
      }).catch(function () { toast('投票未保存，请重试'); });
    };
    window.joinDemoChain = function (i) {
      if (!r4ActiveGroup()) return;
      var m = currentViewMessage(i);
      if (!m || m.type !== 'chain' || m.closed || !m.mid) return;
      showOverlay('<div class="sysheader"><span>CHAIN</span><span>JOIN</span></div>' +
        '<input id="chainEntry" maxlength="160" placeholder="我的内容" value="' + esc(m.selfText || '') + '">' +
        '<p id="v21ChainStatus" class="sub" role="status" style="min-height:18px"></p>' +
        '<div class="actions"><button type="button" onclick="closeOverlay()">[ CANCEL ]</button>' +
        '<button type="button" class="primary" onclick="window.saveChain(' + i + ')">[ JOIN ]</button></div>', true);
    };
    window.saveChain = function (i) {
      var m = currentViewMessage(i);
      var input = document.getElementById('chainEntry');
      var statusEl = document.getElementById('v21ChainStatus');
      var value = input ? input.value.trim() : '';
      if (!value) { if (statusEl) statusEl.textContent = '请输入接龙内容。'; return Promise.resolve({ ok: false, code: 'EMPTY_CHAIN_ENTRY' }); }
      if (!m || m.type !== 'chain' || m.closed || !m.mid || !runtime || typeof runtime.joinChain !== 'function') {
        return Promise.resolve({ ok: false, code: 'INVALID_CHAIN' });
      }
      return runtime.joinChain(m.mid, value).then(function (res) {
        if (!res || res.ok === false) { if (statusEl) statusEl.textContent = '接龙未保存，请重试。'; return res || { ok: false }; }
        closeOverlay(); toast('已加入群接龙'); return res;
      }).catch(function () {
        if (statusEl) statusEl.textContent = '接龙未保存，请重试。';
        return { ok: false, code: 'WRITE_FAILED' };
      });
    };
    window.endDemoInteraction = function (i) {
      var m = currentViewMessage(i);
      if (!m || (m.type !== 'poll' && m.type !== 'chain') || m.closed || !m.mid) return;
      if (m.from !== 'me') { toast('只有发起人可以结束此互动'); return; }
      var finish = function () {
        runtime.closeInteraction(m.mid).then(function (res) {
          if (!res || res.ok === false) toast('结束状态未保存，请重试');
        }).catch(function () { toast('结束状态未保存，请重试'); });
      };
      if (typeof window.confirmAction === 'function') window.confirmAction('结束此互动？', '结束后不可再投票或接龙。', finish);
      else finish();
    };
    window.acceptSpecial = function (i) {
      var m = currentViewMessage(i);
      if (!m || !m.mid || (m.type !== 'gift' && m.type !== 'family') || m.from !== 'them') return;
      if (!runtime || typeof runtime.acceptGift !== 'function') { toast('签收状态未保存，请重试'); return; }
      runtime.acceptGift(m.mid).then(function (res) {
        if (!res || res.ok === false) { toast(res?.code === 'FAMILY_LEGACY_UNLINKED' ? '这张旧聊天卡未关联钱包，请让角色重新发卡' : '签收状态未保存，请重试'); return; }
        closeOverlay(); toast(m.type === 'family' ? '已激活' : '已签收');
      }).catch(function () { toast('签收状态未保存，请重试'); });
    };
    window.b2ToggleTodo = function (i) {
      var m = currentViewMessage(i);
      if (!m || m.type !== 'todo' || !m.mid || !runtime || typeof runtime.toggleTodo !== 'function') return;
      runtime.toggleTodo(m.mid).then(function (res) {
        if (!res || res.ok === false) { toast('待办状态未保存，请重试'); return; }
        if (typeof window.b2Detail === 'function') window.b2Detail(i);
      }).catch(function () { toast('待办状态未保存，请重试'); });
    };
    var prevChatQuoteText = window.chatQuoteText;
    window.chatQuoteText = function (m) {
      if (!m || typeof m !== 'object') return '';
      if (m.type === 'group_poll' || m.type === 'poll') {
        var p = m.poll && typeof m.poll === 'object' ? m.poll : {};
        return '[ 投票 ] ' + String(p.question || m.text || '');
      }
      if (m.type === 'group_chain' || m.type === 'chain') {
        var c = m.chain && typeof m.chain === 'object' ? m.chain : {};
        return '[ 接龙 ] ' + String(c.title || m.text || '');
      }
      if (m.type === 'gift' || m.type === 'family') {
        var g = m.gift && typeof m.gift === 'object' ? m.gift : {};
        return '[ 礼物 ] ' + String(g.name || m.text || '');
      }
      if (m.type === 'anniversary') {
        var a = m.anniversary && typeof m.anniversary === 'object' ? m.anniversary : {};
        return '[ 纪念日 ] ' + String(a.name || m.text || '') + (a.date || m.date ? ' · ' + String(a.date || m.date) : '');
      }
      if (m.type === 'narration') return '（' + String(m.text || '') + '）';
      if (m.type === 'music' || m.type === 'music_invite' || m.type === 'musicShare') {
        var mu = m.music && typeof m.music === 'object' ? m.music : {};
        var track = String(mu.trackName || mu.name || m.trackName || m.text || '');
        var artist = String(mu.artist || m.artist || '');
        return '《' + track + '》' + (artist ? ' — ' + artist : '');
      }
      if (m.type === 'todo') {
        var items = m.todo && Array.isArray(m.todo.items) ? m.todo.items : [];
        return '[ 待办 ] ' + String(m.text || items.map(function (x) { return x && x.text || ''; }).filter(Boolean).join(' / '));
      }
      if (m.type === 'momentShare') return '[ 朋友圈分享 ] ' + String(m.text || '');
      if (m.type === 'gameResult') return '[ 游戏结果 ] ' + String(m.text || '');
      if (m.type === 'card') {
        var card = m.card && typeof m.card === 'object' ? m.card : {};
        return '[ 名片 ] ' + String(m.text || card.name || m.name || '');
      }
      if (typeof prevChatQuoteText === 'function') return prevChatQuoteText.call(this, m);
      return String(m.text || '[ 消息 ]');
    };
    // The established Stage11 group overlay is loaded only on an explicit group call.
    var groupCallAssetPromise;
    function loadGroupCallOverlay() {
      if (groupCallAssetPromise) return groupCallAssetPromise;
      var assets=[];
      function load(node){
        assets.push(node);
        return new Promise(function(resolve,reject){
          node.addEventListener('load',resolve,{once:true});
          node.addEventListener('error',reject,{once:true});
          document.head.append(node);
        });
      }
      var css=document.createElement('link');css.rel='stylesheet';css.href='../call/call-overlay.css';
      var js=document.createElement('script');js.src='../call/call-overlay.js';
      groupCallAssetPromise=Promise.all([load(css),load(js)]).then(function(){
        if(!window.MAOMAOCallExperience?.start)throw Error('GROUP_CALL_UNAVAILABLE');
        return window.MAOMAOCallExperience;
      }).catch(function(e){assets.forEach(function(n){n.remove();});groupCallAssetPromise=null;throw e;});
      return groupCallAssetPromise;
    }
    async function startFormalGroupCall(owner,resume) {
      var cid=String(owner?.id||''),account=runtime.callAccountId?.(),scope=window.__MAO_ACCOUNT_SCOPE__;
      function ownsAccount(){return !!account&&window.__MAO_ACCOUNT_SCOPE__===scope&&runtime.callAccountId?.()===account;}
      function groupNow(){return ownsAccount()&&runtime.current?.()===owner&&owner.type==='group'?groupById(cid):null;}
      if(!cid||!groupNow()){toast('当前群通话暂不可用');return;}
      try {
        var experience=await loadGroupCallOverlay(), group=groupNow();
        if(!group)return;
        var mid=resume?.mid||'group_call_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8);
        var adapter={
          valid:function(){return !!groupNow();},
          resume:resume||null,
          remember:function(state){if(groupNow())window.MaoGroupCallResume?.write(Object.assign({},state,{account:account,cid:cid,mid:mid}));},
          forget:function(){window.MaoGroupCallResume?.clear(mid);},
          speaker:function(){return groupNow()?runtime.groupCallSpeaker?.(account,cid)||'':'';},
          participants:function(){
            var g=groupNow();
            return g?groupDisplayMembers(g).filter(function(m){return !m.isSelf&&!m.missing;}).map(function(m){
              return {id:m.id,name:m.displayName,avatar:m.secret?'':m.avatar,title:m.roleLabel};
            }):[];
          },
          history:function(){
            if(!groupNow())return [];
            var rows=readJSON('chat_history_'+cid,[]);
            return Array.isArray(rows)?rows:[];
          },
          send:function(text,onSaved){return groupNow()?runtime.sendText(text,{onUserPersisted:onSaved}):{ok:false};},
          save:function(receipt){
            if(!ownsAccount()||!groupById(cid)||!window.ChatHistoryAtomic?.appendManyIf)return Promise.resolve(false);
            var row=Object.assign({},receipt,{mid:mid,callId:mid});
            return window.ChatHistoryAtomic.appendManyIf(cid,[row],function(){return ownsAccount()&&!!groupById(cid);},[])
              .then(function(result){if(result?.ok&&groupNow())runtime.refresh?.();return !!result?.ok;});
          }
        };
        closeOverlay();
        if(!experience.start(resume?.mode==='video'?'group-video':'group',{id:cid,name:groupName(group),avatar:safeAvatar(group.avatar)},adapter))toast('群通话暂不可用');
      } catch(_){if(groupNow())toast('群通话没有打开，请重试');}
    }
    window.extraMatrixAction = function (i) {
      closeMatrix();
      if (i === 18) return window.pickChatLivePhoto();
      if (i === 0) { window.v21R4Money('transfer'); return; }
      if (i === 1) { window.composeSpecial('gift'); return; }
      if (i === 2) { return window.chatStickerMenu(); }
      if (i === 3) { return window.b1VoiceInput(); }
      if (i === 4) { return window.openRoleDate('chat'); }
      if (i === 5) {
        var replay = function () {
          if (window.__maoReplayLast) return window.__maoReplayLast();
          auditUnavailable('重玩', '重玩运行时不可用，原回复未修改。');
        };
        if (typeof window.confirmAction === 'function') window.confirmAction('重玩上一条回复？', '将基于当前上下文重新生成，新回复成功后才替换旧回复。', replay);
        else replay();
        return;
      }
      if (i === 6) { window.composeSpecial('anniversary'); return; }
      if (i === 7) { window.v21R4Narration(); return; }
      if (i === 8) {
        var liveActive = activeConversation();
        if (!liveActive || liveActive.type !== 'role') { auditUnavailable('直播间', '直播间仅支持角色单聊入口。'); return; }
        try { localStorage.setItem('phone_current_contact', String(liveActive.id)); } catch (_) {}
        location.href = '../../companion/live.html?roleId=' + encodeURIComponent(String(liveActive.id));
        return;
      }
      if (i === 9) { return window.showChatModeMenu(); }
      if (i === 10) { return window.v19GenerateReply(); }
      var active = activeConversation();
      if (i === 11) {
        if (active && active.type === 'group') window.composeGroupInteraction('poll');
        else auditUnavailable('群投票', '群投票仅支持群聊。');
        return;
      }
      if (i === 12) {
        if (active && active.type === 'group') window.composeGroupInteraction('chain');
        else auditUnavailable('群接龙', '群接龙仅支持群聊。');
        return;
      }
      if (i === 13 && active && active.type === 'group') { return startFormalGroupCall(active); }
      if (prevExtraMatrix) return prevExtraMatrix.apply(this, arguments);
    };
    window.v21R4SendPoll = function () { return window.v21R4SendGroupInteraction('poll'); };
    window.v21R4Menu = function () { closeOverlay(); if (typeof window.toggleMatrix === 'function') { var m = document.getElementById('matrix'); if (m && !m.classList.contains('active')) window.toggleMatrix(); } };

    /* ===== 第四轮：朋友圈发布者数据源（正式本人 + 角色库，替换 UNA/AKI/AMBER 样机） ===== */
    var r4MomentPubIndex = 0;
    window.__R4_MOMENT_PUBLISHERS__ = function () {
      var list = [];
      var self = selfIdentity((activeConversation() || {}).id || '');
      list.push({ id: 'me', name: profileName() || self.name || '我', avatar: self.avatar || '', handle: self.handle || '' });
      roles().forEach(function (role) {
        var nm = roleName(role);
        if (!nm) return;
        list.push({ id: String(role.id), name: nm, avatar: role.avatar || role.avatarUrl || role.portrait || '', handle: role.wechatId || role.account || '' });
      });
      return list;
    };
    window.renderMomentRoles = function () {
      var host = document.getElementById('composeRoleIndex');
      if (!host) return;
      var list = window.__R4_MOMENT_PUBLISHERS__();
      if (r4MomentPubIndex >= list.length) r4MomentPubIndex = 0;
      host.innerHTML = '<div class="role-strip">' + list.map(function (p, i) {
        var on = i === r4MomentPubIndex;
        return '<button type="button" class="role-item' + (on ? ' active' : '') + '" aria-pressed="' + on + '" onclick="window.chooseMomentRole(' + i + ')">' +
          '<div class="photo photo-gray"' + photoStyle(p.avatar) + '></div><span>' + esc(String(p.name).toUpperCase()) + '</span></button>';
      }).join('') + '</div>';
      window.__R4_MOMENT_PUBLISHER__ = list[r4MomentPubIndex] || list[0];
    };
    window.chooseMomentRole = function (i) {
      // P0-10：角色切换会使进行中的角色朋友圈生成结果失效，避免回填错角色。
      window.__R6_MOMENT_ROLE_TOKEN__ = (window.__R6_MOMENT_ROLE_TOKEN__ || 0) + 1;
      var list = window.__R4_MOMENT_PUBLISHERS__();
      r4MomentPubIndex = (Number(i) >= 0 && Number(i) < list.length) ? Number(i) : 0;
      window.renderMomentRoles();
    };
    if (window.MaoV21Chat && typeof window.MaoV21Chat.createMoment === 'function' && !window.MaoV21Chat.createMoment.__r4Publisher) {
      var r4OrigCreateMoment = window.MaoV21Chat.createMoment;
      window.MaoV21Chat.createMoment = function (input) {
        input = input || {};
        var pub = window.__R4_MOMENT_PUBLISHER__;
        if (pub && pub.id && pub.id !== 'me') {
          input = Object.assign({}, input, { authorId: pub.id, author: pub.name, avatar: pub.avatar || '' });
        } else {
          input = Object.assign({}, input, { authorId: 'me' });
        }
        return r4OrigCreateMoment.call(this, input);
      };
      window.MaoV21Chat.createMoment.__r4Publisher = true;
    }
    // R21 内联脚本在解析时已用样机数据渲染过一次发布者条；这里覆盖函数后立即用正式数据重绘。
    try { window.renderMomentRoles(); } catch (_) {}

    // 第五轮 P0-09：在所有正式 renderChat 包装完成之后挂接自动翻译扫描。
    if (typeof window.renderChat === 'function') {
      var r5PrevRenderChat = window.renderChat;
      window.renderChat = function () {
        var out = r5PrevRenderChat.apply(this, arguments);
        try { r5RunAutoTranslation(arguments[0] && arguments[0].from); } catch (_) {}
        return out;
      };
      window.renderChat.__r5AutoWrapped = true;
      // A warm hard reload can open the role before this adapter attaches.
      try { r5RunAutoTranslation(); } catch (_) {}
    }
  }


  /* ===== 第四轮补充专项：背景图片点击更换与持久化（复用 MAOMAOWallpaperStore，r21 与 home 共用） ===== */
  // Start one scoped IDB read as soon as the store loads. Consume it only
  // on the first matching route, after runtime identity has been resolved.
  var entryWallpaper;
  if (isR21 && window.__maoWallpaperReady && window.__MAO_V21_CHAT_ID__ &&
      window.__MAO_V21_CHAT_NAME__ && !new URLSearchParams(location.search).get('page')) {
    var entryKey = 'chat_bg_' + window.__MAO_V21_CHAT_ID__;
    var entryAccount = (window.__MAO_ACCOUNT_SCOPE__ || {}).accountId;
    entryWallpaper = window.__maoWallpaperReady.then(function () {
      if (entryAccount !== (window.__MAO_ACCOUNT_SCOPE__ || {}).accountId) return '';
      return window.MAOMAOWallpaperStore.getByKey(entryKey);
    }).catch(function () { return ''; });
  }
  function installR4BackgroundPicker() {
      if (window.__r4BgPickerInstalled) return;
      window.__r4BgPickerInstalled = true;
      var CACHE = {};
      var backgroundRevisions = Object.create(null);
      function nextBackgroundRevision(key) { if (key === entryKey) entryWallpaper = null; return backgroundRevisions[key] = (backgroundRevisions[key] || 0) + 1; }
      var state4 = { key: '', label: '', draft: '' };

      function store() { return window.MAOMAOWallpaperStore || null; }
      function lsGet(key) { try { return localStorage.getItem('r4bg_' + key) || ''; } catch (_) { return ''; } }
      function readKey(key) {
        var s = store();
        var fallback = lsGet(key);
        if (!s || typeof s.getByKey !== 'function') return Promise.resolve(fallback);
        return Promise.resolve().then(function () { return s.getByKey(key); })
          .then(function (v) { return v || fallback; }).catch(function () { return fallback; });
      }
      function writeKey(key, dataUrl) {
        nextBackgroundRevision(key);
        var s = store();
        var p = (s && typeof s.saveByKey === 'function')
          ? Promise.resolve().then(function () { return s.saveByKey(key, dataUrl); }).then(function () { return true; }).catch(function () { return false; })
          : Promise.resolve(false);
        return p.then(function (ok) {
          if (ok) { try { localStorage.removeItem('r4bg_' + key); } catch (_) {} return true; }
          try { localStorage.setItem('r4bg_' + key, dataUrl); return true; } catch (_) { return false; }
        });
      }
      function removeKey(key) {
        nextBackgroundRevision(key);
        var s = store();
        try { localStorage.removeItem('r4bg_' + key); } catch (_) {}
        if (s && typeof s.removeByKey === 'function') { try { Promise.resolve(s.removeByKey(key)).catch(function () {}); } catch (_) {} }
        return Promise.resolve();
      }
      function cid() {
        try { var c = activeConversation() || {}; return String(c.id || c.contactId || 'me'); } catch (_) { return 'me'; }
      }
      function archiveCoverKey(surface) {
        // Distinct personal cover keys. Do not share with chat wallpaper, group
        // covers or the other archive page. Scope even legacy local fallback.
        var account=String((window.__MAO_ACCOUNT_SCOPE__ || {}).accountId || 'local');
        return 'chat_archive_cover_'+surface+'_'+encodeURIComponent(account);
      }
      function personalCoverKey(key) {
        return key==='moments_cover_bg'||key===archiveCoverKey('favorites')||key===archiveCoverKey('blocked');
      }
      function currentKeyFor(surface) {
        if (surface==='favorites'||surface==='blocked') return archiveCoverKey(surface);
        if (surface === 'moments') return 'moments_cover_bg';
        if (surface === 'offline') return 'offline_scene_bg_' + cid();
        if (surface === 'chatSettings') return 'role_cover_' + cid();
        if (surface === 'groupSettings') return 'group_cover_' + cid();
        if (surface === 'chat') return 'chat_bg_' + cid();
        return '';
      }
      function elFor(key) {
        if (key===archiveCoverKey('favorites')) return document.querySelector('#p-favorites .hero > .photo');
        if (key===archiveCoverKey('blocked')) return document.querySelector('#p-blocked .hero > .photo');
        if (key === 'moments_cover_bg') return document.querySelector('#p-moments .moment-cover > .photo');
        if (key.indexOf('offline_scene_bg') === 0) return document.querySelector('#p-offline .scene-bg');
        if (key === 'role_cover_' + cid()) return document.querySelector('#p-chatSettings .hero > .photo');
        if (key === 'group_cover_' + cid()) return document.getElementById('groupCover');
        return null;
      }
      function rememberOrig(el) {
        if (!el) return;
        if (!el.__r4Orig) el.__r4Orig = { bg: el.style.backgroundImage || '', cls: el.className || '' };
      }
      // R21 has already selected the requested conversation by the end of
      // DOMContentLoaded. Paint its cached image before the timer queue drains.
      var earlyImage = '';
      if (entryWallpaper) {
        document.addEventListener('DOMContentLoaded', function () {
          var pending = entryWallpaper;
          if (!pending) return;
          pending.then(function (value) {
            var state = window.__MAO_V21_R21_STATE__;
            if (!value || entryWallpaper !== pending || document.hidden ||
                entryAccount !== (window.__MAO_ACCOUNT_SCOPE__ || {}).accountId ||
                !state || state.page !== 'chat' || !state.bootstrappedConversation ||
                entryKey !== 'chat_bg_' + state.bootstrappedConversation.id ||
                entryKey !== 'chat_bg_' + state.contactId ||
                (activeConversation() && entryKey !== 'chat_bg_' + cid())) return;
            if (typeof window.r3ApplyWallpaperFallback === 'function') {
              window.r3ApplyWallpaperFallback(value);
              earlyImage = value;
            }
          });
        }, {once:true});
      }
      function applyKey(key, data) {
        if (key.indexOf('chat_bg_') === 0) {
          if (key !== 'chat_bg_' + cid()) return;
          var page = document.getElementById('p-chat');
          if (!page) return;
          if (earlyImage) {
            var same = data === earlyImage && key === entryKey && page.dataset.r4ChatBgApplied === '1';
            earlyImage = '';
            if (same) return;
          }
          if (data) {
            page.dataset.r4ChatBgApplied = '1';
            page.classList.add('r3-wallpaper-active');
            page.style.backgroundImage = 'linear-gradient(rgba(247,247,247,var(--mao-chat-wallpaper-wash,.24)),rgba(247,247,247,var(--mao-chat-wallpaper-wash,.24))),url("' + data + '")';
          } else if (page.dataset.r4ChatBgApplied === '1') {
            delete page.dataset.r4ChatBgApplied;
            page.classList.remove('r3-wallpaper-active');
            page.style.backgroundImage = '';
            if (typeof window.__maoV21ApplySettingsBg === 'function') window.__maoV21ApplySettingsBg();
          }
          return;
        }
        var el = elFor(key);
        if (!el) return;
        rememberOrig(el);
        if (data) {
          el.style.backgroundImage = 'url("' + data + '")';
          el.dataset.r4BgApplied = '1';
        } else if (key===archiveCoverKey('favorites') || key===archiveCoverKey('blocked')) {
          // 收藏/黑名单封面未自定义时不用演示图，只留 .photo 的 CSS 灰 #dedede。
          el.style.backgroundImage = '';
          el.classList.remove('snow','forest','ridge');
          delete el.dataset.r4BgApplied;
        } else {
          el.style.backgroundImage = el.__r4Orig.bg;
          el.className = el.__r4Orig.cls;
          delete el.dataset.r4BgApplied;
        }
      }
      function legacyOf(key) {
        return key && key.indexOf('offline_scene_bg_') === 0 ? 'offline_scene_bg' : '';
      }
      function loadInto(key) {
        if (!key) return Promise.resolve('');
        var first = key === entryKey && entryAccount === (window.__MAO_ACCOUNT_SCOPE__ || {}).accountId && entryWallpaper;
        if (key.indexOf('chat_bg_') === 0) entryWallpaper = null;
        var revision = nextBackgroundRevision(key);
        var account = String((window.__MAO_ACCOUNT_SCOPE__ || {}).accountId || '');
        var owner = cid();
        var read = first ? first.then(function (value) { return value || lsGet(key); }) :
          Promise.resolve(window.__maoWallpaperReady).then(function () {
            if (account !== String((window.__MAO_ACCOUNT_SCOPE__ || {}).accountId || '') || revision !== backgroundRevisions[key]) return '';
            return readKey(key);
          });
        return read.then(function (data) {
          if (data) return data;
          var legacy = legacyOf(key);
          if (!legacy) return '';
          var suppressed = false;
          try { suppressed = !!localStorage.getItem('r4bg_scoped_reset_' + key); } catch (_) {}
          if (suppressed) return '';
          return readKey(legacy); // 兼容旧版全局 offline_scene_bg，不删除旧数据
        }).then(function (data) {
          if (revision !== backgroundRevisions[key] || account !== String((window.__MAO_ACCOUNT_SCOPE__ || {}).accountId || '') ||
              (!personalCoverKey(key) && owner !== cid())) return '';
          CACHE[key] = data || '';
          applyKey(key, data || '');
          return data || '';
        });
      }
      function visibleBackgroundSurface() {
        var r21 = window.__MAO_V21_R21_STATE__;
        if (r21 && r21.page) return r21.page;
        var page = document.querySelector('.page.active');
        return page ? page.id.replace(/^p-/, '') : '';
      }
      window.v21LoadSettingsCover = function () {
        if (document.hidden || visibleBackgroundSurface() !== 'chatSettings') return Promise.resolve('');
        return loadInto('role_cover_' + cid());
      };
      function loadVisibleBackground() {
        if (document.hidden) return;
        var surface = visibleBackgroundSurface();
        var key = currentKeyFor(surface);
        if (key) loadInto(key);
      }

      var R5_BG_PRESETS = ['snow', 'forest', 'ridge'];
      function r5PresetUrl(name) {
        return new URL('../chat/assets/r21-' + name + '.jpg', location.href).href;
      }
      function r5PresetOf(data) {
        if (!data) return '';
        var value = String(data);
        for (var i = 0; i < R5_BG_PRESETS.length; i++) {
          var name = R5_BG_PRESETS[i];
          if (value === r5PresetUrl(name) || value.indexOf('r21-' + name + '.jpg') >= 0) return name;
        }
        return '';
      }
      function r5RenderPickerBody() {
        var selected = state4.selected || r5PresetOf(state4.draft);
        var hasLocal = !!(state4.draft && !selected);
        var previewBg = state4.draft ? 'background-image:url(&quot;' + esc(state4.draft) + '&quot;)' : '';
        return '<div class="sysheader"><span>BACKGROUND</span><span>ARCHIVE</span></div>' +
          '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:10px">' + esc(state4.label) + '</p>' +
          '<div class="photo wallpaper-preview' + (selected ? ' ' + selected : '') + '" id="r4BgPreviewStage" style="height:170px;margin-bottom:18px;border-radius:2px;background-size:cover;background-position:center;' + previewBg + '"><span class="mono" style="position:absolute;bottom:10px;right:10px;color:#fff;background:rgba(0,0,0,.25);padding:2px 6px">' + (selected ? 'PREVIEW / 0' + (R5_BG_PRESETS.indexOf(selected) + 1) : hasLocal ? 'PREVIEW / LOCAL' : 'PREVIEW / DEFAULT') + '</span></div>' +
          '<div class="section-label"><span>SELECT ARCHIVE IMAGE</span></div>' +
          '<div class="wp-grid" id="r4BgGrid">' +
            R5_BG_PRESETS.map(function (name, index) {
              return '<button class="photo ' + name + (selected === name ? ' selected' : '') + '" type="button" aria-label="预设背景 ' + name + '" aria-pressed="' + (selected === name) + '" onclick="window.v21R4BgPreset(\'' + name + '\',this)"><span class="index">0' + (index + 1) + '</span></button>';
            }).join('') +
            '<button class="plus-tile' + (hasLocal ? ' selected' : '') + '" type="button" aria-label="本地图片" title="本地图片" onclick="window.v21R4BgPick()">+</button>' +
          '</div>' +
          '<div class="setting-row" role="button" tabindex="0" data-i="01" onclick="window.v21R4BgPick()"><span>更换背景</span><span class="value">[ SELECT ]</span></div>' +
          '<div class="setting-row" role="button" tabindex="0" data-i="02" onclick="window.v21R4BgReset()"><span>恢复默认</span><span class="value">[ RESET ]</span></div>' +
          '<div class="actions"><button class="close" type="button" onclick="closeOverlay()" aria-label="关闭背景选择器">[ CLOSE / CANCEL ]</button>' +
          '<button class="primary" type="button" id="r4BgSaveDraft" onclick="window.v21R4BgSave()">[ SAVE ]</button></div>' +
          '<input id="r4BgFile" type="file" accept="image/*" style="position:absolute;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0" onchange="window.v21R4BgFile(this)">';
      }
      function openPicker(key, label) {
        state4.key = key; state4.label = label || '背景图片'; state4.draft = '';
        state4.selected = ''; state4.touched = false;
        var cached = CACHE[key] || '';
        state4.draft = cached;
        state4.selected = r5PresetOf(cached);
        try { closeOverlay(); } catch (_) {}
        showOverlay(r5RenderPickerBody());
        var atOpenKey = key;
        // 读取 IndexedDB 中已持久化背景（异步）并刷新为当前选中态，不改变用户正在进行的操作。
        readKey(key).then(function (data) {
          if (state4.key !== atOpenKey) return;
          if (state4.touched) return;
          state4.draft = data || '';
          state4.selected = r5PresetOf(data);
          CACHE[key] = data || '';
          var host = document.getElementById('overlayContent');
          if (host && document.getElementById('overlay').classList.contains('active') && !state4.touched) {
            host.innerHTML = r5RenderPickerBody();
          }
        }).catch(function () {});
      }
      function selectPreset(name) {
        if (R5_BG_PRESETS.indexOf(name) < 0) return;
        state4.draft = r5PresetUrl(name);
        state4.selected = name;
        state4.touched = true;
        var preview = document.getElementById('r4BgPreviewStage');
        if (preview) {
          preview.className = 'photo wallpaper-preview ' + name;
          preview.style.backgroundImage = 'url("' + state4.draft + '")';
          var mono = preview.querySelector('.mono');
          if (mono) mono.textContent = 'PREVIEW / 0' + (R5_BG_PRESETS.indexOf(name) + 1);
        }
        var grid = document.getElementById('r4BgGrid');
        if (grid) {
          $$('.wp-grid button', grid).forEach(function (btn) { btn.classList.remove('selected'); btn.setAttribute('aria-pressed', 'false'); });
          var chosen = grid.querySelector('.photo.' + name);
          if (chosen) { chosen.classList.add('selected'); chosen.setAttribute('aria-pressed', 'true'); }
        }
      }
      function pickFile() {
        var input = document.getElementById('r4BgFile');
        if (input) { input.value = ''; input.click(); }
      }
      function readAndPreview(file, onCover) {
        if (!file) return;
        if (!/^image\//i.test(file.type || '')) { try { toast('请选择图片文件'); } catch (_) {} return; }
        var reader = new FileReader();
        reader.onerror = function () { try { toast('图片读取失败'); } catch (_) {} };
        reader.onload = function () {
          var img = new Image();
          img.onerror = function () { try { toast('图片读取失败'); } catch (_) {} };
          img.onload = function () {
            var maxSide = 1600, w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            var scale = Math.min(1, maxSide / Math.max(w, h || 1));
            var out;
            try {
              var canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
              canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
              out = canvas.toDataURL('image/jpeg', 0.86);
            } catch (_) { out = String(reader.result || ''); }
            if (onCover) {
              if (!/^data:image\//i.test(out)) { toast('封面处理失败，已保留原图'); return; }
              onCover(out);
              return;
            }
            state4.draft = out;
            state4.selected = '';
            state4.touched = true;
            showOverlay('<div class="sysheader"><span>PREVIEW</span><span>BACKGROUND</span></div>' +
              '<p class="serif" style="font-size:15px;line-height:1.8;margin-bottom:10px">' + esc(state4.label) + '</p>' +
              '<div id="r4BgPreview" style="width:100%;height:170px;margin-bottom:12px;background:url(&quot;' + out + '&quot;) center/cover no-repeat;border:1px solid var(--line)"></div>' +
              '<div class="actions"><button type="button" onclick="window.v21R4BgOpen()">[ BACK ]</button>' +
              '<button type="button" class="primary" onclick="window.v21R4BgSave()">[ SAVE ]</button></div>', true);
          };
          img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      }
      function saveDraft() {
        if (!state4.draft || !state4.key) return;
        var key = state4.key, draft = state4.draft;
        writeKey(key, draft).then(function (ok) {
          if (!ok) { try { toast('背景保存失败，请重试'); } catch (_) {} return; }
          try { localStorage.removeItem('r4bg_scoped_reset_' + key); } catch (_) {}
          CACHE[key] = draft;
          applyKey(key, draft);
          try { closeOverlay(); toast('背景已保存'); } catch (_) {}
        });
      }
      function resetKey() {
        var key = state4.key;
        if (!key) return;
        removeKey(key).then(function () {
          // 仅本角色恢复默认：不清空旧版全局键，只写本角色的抑制标记，避免回退显示旧图。
          if (legacyOf(key)) { try { localStorage.setItem('r4bg_scoped_reset_' + key, '1'); } catch (_) {} }
          CACHE[key] = '';
          applyKey(key, '');
          try { closeOverlay(); toast('已恢复默认背景'); } catch (_) {}
        });
      }

      window.v21R4BgPreset = function (name, btn) { selectPreset(name); };
      // 第五轮：供 R21 原稿 #p-wallpaper 页面（设置→聊天背景）复用同一正式存储/应用链路。
      window.v21R4LoadBgValue = function (key) { return readKey(key).then(function (v) { return v || ''; }); };
      window.v21R4SaveBgValue = function (key, data) { return writeKey(key, data); };
      window.v21R4RemoveBgValue = function (key) { return removeKey(key).then(function () { return true; }); };
      window.v21R4ApplyBgValue = function (key, data) { nextBackgroundRevision(key); CACHE[key] = data || ''; applyKey(key, data || ''); };
      window.v21R4BgOpen = function (key, label) {
        var surface = key || '';
        if (!surface) surface = currentKeyFor(surface);
        openPicker(key || state4.key, label || state4.label);
      };
      window.v21R4BgPick = pickFile;
      window.v21R4BgFile = function (input) { readAndPreview(input && input.files && input.files[0]); };
      window.v21R4BgSave = saveDraft;
      window.v21R4BgReset = resetKey;

      // Covers use the existing image reader without opening the wallpaper editor.
      var archiveSelectionRevision = Object.create(null);
      function chooseCover(key) {
        if(!key)return;
        var owner = r5CoverOwner(key);
        var archive = key===archiveCoverKey('favorites') || key===archiveCoverKey('blocked');
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        // Keep the actual archive input in the document while opening the native
        // picker, including mobile WebKit. No layout change or extra overlay.
        if (archive) {
          var prior = document.getElementById('v21ArchiveCoverInput');
          if (prior) prior.remove();
          input.id = 'v21ArchiveCoverInput';
          input.hidden = true;
          document.body.appendChild(input);
          input.addEventListener('cancel',function(){input.remove();},{once:true});
        }
        input.onchange = function () {
          var file = input.files && input.files[0];
          if (archive) input.remove();
          if (!file || owner !== r5CoverOwner(key)) return;
          var selection = archive
            ? (archiveSelectionRevision[key] = (archiveSelectionRevision[key] || 0) + 1)
            : 0;
          function valid() {
            return owner === r5CoverOwner(key) &&
              (!archive || selection === archiveSelectionRevision[key]);
          }
          readAndPreview(file, async function (data) {
            if (!valid()) return;
            var ok = await writeKey(key, data);
            if (!valid()) return;
            if (!ok) { toast('封面保存失败'); return; }
            nextBackgroundRevision(key);
            CACHE[key] = data;
            applyKey(key, data);
          });
        };
        input.click();
      }
      function r5CoverOwner(key) {
        return String((window.__MAO_ACCOUNT_SCOPE__ || {}).accountId || '') + ':' + (personalCoverKey(key)?key:cid());
      }
      window.v21ChooseArchiveCover=function(surface){if(surface==='favorites'||surface==='blocked'){if(visibleBackgroundSurface()===surface)chooseCover(archiveCoverKey(surface));}};
      window.v21LoadArchiveCover=function(surface){if((surface==='favorites'||surface==='blocked')&&!document.hidden)return loadInto(archiveCoverKey(surface));return Promise.resolve('');};
      var SURFACES = [
        ['#p-chatSettings .hero', 'chatSettings', '对话设置封面'],
        ['.group-cover', 'groupSettings', '群聊设置顶部背景'],
        ['#p-moments .moment-cover', 'moments', '朋友圈封面']
      ];
      function onCaptureClick(e) {
        var t = e.target;
        if (!t || !t.closest) return;
        for (var i = 0; i < SURFACES.length; i++) {
          var el = t.closest(SURFACES[i][0]);
          if (el && el.closest('.page')) {
            var page = el.closest('.page');
            if (page.classList.contains('active') && !el.closest('#overlay')) {
              e.preventDefault(); e.stopPropagation();
              chooseCover(currentKeyFor(SURFACES[i][1]));
              return;
            }
          }
        }
      }
      document.addEventListener('click', onCaptureClick, true);
      document.addEventListener('keydown', function (e) {
        if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('setting-row') && e.target.closest('#overlay')) {
          e.preventDefault(); e.target.click();
        }
      });

      if (typeof window.renderRoute === 'function') {
        var prevRoute4 = window.renderRoute;
        window.__maoR4OwnsChatWallpaper = true;
        window.renderRoute = function (id) {
          var r = prevRoute4.apply(this, arguments);
          try {
            if (!document.hidden && (id === 'moments' || id === 'offline' || id === 'groupSettings' || id === 'chat')) loadInto(currentKeyFor(id));
          } catch (_) {}
          return r;
        };
      }
      // Only restore the currently displayed background; other surfaces load on entry.
      setTimeout(loadVisibleBackground, 0);
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) loadVisibleBackground();
      });
  }

  function install() {
    window.newGroup = window.v21OpenGroupCreator;
    try { installR4BackgroundPicker(); } catch (e) { window.__r4BgInstallErr = String(e && e.stack || e); }
    if (isR34) {
      window.v21R34OpenChat.__wrapped = true;
      window.openChat = function (id, mid) { return window.v21R34OpenChat(id, mid); };
    }
    if (isR21) {
      if (window.MaoV21Chat) { try { installR21(); } catch (e) { window.__r4InstallErr = String(e && e.stack || e); } return; }
      // 构建产物下 bridge 可能晚于 DOMContentLoaded 才挂载 MaoV21Chat；短暂等待后重试，避免整层正式业务缺席。
      var r4Tries = 0;
      var r4Timer = setInterval(function () {
        if (window.MaoV21Chat) { clearInterval(r4Timer); try { installR21(); } catch (e) { window.__r4InstallErr = String(e && e.stack || e); } }
        else if (++r4Tries > 80) clearInterval(r4Timer);
      }, 100);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();