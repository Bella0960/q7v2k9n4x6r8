/*
 * MAOMAO Chat V21 business bridge — core conversation runtime.
 * Visual pages own DOM; this module only connects existing storage, context,
 * history atomic writer and chat transport. It never renders a legacy page.
 */
(function (global) {
  'use strict';

  var NS = global.MaoV21Chat = { version: 1 };
  var current = null;
  // 生成锁与流式草稿按会话隔离：A 会话在途请求不阻塞 B 会话，也不把临时气泡画进 B。
  var busyCountByConversation = Object.create(null);
  var paintTimerByConversation = Object.create(null);
  var paintTextByConversation = Object.create(null);

  function accountIdNow() {
    try {
      var meta = global.document && global.document.querySelector
        ? global.document.querySelector('meta[name="mao-account-id"]') : null;
      return meta && meta.content ? String(meta.content) : '';
    } catch (_) { return ''; }
  }

  function isConversationBusy(id) {
    var key = String(id == null ? '' : id);
    return !!(key && (busyCountByConversation[key] || 0) > 0);
  }

  // 一次生成只允许把 UI 副作用落到发起时的会话与账号；切换后旧响应只能静默写回原会话历史。
  function generationOwnerActive(conversation, accountId) {
    if (!conversation || !current || String(current.id) !== String(conversation.id)) return false;
    var nowAccount = accountIdNow();
    if (accountId && nowAccount && nowAccount !== String(accountId)) return false;
    return true;
  }

  function readJSON(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (raw == null || raw === '') return fallback;
      return JSON.parse(raw);
    } catch (_) { return fallback; }
  }

  function writeJSON(key, value) {
    global.localStorage.setItem(key, JSON.stringify(value));
  }

  function uid(prefix) {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return prefix + global.crypto.randomUUID();
    }
    return prefix + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  // 聊天媒体持久化：新发送的照片/文件写入正式 IndexedDB 媒体仓储（maomao-assets），
  // 消息历史只保存 assetId 与 owner 引用；展示时按需转回 data URL，旧 data URL 历史继续兼容。
  var chatMediaReads = new Map();
  function mediaRepository() {
    try {
      if (!global.PhoneStorage || typeof global.PhoneStorage.MediaRepository !== 'function') return null;
      if (!mediaRepository._instance) mediaRepository._instance = new global.PhoneStorage.MediaRepository();
      return mediaRepository._instance;
    } catch (_) { return null; }
  }
  function chatMediaOwnerId(conversation, mid, accountId) {
    if (!conversation || mid == null) return '';
    return String(accountId == null ? accountIdNow() : accountId) + ':' +
      String(conversation.type || '') + ':' + String(conversation.id) + ':' + String(mid);
  }
  NS.newMessageId = function () { return uid('mid_'); };
  NS.prepareOutgoingMedia = function (input, mimeType) {
    if (!current) return Promise.resolve({ ok: false, code: 'NO_ACTIVE_CONVERSATION' });
    var repo = mediaRepository();
    if (!repo) return Promise.resolve({ ok: false, code: 'MEDIA_UNAVAILABLE' });
    var conversation = current;
    var mid = uid('mid_');
    var ownerId = chatMediaOwnerId(conversation, mid);
    return repo.putBlob(input, {
      type: 'chat-media',
      mimeType: mimeType || 'application/octet-stream',
      ownerType: 'chat-message',
      ownerId: ownerId
    }).then(function (res) {
      if (!res || res.ok === false || !res.value || !res.value.assetId) {
        return { ok: false, code: res && res.error && res.error.code || 'MEDIA_SAVE_FAILED' };
      }
      return { ok: true, mid: mid, assetId: res.value.assetId, ownerId: ownerId, size: res.value.size };
    }).catch(function () { return { ok: false, code: 'MEDIA_SAVE_FAILED' }; });
  };
  function releaseAsset(assetId, ownerId) {
    var repo = mediaRepository();
    if (!repo || !assetId || !ownerId) return Promise.resolve(false);
    return Promise.resolve(repo.removeRef(assetId, 'chat-message', ownerId)).then(function () {
      return repo.removeAsset(assetId);
    }).then(function (res) {
      // 仍有其他消息/账号引用时 removeAsset 会拒绝，这是共享去重的正常保护。
      return !!(res && res.ok);
    }).catch(function () { return false; });
  }
  NS.releasePreparedMedia = function (prepared) {
    if (!prepared || !prepared.assetId || !prepared.ownerId) return Promise.resolve(false);
    return releaseAsset(prepared.assetId, prepared.ownerId);
  };
  NS.releaseMessageMedia = function (conversation, message) {
    if (!conversation || !message) return Promise.resolve(false);
    var ids = [];
    if (message.photoAssetId) ids.push(String(message.photoAssetId));
    if (message.file && message.file.assetId) ids.push(String(message.file.assetId));
    if (!ids.length) return Promise.resolve(false);
    var ownerId = chatMediaOwnerId(conversation, message.mid, accountIdNow());
    return Promise.all(ids.map(function (assetId) { return releaseAsset(assetId, ownerId); }))
      .then(function (list) { return list.some(Boolean); });
  };
  NS.releaseConversationMedia = function (conversation, rawList) {
    if (!conversation) return Promise.resolve(false);
    var items = Array.isArray(rawList) ? rawList.slice() : loadRaw(conversation.id);
    return Promise.all(items.map(function (message) {
      return NS.releaseMessageMedia(conversation, message);
    })).then(function (list) { return list.some(Boolean); });
  };
  NS.mediaDataUrl = function (assetId) {
    assetId = String(assetId || '');
    if (!/^as_[A-Z2-7]{32}$/.test(assetId)) return Promise.resolve('');
    if (chatMediaReads.has(assetId)) return chatMediaReads.get(assetId);
    var repo = mediaRepository();
    if (!repo) return Promise.resolve('');
    var job = Promise.resolve(repo.toDataUrl(assetId)).then(function (res) {
      if (!res || res.ok === false || typeof res.value !== 'string') {
        chatMediaReads.delete(assetId);
        return '';
      }
      return res.value;
    }).catch(function () { chatMediaReads.delete(assetId); return ''; });
    chatMediaReads.set(assetId, job);
    return job;
  };

  // 朋友圈图片复用正式 MediaRepository（maomao-assets），持久化仅保存 assetId。
  // 读取结果按 assetId 缓存；账号切换时页面整体重载/隔离存储，缓存不会串账号。
  var momentMediaCache = new Map();
  NS.momentImageCached = function (assetId) {
    assetId = String(assetId || '');
    return momentMediaCache.get(assetId) || '';
  };
  NS.resolveMomentImages = function (assetIds) {
    var ids = Array.isArray(assetIds) ? assetIds.slice() : [];
    return Promise.all(ids.map(function (assetId) {
      assetId = String(assetId || '');
      if (!/^as_[A-Z2-7]{32}$/.test(assetId)) return '';
      if (momentMediaCache.has(assetId)) return momentMediaCache.get(assetId);
      return NS.mediaDataUrl(assetId).then(function (url) {
        if (url) momentMediaCache.set(assetId, url);
        return url || '';
      });
    }));
  };

  function momentImageSource(input) {
    if (input instanceof Blob) return Promise.resolve(input);
    if (typeof input === 'string' && input.indexOf('blob:') === 0) {
      return fetch(input).then(function (response) {
        if (!response.ok) throw new Error('MOMENT_BLOB_READ_FAILED');
        return response.blob();
      });
    }
    if (typeof input === 'string' && input.indexOf('data:') === 0) return Promise.resolve(input);
    return Promise.reject(new Error('UNSUPPORTED_MOMENT_IMAGE'));
  }

  function releaseMomentAsset(assetId, postId) {
    var repo = mediaRepository();
    if (!repo || !assetId) return Promise.resolve(false);
    return Promise.resolve(repo.removeRef(assetId, 'moment-image', String(postId)))
      .then(function () { return repo.removeAsset(assetId); })
      .then(function (res) { return !!(res && res.ok); })
      .catch(function () { return false; });
  }

  // 发布朋友圈图片：先把本地图片写入正式媒体仓储，再以 imageAssetIds 持久化动态。
  // 不使用独立的朋友圈数据库，也不修改已正常工作的聊天媒体链路。
  NS.createMomentWithMedia = async function (input) {
    input = input || {};
    var text = String(input.text || '').trim();
    var sources = Array.isArray(input.images) ? input.images.filter(Boolean) : [];
    if (!text && !sources.length) return { ok: false, code: 'EMPTY_MOMENT' };
    var repo = mediaRepository();
    if (!repo) return { ok: false, code: 'MEDIA_UNAVAILABLE' };
    var raw = global.localStorage.getItem('moments');
    var list;
    try { list = raw === null ? [] : JSON.parse(raw); } catch (_) { return { ok: false, code: 'INVALID_MOMENTS' }; }
    if (!Array.isArray(list)) return { ok: false, code: 'INVALID_MOMENTS' };
    var now = Date.now();
    var authorId = input.authorId != null && String(input.authorId).trim() ? String(input.authorId) : 'me';
    var isSelf = authorId === 'me';
    var postId = (isSelf ? 'moment_me_' : 'moment_role_') + now.toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    if (!isSelf && input.actionId) {
      var existing = list.find(function (row) { return row && row.actionId === input.actionId && row.authorId === authorId; });
      if (existing) return { ok: true, post: existing, duplicate: true };
    }
    var assetIds = [];
    try {
      for (var i = 0; i < sources.length; i += 1) {
        var src = sources[i];
        var blob = await momentImageSource(src);
        var mime = blob && blob.type ? blob.type : 'image/jpeg';
        var saved = await repo.putBlob(blob, {
          type: 'image', mimeType: mime, ownerType: 'moment-image', ownerId: postId
        });
        if (!saved || saved.ok === false || !saved.value || !saved.value.assetId) {
          throw new Error('MOMENT_MEDIA_SAVE_FAILED');
        }
        assetIds.push(saved.value.assetId);
        var data = await repo.toDataUrl(saved.value.assetId);
        if (data && data.ok && typeof data.value === 'string') {
          momentMediaCache.set(saved.value.assetId, data.value);
        }
      }
      var post = buildMomentPost(input, postId, authorId, isSelf, now, {
        images: [], image: '', imageAssetIds: assetIds
      });
      if (!isSelf && input.actionId) post.actionId = input.actionId;
      try {
        writeMoments([post].concat(list));
      } catch (_) {
        await Promise.all(assetIds.map(function (id) { return releaseMomentAsset(id, postId); }));
        return { ok: false, code: 'MOMENT_SAVE_FAILED' };
      }
      return { ok: true, post: post, imageAssetIds: assetIds };
    } catch (error) {
      await Promise.all(assetIds.map(function (id) { return releaseMomentAsset(id, postId); }));
      var code = error && error.message === 'MOMENT_MEDIA_SAVE_FAILED' ? 'MOMENT_MEDIA_SAVE_FAILED' : 'MOMENT_MEDIA_SAVE_FAILED';
      return { ok: false, code: code };
    }
  };

  function buildMomentPost(input, postId, authorId, isSelf, now, media) {
    var post = {
      id: postId,
      authorId: authorId,
      author: isSelf ? profile().name : String(input.author || '').trim() || authorId,
      avatar: isSelf ? (profile().raw.avatar || profile().raw.avatarUrl || '') : String(input.avatar || ''),
      content: String(input.text || '').trim(),
      sub: String(input.sub || ''),
      images: media && media.images ? media.images : [],
      image: media && media.image ? media.image : '',
      time: now,
      likes: 0,
      liked: false,
      comments: 0,
      commentList: [],
      byAI: !isSelf,
      visibility: input.visibility || 'public'
    };
    if (media && Array.isArray(media.imageAssetIds) && media.imageAssetIds.length) {
      post.imageAssetIds = media.imageAssetIds.slice();
    }
    if (input.location != null && String(input.location).trim()) post.location = String(input.location).trim();
    if (typeof input.syncArchive === 'boolean') post.syncArchive = input.syncArchive;
    if (Array.isArray(input.audience)) post.audience = input.audience.slice();
    if (input.authorRole != null) post.authorRole = input.authorRole;
    return post;
  }

  function toast(message) {
    try {
      if (typeof global.toast === 'function') global.toast(String(message || ''));
    } catch (_) {}
  }

  function profile(group) {
    var p = readJSON('myProfile', {});
    var identity = { profile: p, maskId: '', maskName: '', masked: false };
    if (global.MaskSystem && typeof global.MaskSystem.getActiveIdentity === 'function') {
      try {
        var resolved = global.MaskSystem.getActiveIdentity(p);
        if (resolved && resolved.profile) identity = resolved;
      } catch (_) {}
    }
    var raw = identity.profile && typeof identity.profile === 'object' ? identity.profile : p;
    var baseName = String(raw.nickname || raw.name || raw.wechatId || '我').trim() || '我';
    var groupNick = group && group.preferences ? String(group.preferences.myNickname || '').trim() : '';
    return {
      name: groupNick || baseName,
      baseName: baseName,
      raw: raw,
      maskId: String(identity.maskId || ''),
      maskName: String(identity.maskName || ''),
      groupNickname: groupNick
    };
  }

  function characters() {
    var list = readJSON('ai_custom_characters', []);
    return Array.isArray(list) ? list : [];
  }

  function groups() {
    var list = readJSON('phone_groups', []);
    return Array.isArray(list) ? list : [];
  }

  function findCharacter(id) {
    id = String(id == null ? '' : id);
    return characters().find(function (item) {
      return item && String(item.id) === id;
    }) || null;
  }

  function findGroup(id) {
    id = String(id == null ? '' : id);
    return groups().find(function (item) {
      return item && String(item.id) === id;
    }) || null;
  }

  // P0-05：群设置以 phone_groups.group.settings 为正式键；旧 r21 独立缓存只做兼容回退。
  function legacyGroupSettingsOf(group) {
    if (!group || group.id == null) return {};
    try {
      var saved = readJSON('v21_group_settings_' + String(group.id), {});
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch (_) { return {}; }
  }

  function parseAutoTalkTotal(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number') return isFinite(value) ? Math.max(0, Math.min(3, Math.round(value))) : null;
    var text = String(value).trim();
    if (!text || /关闭|off|none/i.test(text)) return 0;
    var matched = text.match(/\d+/);
    if (!matched) return null;
    return Math.max(0, Math.min(3, Math.round(Number(matched[0]))));
  }

  function resolveGroupSettings(group) {
    var canonical = group && group.settings && typeof group.settings === 'object' && !Array.isArray(group.settings)
      ? group.settings : {};
    var legacy = legacyGroupSettingsOf(group);
    function has(object, key) {
      return !!object && Object.prototype.hasOwnProperty.call(object, key) && object[key] !== undefined;
    }
    function value(key, legacyKey) {
      if (has(canonical, key)) return canonical[key];
      if (legacyKey && has(legacy, legacyKey)) return legacy[legacyKey];
      if (has(legacy, key)) return legacy[key];
      return undefined;
    }
    function bool(value, fallback) {
      if (typeof value === 'boolean') return value;
      if (value === 'true' || value === 1 || value === '1') return true;
      if (value === 'false' || value === 0 || value === '0') return false;
      return fallback;
    }
    var settings = {};
    settings.textSnow = bool(value('textSnow'), true);
    settings.scheduleEnabled = bool(value('scheduleEnabled'), false);
    settings.memorySharing = bool(value('memorySharing', 'syncPrivateMemory'), false);
    settings.spectatorMode = bool(value('spectatorMode'), false);
    settings.allowRoleActions = bool(value('allowRoleActions', 'roleManage'), false);
    settings.allowRoleInvitations = bool(value('allowRoleInvitations', 'allowInvite'), true);
    settings.allowPrivateMessages = bool(value('allowPrivateMessages', 'allowRolePrivate'), true);
    settings.autoTalkEnabled = bool(value('autoTalkEnabled', 'roleAutoReply'), false);
    settings.relationshipDynamicsEnabled = bool(value('relationshipDynamicsEnabled', 'dynamicRelation'), true);
    settings.followUpEnabled = bool(value('followUpEnabled', 'groupFollowUp'), false);
    settings.sharedHistory = bool(value('sharedHistory'), true);
    settings.secretIdentity = bool(value('secretIdentity'), false);
    var mode = value('chatMode');
    settings.chatMode = (mode === 'offline' || mode === '线下') ? 'offline' : 'online';

    var total = null;
    if (has(canonical, 'autoTalkTotalRounds')) total = parseAutoTalkTotal(canonical.autoTalkTotalRounds);
    else if (has(legacy, 'autoTalkTotalRounds')) total = parseAutoTalkTotal(legacy.autoTalkTotalRounds);
    else if (has(canonical, 'autoTalkRounds')) {
      var canonicalExtra = Number(canonical.autoTalkRounds);
      if (isFinite(canonicalExtra)) total = Math.max(0, Math.min(3, Math.round(canonicalExtra) + 1));
    } else if (has(legacy, 'autoTalkRounds')) {
      var legacyExtra = Number(legacy.autoTalkRounds);
      if (isFinite(legacyExtra)) total = Math.max(0, Math.min(3, Math.round(legacyExtra) + 1));
    } else if (has(legacy, 'maxAutoTurns')) total = parseAutoTalkTotal(legacy.maxAutoTurns);
    else if (has(canonical, 'maxAutoTurns')) total = parseAutoTalkTotal(canonical.maxAutoTurns);
    settings.autoTalkTotalRounds = total == null ? 2 : total;
    var delay = Number(value('autoTalkDelayMs'));
    if (isFinite(delay) && delay >= 0) settings.autoTalkDelayMs = delay;
    return settings;
  }

  function groupMemberList(group) {
    return group && Array.isArray(group.members) ? group.members.filter(function (member) {
      return member && member.id != null && String(member.id) !== 'user' && String(member.id) !== 'me' &&
        member.isUser !== true && member.type !== 'user';
    }) : [];
  }

  function findGroupMember(group, target) {
    if (!group || target == null) return null;
    var key = String(target);
    var members = Array.isArray(group.members) ? group.members : [];
    return members.find(function (member) {
      return member && member.id != null && String(member.id) === key;
    }) || members.find(function (member) {
      return member && (String(member.name || '') === key || String(member.nickname || '') === key);
    }) || null;
  }

  function isGroupMemberMuted(member, now) {
    if (!member || typeof member !== 'object') return false;
    now = Number(now) || Date.now();
    var active;
    if (typeof member.muted === 'boolean') active = member.muted;
    else if (typeof member.isMuted === 'boolean') active = member.isMuted;
    else active = !!(member.meta && member.meta.muted === true);
    if (!active) return false;
    var until = Number(member.mutedUntil) || 0;
    if (until > 0 && until <= now) return false;
    return true;
  }

  function isGroupMemberAdmin(member) {
    if (!member || typeof member !== 'object') return false;
    if (typeof member.isAdmin === 'boolean') return member.isAdmin;
    if (member.memberRole === 'admin') return true;
    return !!(member.meta && member.meta.admin === true);
  }

  function isGroupMemberSecret(group, member) {
    if (group && resolveGroupSettings(group).secretIdentity === true) return true;
    if (!member || typeof member !== 'object') return false;
    if (member.secretIdentity === true) return true;
    return !!(member.meta && member.meta.secretIdentity === true);
  }

  function groupMemberAlias(group, member) {
    var list = groupMemberList(group);
    var id = member && member.id != null ? String(member.id) : String(member == null ? '' : member);
    var index = list.findIndex(function (item) { return String(item.id) === id; });
    if (index >= 0) return '成员 ' + String(index + 1).padStart(2, '0');
    return '成员';
  }

  NS.groupSettings = resolveGroupSettings;
  NS.isGroupMemberMuted = isGroupMemberMuted;
  NS.isGroupMemberAdmin = isGroupMemberAdmin;
  NS.isGroupMemberSecret = isGroupMemberSecret;
  NS.groupMemberAlias = groupMemberAlias;

  NS.open = function (selection) {
    if (!selection || !selection.id) return null;
    var type = selection.type === 'group' ? 'group' : 'role';
    var entity = type === 'group' ? findGroup(selection.id) : findCharacter(selection.id);
    var name = String(selection.name || (entity && (entity.name || entity.groupName || entity.title)) || '聊天');
    current = {
      id: String(selection.id),
      type: type,
      name: name,
      entity: entity,
      openedAt: Date.now()
    };
    if (global.dispatchEvent && global.CustomEvent) global.dispatchEvent(new global.CustomEvent("mao:conversation-open"));
    return current;
  };

  NS.current = function () { return current; };

  function historyKey(id) { return 'chat_history_' + String(id); }

  function loadRaw(id) {
    var list = readJSON(historyKey(id), []);
    return Array.isArray(list) ? list.filter(function (m) { return m && typeof m === 'object'; }) : [];
  }

  function appendMessages(id, messages) {
    if (global.ChatHistoryAtomic && typeof global.ChatHistoryAtomic.appendManyIf === 'function') {
      return global.ChatHistoryAtomic.appendManyIf(id, messages, null, []).then(function (result) {
        if (!result || result.ok === false) {
          var code = result && result.error && result.error.code || 'HISTORY_WRITE_FAILED';
          throw new Error(code);
        }
        return loadRaw(id);
      });
    }
    var list = loadRaw(id);
    messages.forEach(function (message) {
      if (!message.mid) message.mid = uid('mid_');
      list.push(message);
    });
    writeJSON(historyKey(id), list);
    return Promise.resolve(list);
  }

  // V31 presentation only. Older single calls stored the duration in call.text.
  function callView(call) {
    var text = String(call.text || '');
    var clock = text.match(/(?:通话时长\s*)?(\d+):([0-5]\d)/);
    var seconds = Number.isFinite(call.duration) ? Math.max(0, Math.floor(call.duration)) :
      clock ? Number(clock[1]) * 60 + Number(clock[2]) : 0;
    var state = '未接通';
    if (/取消/.test(text)) state = '已取消';
    else if (/拒绝/.test(text)) state = '已拒绝';
    else if (/未接听/.test(text)) state = '未接听';
    else if (call.connected !== false && !/未接通/.test(text) &&
             (call.connected === true || clock || seconds > 0 || /已挂断/.test(text))) state = '已挂断';
    if (state !== '已挂断') seconds = 0;
    return {
      type: call.type, state: state,
      clock: String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
    };
  }


  function messagePlainText(message) {
    if (!message || typeof message !== 'object') return '';
    if (message.hiddenInV21 === true || message.type === 'recalled') return '';
    if (message.type === 'call' && message.call) {
      var call = message.call;
      var title = call.type === 'video' ? '视频通话' : '语音通话';
      var detail = call.text || '';
      if (call.connected === false && !/取消|未接通|未接听|拒绝/.test(detail)) detail = '未接通';
      return title + '结束' + (detail ? ' · ' + detail : '');
    }
    var direct = message.text != null ? message.text : (message.content != null ? message.content : message.message);
    if (typeof direct === 'string' && direct.trim()) return direct;
    if (Array.isArray(direct)) {
      return direct.map(function (part) {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        if (part && typeof part.content === 'string') return part.content;
        return '';
      }).filter(Boolean).join('\n');
    }
    if (message.type === 'group_poll' || message.type === 'poll') {
      var poll = message.poll && typeof message.poll === 'object' ? message.poll : {};
      return '[投票] ' + String(poll.question || message.text || '');
    }
    if (message.type === 'group_chain' || message.type === 'chain') {
      var chain = message.chain && typeof message.chain === 'object' ? message.chain : {};
      return '[接龙] ' + String(chain.title || message.text || '');
    }
    if (message.type === 'gift' || message.type === 'family') {
      var gift = message.gift && typeof message.gift === 'object' ? message.gift : {};
      return '[礼物] ' + String(gift.name || message.text || '');
    }
    if (message.type === 'anniversary') {
      var anni = message.anniversary && typeof message.anniversary === 'object' ? message.anniversary : {};
      var anniDate = String(anni.date || message.date || '');
      return '[纪念日] ' + String(anni.name || message.text || '') + (anniDate ? ' · ' + anniDate : '');
    }
    if (message.type === 'narration') return '（' + String(message.text || '') + '）';
    if (message.type === 'music' || message.type === 'music_invite' || message.type === 'musicShare') {
      var music = message.music && typeof message.music === 'object' ? message.music : {};
      var track = String(music.trackName || music.name || message.trackName || message.text || '');
      var artist = String(music.artist || message.artist || '');
      var prefix = message.type === 'music_invite' || music.inviteId ? '[一起听歌] ' : '[音乐] ';
      return prefix + '《' + track + '》' + (artist ? ' — ' + artist : '');
    }
    if (message.type === 'todo') {
      var todoItems = message.todo && Array.isArray(message.todo.items) ? message.todo.items : [];
      var todoText = message.text || todoItems.map(function (item) { return item && item.text || ''; }).filter(Boolean).join(' / ');
      return '[待办] ' + todoText;
    }
    if (message.type === 'momentShare') return '[朋友圈分享] ' + String(message.text || '');
    if (message.type === 'gameResult') return '[游戏结果] ' + String(message.text || '');
    if (message.type === 'card') {
      var card = message.card && typeof message.card === 'object' ? message.card : {};
      return '[名片] ' + String(message.text || card.name || message.name || '');
    }
    var map = {
      image: '[图片]', voice: '[语音]', sticker: '[表情]', packet: '[红包]',
      transfer: '[转账]', file: '[文件]', location: '[位置]', call: '[通话]',
      momentShare: '[朋友圈分享]', card: '[名片]', todo: '[待办]', poll: '[投票]',
      chain: '[接龙]', gameResult: '[游戏结果]'
    };
    return map[message.type] || '';
  }

  // Keep binary content out of history. Resolve the existing stickerId on display.
  var stickerReads = new Map();
  NS.stickerImage = function (st) {
    var key=st.mediaKey;
    if (key && (key !== 'sticker_media_' + st.id || !global.MAOMAOWallpaperStore)) return Promise.resolve('');
    if (key && stickerReads.has(key)) return stickerReads.get(key);
    var job=Promise.resolve(key ? global.MAOMAOWallpaperStore.getByKey(key) : st.img).then(function (url) {
      if (typeof url !== 'string') return '';
      if (/^data:image\/(?:webp|png|gif|jpeg);base64,[a-z0-9+/=]+$/i.test(url)) return url;
      if (!/^https?:\/\//i.test(url) || /['"<>\\\s]/.test(url)) return '';
      var parsed=new URL(url);
      return parsed.username || parsed.password ? '' : parsed.href;
    });
    if (key) {
      stickerReads.set(key,job);
      job.finally(function () { stickerReads.delete(key); }).catch(function () {});
    }
    return job;
  };
  function resolveStickers(views) {
    var pending=views.filter(function (view) { return view.stickerId && !view.photo; });
    if (!pending.length) return;
    var libraries=readJSON('sticker_libraries',[]);
    if (!Array.isArray(libraries)) return;
    var index=new Map();
    libraries.forEach(function (lib) {
      if (Array.isArray(lib?.stickers)) lib.stickers.forEach(function (st) { if(st?.id)index.set(String(st.id),st); });
    });
    var active=current;
    Promise.allSettled(pending.map(async function (view) {
      var st=index.get(String(view.stickerId));
      if (st) view.photo=await NS.stickerImage(st);
    })).then(function () {
      var state=global.__MAO_V21_R21_STATE__;
      if (current!==active || state?.messages[active.name]!==views || state.page!=='chat' || !pending.some(v=>v.photo)) return;
      var stream=document.getElementById('chatStream'),top=stream?.scrollTop;
      global.renderChat();
      if (stream) stream.scrollTop=top;
    });
  }

  function resolveChatMedia(views) {
    var pending = views.filter(function (view) {
      if (!view) return false;
      if (view.type === 'image' && view.photoAssetId && !view.photo) return true;
      return view.type === 'file' && view.file && view.file.assetId && !view.file.url;
    });
    if (!pending.length) return;
    var active = current;
    Promise.allSettled(pending.map(function (view) {
      var assetId = view.type === 'image' ? view.photoAssetId : (view.file && view.file.assetId);
      return NS.mediaDataUrl(assetId).then(function (url) {
        if (url) {
          if (view.type === 'image') view.photo = url;
          else view.file.url = url;
        } else if (view.type === 'image') {
          // 媒体仓储里找不到资源时退回可读文本，避免空白图片卡片。
          view.type = 'text';
          view.text = '[图片不可用]';
        }
      });
    })).then(function () {
      var state = global.__MAO_V21_R21_STATE__;
      if (current !== active || state?.messages[active.name] !== views || state.page !== 'chat') return;
      var stream = document.getElementById('chatStream'), top = stream?.scrollTop;
      global.renderChat();
      if (stream) stream.scrollTop = top;
    });
  }

  function toViewMessage(message, fallbackName) {
    if (!message || typeof message !== 'object' || message.hiddenInV21 === true || message.mode === 'date') return null;
    if (message.type === 'recalled') {
      return {
        type: 'sys',
        text: message.role === 'user' ? '你撤回了一条消息' : (message.name || fallbackName || '对方') + ' 撤回了一条消息'
      };
    }
    if (message.type === 'date') return { type: 'date', text: message.text || '' };
    if (message.type === 'system' || message.type === 'sys') {
      return { type: 'sys', text: message.text || '' };
    }
    var mine = message.role === 'user' || message.from === 'me';
    var view = {
      mid: message.mid,
      turnId: message.turnId ? String(message.turnId) : '',
      speakerId: String(message.memberId || message.senderId || message.privateRoleId || ''),
      heartCleared: message.heartCleared === true,
      from: mine ? 'me' : 'them',
      name: mine ? String(message.userName || message.authorName || profile(current && current.type === 'group' ? (findGroup(current.id) || current.entity) : null).name) : String(message.name || message.authorName || fallbackName || ''),
      text: messagePlainText(message),
      time: message.time || Date.now()
    };
    if (!mine && current && current.type === 'group') {
      var senderLabel = String(message.name || message.authorName || fallbackName || '');
      var activeGroup = findGroup(current.id) || current.entity;
      if (activeGroup) {
        var senderId = message.memberId || message.senderId || message.privateRoleId;
        var senderMember = senderId != null ? findGroupMember(activeGroup, senderId)
          : findGroupMember(activeGroup, senderLabel);
        if (!senderMember && senderLabel) senderMember = findGroupMember(activeGroup, senderLabel);
        if (senderMember && isGroupMemberSecret(activeGroup, senderMember)) {
          senderLabel = groupMemberAlias(activeGroup, senderMember);
        }
      }
      view.senderName = senderLabel;
      view.name = senderLabel;
    }
    if (message.translation && (mine || (message.translationLanguage && message.translationLanguage !== 'ZH') ||
        (NS.needsChineseTranslation(view.text) && message.translation.trim() !== view.text.trim()))) {
      view.translation = message.translation;
      view.translationLanguage = message.translationLanguage;
      view.translationHidden = !!message.translationHidden;
    }
    if (message.heartCleared !== true && typeof message.innerVoice === 'string' && message.innerVoice.trim()) {
      view.innerVoice = message.innerVoice.trim().slice(0, 200);
    }
    if (message.quote && message.quote.text) {
      view.quote = {
        mid: message.quote.mid || null,
        text: String(message.quote.text).slice(0, 120),
        authorName: message.quote.authorName || message.quote.name || '',
        fromRole: message.quote.fromRole || ''
      };
    }
    if (message.type === 'call' && message.call && !message.call.group &&
        current && current.type === 'role' && /^(voice|video)$/.test(message.call.type)) {
      view.type = 'call';
      view.call = callView(message.call);
    }
    if (message.type === 'voice') {
      view.type = 'voice';
      view.duration = message.duration || message.text || 0;
      view.transcript = message.transcript || '';
    }
    if (message.type === 'sticker') {
      view.type = 'sticker';
      view.stickerId = message.stickerId;
      view.photo = message.photo || message.image || '';
    }
    if (message.type === 'location') {
      view.type = 'location';
      view.text = message.text || message.address || '[位置]';
      view.address = message.address || '';
      view.location = message.location || (message.lat != null ? { lat: message.lat, lng: message.lng } : null);
      view.coord = message.coord || view.address || (view.location && view.location.lat != null ? (view.location.lat + ', ' + view.location.lng) : '');
    }
    if (message.type === 'card') {
      view.type = 'card';
      var cardData = message.card && typeof message.card === 'object' ? message.card : null;
      if (!message.text && cardData && cardData.name) view.text = String(cardData.name);
      view.card = cardData || {
        name: message.name || '',
        title: message.title || '',
        text: message.text || ''
      };
      view.cardId = String(message.cardId || cardData && (cardData.handle || cardData.title) || '');
      view.cardName = String(message.cardName || cardData && cardData.name || view.text || '');
    }
    if (message.type === 'poll' || message.type === 'group_poll') {
      var pollData = message.poll && typeof message.poll === 'object' ? message.poll : {};
      var pollOptions = Array.isArray(pollData.options) ? pollData.options : (Array.isArray(message.options) ? message.options : []);
      var pollVotes = pollData.votes && typeof pollData.votes === 'object' ? pollData.votes : {};
      var myVote = Number.isInteger(pollVotes.__user) ? pollVotes.__user :
        (Number.isInteger(message.vote) ? message.vote : -1);
      view.type = 'poll';
      view.text = String(pollData.question || message.text || '');
      view.options = pollOptions.slice(0, 8).map(function (option) { return String(option); });
      view.vote = myVote;
      view.closed = pollData.closed === true || message.closed === true;
    }
    if (message.type === 'chain' || message.type === 'group_chain') {
      var chainData = message.chain && typeof message.chain === 'object' ? message.chain : {};
      var rawEntries = Array.isArray(chainData.entries) ? chainData.entries : (Array.isArray(message.entries) ? message.entries : []);
      var selfEntry = -1;
      var entryTexts = rawEntries.map(function (entry, idx) {
        if (typeof entry === 'string') return entry;
        if (!entry || typeof entry !== 'object') return '';
        if (entry.byMe === true || entry.memberId === 'user' || String(entry.memberId || '') === 'user') selfEntry = idx;
        return String(entry.text || '');
      });
      view.type = 'chain';
      view.text = String(chainData.title || message.text || '');
      view.entries = entryTexts;
      view.joined = selfEntry >= 0 || message.joined === true;
      view.selfEntry = selfEntry;
      view.selfText = selfEntry >= 0 ? entryTexts[selfEntry] : '';
      view.closed = chainData.closed === true || message.closed === true;
    }
    if (message.type === 'gift' || message.type === 'family') {
      var giftData = message.gift && typeof message.gift === 'object' ? message.gift : {};
      view.type = message.type;
      view.text = String(giftData.name || giftData.title || message.text || '');
      view.accepted = message.accepted === true;
      view.gift = giftData;
    }
    if (message.type === 'anniversary') {
      var anniData = message.anniversary && typeof message.anniversary === 'object' ? message.anniversary : {};
      var rawDate = String(anniData.date || message.date || '');
      var dateMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      view.type = 'anniversary';
      view.text = String(anniData.name || message.text || '');
      view.date = dateMatch ? dateMatch[2] + ' . ' + dateMatch[3] : rawDate;
      view.daysText = String(anniData.daysText || message.daysText || '');
    }
    if (message.type === 'narration') {
      view.type = 'narration';
      view.text = String(message.text || '');
    }
    if (message.type === 'music' || message.type === 'music_invite' || message.type === 'musicShare') {
      var musicData = message.music && typeof message.music === 'object' ? message.music : {};
      view.type = 'music';
      view.text = String(musicData.trackName || musicData.name || message.trackName || message.text || '');
      view.artist = String(musicData.artist || message.artist || '');
      view.musicInvite = message.type === 'music_invite' || !!musicData.inviteId;
      view.inviteStatus = String(musicData.status || message.status || '');
    }
    if (message.type === 'todo') {
      var todoData = message.todo && typeof message.todo === 'object' ? message.todo : null;
      var todoItems = todoData && Array.isArray(todoData.items) ? todoData.items : [];
      view.type = 'todo';
      view.text = String(message.text || todoItems.map(function (item) { return item && item.text || ''; }).filter(Boolean).join(' / '));
      view.due = String(message.due || '');
      view.note = String(message.note || '');
      view.done = message.done === true || (!!todoItems.length && todoItems.every(function (item) { return !!(item && item.done); }));
      if (todoData) view.todo = todoData;
    }
    if (message.type === 'momentShare') {
      view.type = 'momentShare';
      view.text = String(message.text || '');
      view.author = String(message.author || message.name || '');
      view.date = String(message.date || '');
      view.excerpt = String(message.excerpt || '');
    }
    if (message.type === 'gameResult') {
      view.type = 'gameResult';
      view.text = String(message.text || '');
      view.outcome = String(message.outcome || '');
      view.note = String(message.note || '');
    }
    if (message.type === 'file') {
      view.type = 'file';
      view.file = message.file && typeof message.file === 'object'
        ? Object.assign({}, message.file)
        : { name: message.text || '[文件]' };
      view.file.assetId = view.file.assetId || message.fileAssetId || '';
      view.file.url = view.file.url || '';
    }
    if (message.type === 'image') {
      view.type = 'image';
      view.photo = message.image || message.photo || message.url || '';
      view.photoAssetId = String(message.photoAssetId || '');
      if (!view.photo && !view.photoAssetId) view.text = message.text || '[图片]';
    }
    if ((message.type === 'packet' || message.type === 'transfer') && (message.amount != null)) {
      view.type = message.type;
      view.amount = message.amount;
      if (message.paymentId) view.paymentId = message.paymentId;
      view.opened = !!message.opened;
      view.packetStatus = message.packetStatus;
    }
    if (message.type === 'group_private') {
      view.type = 'group_private';
      view.text = '';
      view.privateRoleId = String(message.privateRoleId || message.senderId || '');
      view.privateMessageId = String(message.privateMessageId || '');
      if (!view.senderName) view.senderName = view.name;
    }
    return view;
  }

  function renderViews(rawList, streaming) {
    if (!current) return;
    var state = global.__MAO_V21_R21_STATE__;
    if (!state) return;
    var views = rawList.map(function (m) { return toViewMessage(m, current.name); }).filter(Boolean);
    // 同一轮生成可能拆成多条气泡：心声只绑定到该轮 turnId，不虚构逐条心声，也不跨轮读取最新记录。
    var turnHearts = Object.create(null);
    rawList.forEach(function (message) {
      if (!message || message.hiddenInV21 === true || message.heartCleared === true) return;
      var turnId = String(message.turnId || '');
      var heart = typeof message.innerVoice === 'string' ? message.innerVoice.trim().slice(0, 200) : '';
      if (turnId && heart && !turnHearts[turnId]) turnHearts[turnId] = heart;
    });
    views.forEach(function (view) {
      if (view && view.from === 'them' && !view.heartCleared && !view.innerVoice && view.turnId && turnHearts[view.turnId]) {
        view.innerVoice = turnHearts[view.turnId];
      }
    });
    if (streaming) {
      views.push({ from: 'them', name: streaming.name || current.name, text: streaming.text, _streaming: true });
    }
    state.messages[current.name] = views;
    if (!streaming) { resolveStickers(views); resolveChatMedia(views); }
    if (state.page === 'chat' && typeof global.renderChat === 'function') {
      global.renderChat();
      if (typeof global.scrollChat === 'function') global.scrollChat();
    }
  }

  NS.refresh = function () {
    if (!current) return;
    renderViews(loadRaw(current.id));
  };

  async function commitMutation(mid, mutator) {
    if (!current || mid == null) return { ok: false, code: 'NO_TARGET_MESSAGE' };
    if (!global.ChatHistoryAtomic || typeof global.ChatHistoryAtomic.replaceIfUnchanged !== 'function') {
      return { ok: false, code: 'ATOMIC_HISTORY_UNAVAILABLE' };
    }
    var expected = loadRaw(current.id);
    var index = expected.findIndex(function (message) {
      return message && String(message.mid) === String(mid);
    });
    if (index < 0) return { ok: false, code: 'MESSAGE_NOT_FOUND' };
    var next = JSON.parse(JSON.stringify(expected));
    var changed = mutator(next[index], index, next);
    if (changed === false) return { ok: false, code: 'MUTATION_REJECTED' };
    var saved = await global.ChatHistoryAtomic.replaceIfUnchanged(current.id, expected, next);
    if (!saved || saved.ok === false) {
      return { ok: false, code: saved && saved.error && saved.error.code || 'HISTORY_REPLACE_FAILED' };
    }
    NS.refresh();
    return { ok: true };
  }

  NS.editMessage = function (mid, text) {
    text = String(text || '').trim();
    if (!text) return Promise.resolve({ ok: false, code: 'EMPTY_TEXT' });
    return commitMutation(mid, function (message) {
      message.text = text;
      message.editedAt = Date.now();
      delete message.translation;
      delete message.translationLanguage;
      delete message.translationAt;
      delete message.sampleTranslation;
      delete message.translationHidden;
      delete message.innerVoice;
      message.heartCleared = true;
    });
  };

  NS.recallMessage = async function (mid) {
    var conversation = current;
    var prior = conversation ? loadRaw(conversation.id).find(function (message) {
      return message && String(message.mid) === String(mid);
    }) : null;
    var result = await commitMutation(mid, function (message) {
      if (message.role !== 'user' && message.from !== 'me') return false;
      message.type = 'recalled';
      message.text = '';
      message.content = '';
      message.recalledAt = Date.now();
      // 撤回后不再保留媒体引用，避免本地资源泄漏。
      delete message.photo;
      delete message.image;
      delete message.photoAssetId;
      delete message.file;
      delete message.fileAssetId;
      delete message.translation;
      delete message.translationLanguage;
      delete message.translationAt;
      delete message.translationHidden;
      delete message.innerVoice;
      message.heartCleared = true;
    });
    if (result && result.ok && prior) {
      try { await NS.releaseMessageMedia(conversation, prior); } catch (_) {}
    }
    return result;
  };

  // V21 删除只在新视图隐藏，不物理删除用户历史；旧记录仍保留在正式存储中。
  NS.hideMessage = function (mid) {
    return commitMutation(mid, function (message) {
      message.hiddenInV21 = true;
      message.hiddenInV21At = Date.now();
    });
  };

  NS.setFavorite = function (mid, favorite) {
    return commitMutation(mid, function (message) {
      message.favorite = favorite !== false;
      message.favoritedAt = message.favorite ? Date.now() : null;
      if (!message.favorite) delete message.favoritedAt;
    });
  };

  NS.needsChineseTranslation = function (raw) {
    var text = String(raw || '').replace(/https?:\/\/\S+|<[^>]*>/gi, ' ').trim();
    if (!text || /^\[[^\]]+\]$/.test(text)) return false;
    if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)) return true;
    var hasHan = /\p{Script=Han}/u.test(text);
    var words = text.replace(/\p{Script=Han}/gu, ' ').match(/\p{L}+/gu) || [];
    if (!hasHan) return words.length > 0;
    // Do not translate Chinese sentences just because they contain API, AI or TTS.
    return words.some(function (word) { return !/^[A-Z]{1,6}$/.test(word) && word.length > 1; });
  };

  NS.saveTranslation = function (mid, translation, language, expectedText) {
    return commitMutation(mid, function (message) {
      if (expectedText !== undefined && (message.translation || messagePlainText(message) !== expectedText)) return false;
      message.translation = String(translation || '');
      message.translationLanguage = String(language || '');
      message.translationAt = Date.now();
      message.translationHidden = false;
    });
  };

  NS.setTranslationHidden = function (mid, hidden) {
    return commitMutation(mid, function (message) {
      if (!message.translation) return false;
      message.translationHidden = hidden === true;
      message.translationAt = message.translationAt || Date.now();
    });
  };

  NS.listContacts = function () {
    return {
      profile: profile(),
      roles: characters().map(function (item) {
        return {
          id: String(item.id),
          type: 'role',
          name: String(item.name || item.nickname || item.title || item.id),
          handle: String(item.wechatId || item.account || item.characterId || ''),
          avatar: String(item.avatar || item.avatarUrl || item.portrait || ''),
          signature: String(item.signature || item.sign || item.description || item.persona || '')
        };
      }),
      groups: groups().map(function (item) {
        return {
          id: String(item.id),
          type: 'group',
          name: String(item.groupName || item.name || item.title || item.id),
          handle: String(item.groupNumber || item.wechatId || ''),
          avatar: String(item.avatar || item.cover || ''),
          signature: String(item.notice || item.description || '')
        };
      })
    };
  };

  // 第五轮 P0-07：通讯录分组使用正式联系人 ID，独立存储且只删除分组本身，不触碰联系人/角色数据。
  var CONTACT_GROUPS_KEY = 'phone_contact_groups';
  NS.listContactGroups = function () {
    var raw = readJSON(CONTACT_GROUPS_KEY, []);
    var list = Array.isArray(raw) ? raw : [];
    return list.filter(function (item) {
      return item && item.id && String(item.name || '').trim();
    }).map(function (item) {
      return {
        id: String(item.id),
        name: String(item.name || '').trim(),
        memberIds: Array.isArray(item.memberIds) ? item.memberIds.map(String) : [],
        updatedAt: Number(item.updatedAt) || 0
      };
    });
  };
  function directoryContactIds() {
    var dir = NS.listContacts();
    var ids = Object.create(null);
    dir.roles.concat(dir.groups).forEach(function (person) { ids[String(person.id)] = true; });
    return ids;
  }
  NS.saveContactGroup = function (input) {
    var name = String(input && input.name || '').trim();
    if (!name) return { ok: false, code: 'NAME_REQUIRED' };
    var currentList = NS.listContactGroups();
    var id = String(input && input.id || '').trim();
    var existing = id ? currentList.find(function (item) { return item.id === id; }) : null;
    if (currentList.some(function (item) { return item.name.toLowerCase() === name.toLowerCase() && (!existing || item.id !== existing.id); })) {
      return { ok: false, code: 'DUPLICATE_NAME' };
    }
    var validIds = directoryContactIds();
    var seen = Object.create(null);
    var memberIds = (Array.isArray(input && input.memberIds) ? input.memberIds : []).map(String).filter(function (mid) {
      if (!validIds[mid] || seen[mid]) return false;
      seen[mid] = true;
      return true;
    });
    var group = {
      id: existing ? existing.id : uid('cg_'),
      name: name,
      memberIds: memberIds,
      updatedAt: Date.now()
    };
    var next = existing ? currentList.map(function (item) { return item.id === existing.id ? group : item; }) : currentList.concat([group]);
    writeJSON(CONTACT_GROUPS_KEY, next);
    return { ok: true, group: group, groups: next };
  };
  NS.deleteContactGroup = function (id) {
    id = String(id || '');
    if (!id) return { ok: false, code: 'ID_REQUIRED' };
    var currentList = NS.listContactGroups();
    var next = currentList.filter(function (item) { return item.id !== id; });
    if (next.length === currentList.length) return { ok: false, code: 'NOT_FOUND' };
    writeJSON(CONTACT_GROUPS_KEY, next);
    return { ok: true, groups: next };
  };

  NS.updateMyProfile = function (patch) {
    var current = profile().raw || {};
    var next = Object.assign({}, current, patch || {});
    writeJSON('myProfile', next);
    return { ok: true, profile: next };
  };

  NS.search = function (query, options) {
    var q = String(query || '').trim().toLowerCase();
    var limit = Math.max(1, Math.min(100, Number(options && options.limit) || 40));
    if (!q) return { contacts: [], messages: [] };
    var directory = NS.listContacts();
    var contacts = directory.roles.concat(directory.groups).filter(function (person) {
      return [person.name, person.handle, person.signature].join(' ').toLowerCase().indexOf(q) >= 0;
    }).slice(0, 12).map(function (person) {
      return { id: person.id, type: person.type, name: person.name, detail: person.signature || person.handle || '' };
    });

    var messages = [];
    directory.roles.concat(directory.groups).forEach(function (conversation) {
      if (messages.length >= limit) return;
      loadRaw(conversation.id).forEach(function (message) {
        if (messages.length >= limit || !message || message.hiddenInV21 === true || message.type === 'recalled') return;
        var quoteText = message.quote && (message.quote.text || message.quote.authorName) || '';
        var haystack = [
          conversation.name, message.name, message.authorName,
          messagePlainText(message), message.transcript, message.translation,
          message.address, message.title, quoteText,
          message.card && (message.card.name + ' ' + message.card.title + ' ' + message.card.text)
        ].join(' ');
        if (haystack.toLowerCase().indexOf(q) < 0) return;
        var text = messagePlainText(message) || message.transcript || message.translation || quoteText;
        messages.push({
          id: conversation.id,
          conversationType: conversation.type,
          conversationName: conversation.name,
          mid: message.mid || '',
          from: message.role === 'user' || message.from === 'me' ? 'me' : (message.name || message.authorName || conversation.name),
          text: String(text || '').slice(0, 120),
          time: message.time || 0
        });
      });
    });
    messages.sort(function (a, b) { return b.time - a.time; });
    return { contacts: contacts, messages: messages.slice(0, limit) };
  };

  NS.listMoments = function () {
    var list = readJSON('moments', []);
    return Array.isArray(list) ? list : [];
  };

  function writeMoments(list) {
    writeJSON('moments', Array.isArray(list) ? list : []);
  }

  NS.setMomentLike = function (id, liked) {
    var list = NS.listMoments();
    var post = list.find(function (item) { return item && String(item.id) === String(id); });
    if (!post) return { ok: false, code: 'MOMENT_NOT_FOUND' };
    var nextLiked = liked !== false;
    var currentLikes = Number(post.likes != null ? post.likes : post.likeCount || 0);
    if (post.liked === true && !nextLiked) currentLikes = Math.max(0, currentLikes - 1);
    if (post.liked !== true && nextLiked) currentLikes += 1;
    post.liked = nextLiked;
    if (!Number.isFinite(currentLikes) || Array.isArray(post.likes)) return { ok: false, code: 'INVALID_LIKES' };
    post.likes = currentLikes;
    if (post.likeCount != null) post.likeCount = currentLikes;
    post.likedAt = nextLiked ? Date.now() : null;
    writeMoments(list);
    return { ok: true, post: post };
  };

  NS.hideMoment = function (id) {
    var list = NS.listMoments();
    var post = list.find(function (item) { return item && String(item.id) === String(id); });
    if (!post) return { ok: false, code: 'MOMENT_NOT_FOUND' };
    post.deletedInV21 = true;
    post.deletedInV21At = Date.now();
    writeMoments(list);
    return { ok: true };
  };

  NS.addMomentComment = function (id, comment) {
    var list = NS.listMoments();
    var post = list.find(function (item) { return item && String(item.id) === String(id); });
    if (!post) return { ok: false, code: 'MOMENT_NOT_FOUND' };
    var text = String(comment && (comment.text || comment.content) || '').trim();
    if (!text) return { ok: false, code: 'EMPTY_COMMENT' };
    if (!Array.isArray(post.commentList)) {
      post.commentList = Array.isArray(post.comments) ? post.comments.slice() : [];
    }
    var replyToId = comment && comment.replyToId != null ? String(comment.replyToId).trim() : '';
    var target = null;
    if (replyToId) {
      target = post.commentList.find(function (item) {
        return item && typeof item === 'object' && String(item.id || '') === replyToId;
      }) || null;
      if (!target) return { ok: false, code: 'REPLY_TARGET_NOT_FOUND' };
    }
    var record = {
      id: 'comment_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      authorId: 'me',
      authorName: profile().name,
      content: text,
      time: Date.now()
    };
    if (target) {
      record.replyToId = String(target.id || replyToId);
      record.replyToName = String(target.authorName || target.name || (comment && comment.replyToName) || '');
      record.replyToAuthorId = String(target.authorId || '');
    }
    if (comment && comment.image && typeof comment.image === 'string' && comment.image.indexOf('data:image/') === 0) {
      record.image = comment.image;
    }
    post.commentList.push(record);
    if (Array.isArray(post.comments)) post.comments.push(record);
    else post.comments = post.commentList.length;
    post.commentsCount = post.commentList.length;
    writeMoments(list);
    return { ok: true, comment: record };
  };

  NS.deleteMomentComment = function (id, commentId) {
    var list = NS.listMoments();
    var post = list.find(function (item) { return item && String(item.id) === String(id); });
    if (!post) return { ok: false, code: 'MOMENT_NOT_FOUND' };
    if (!Array.isArray(post.commentList)) {
      post.commentList = Array.isArray(post.comments) ? post.comments.slice() : [];
    }
    var targetId = String(commentId == null ? '' : commentId);
    var index = post.commentList.findIndex(function (item) {
      return item && typeof item === 'object' && String(item.id || '') === targetId;
    });
    if (index < 0) return { ok: false, code: 'COMMENT_NOT_FOUND' };
    var comment = post.commentList[index];
    // 只允许评论作者本人删除自己的评论；不能借删除评论删除整条动态。
    if (!comment || comment.authorId !== 'me') return { ok: false, code: 'FORBIDDEN' };
    post.commentList.splice(index, 1);
    if (Array.isArray(post.comments)) {
      var mirror = post.comments.findIndex(function (item) {
        return item && typeof item === 'object' && String(item.id || '') === targetId;
      });
      if (mirror >= 0) post.comments.splice(mirror, 1);
      else post.comments = post.commentList.slice();
    } else {
      post.comments = post.commentList.length;
    }
    post.commentsCount = post.commentList.length;
    writeMoments(list);
    return { ok: true, deletedId: targetId };
  };

  NS.createMoment = function (input) {
    input = input || {};
    var text = String(input.text || '').trim();
    var images = Array.isArray(input.images) ? input.images.filter(Boolean) : [];
    var imageAssetIds = Array.isArray(input.imageAssetIds) ? input.imageAssetIds.filter(Boolean) : [];
    if (!text && !images.length && !imageAssetIds.length) return { ok: false, code: 'EMPTY_MOMENT' };
    // A failed read must never replace existing moments with a one-item list.
    var raw = global.localStorage.getItem('moments');
    var list = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(list)) return { ok: false, code: 'INVALID_MOMENTS' };
    var now = Date.now();
    // 发布者数据源：默认本人（myProfile）；允许角色作为发布者时由调用方传入
    // authorId/author/avatar/byAI（来自当前账号正式角色库，绝不使用演示角色）。
    var authorId = input.authorId != null && String(input.authorId).trim() ? String(input.authorId) : 'me';
    var isSelf = authorId === 'me';
    var postId = (isSelf ? 'moment_me_' : 'moment_role_') + now.toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    // 新帖图片只存正式 assetId；旧 images 字段继续兼容历史动态。
    var storedImages = imageAssetIds.length ? [] : images;
    var post = buildMomentPost(input, postId, authorId, isSelf, now, {
      images: storedImages, image: storedImages[0] || '', imageAssetIds: imageAssetIds
    });
    writeMoments([post].concat(list));
    return { ok: true, post: post };
  };

  // P0-10：角色生成朋友圈使用现有正式 API 请求引擎、当前有效配置与角色上下文。
  // 不调用聊天发送流程，也不写入聊天历史；只返回生成文本供 COMPOSE 编辑区预览/编辑。
  // Call pages share chat configuration, persona, mask, world book and transport.
  // Keep the transcript local to the call. Only the final receipt belongs in chat history.
  NS.callReply = async function (id, kind, transcript, signal) {
    var character = findCharacter(id), account = accountIdNow(), config = aiConfig();
    if (!character || NS.chatSettings(id).blocked) throw Error('ROLE_UNAVAILABLE');
    if (!config.apiKey) throw Error('MISSING_API_KEY');
    var previous = current, fields, messages;
    try {
      current = { id: id, type: 'role', entity: character, name: character.name };
      var turns = transcript.slice(-20).map(function (item) {
        return { role: item.from === 'me' ? 'user' : 'assistant', type: 'text', text: item.text };
      });
      var recent = loadRaw(id).slice(-12).concat(turns);
      var context = buildSystemPrompt(character, {
        recent: recent, text: turns[turns.length - 1].text, group: null, identity: profile(null)
      });
      messages = buildApiMessages(recent, context.system + '\n正在进行应用内模拟' +
        (kind === 'video' ? '视频' : '语音') + '通话。仅回复本轮自然口语，不输出动作、心声或标记，不声称收到真实音视频流。', character);
      fields = requestFields(config.model, config, id);
      if (global.PhoneContext && global.PhoneContext.fitChatMessages &&
          !global.PhoneContext.fitChatMessages(messages, fields, [context.memories || '']).ok) throw Error('CONTEXT_BUDGET');
    } finally { current = previous; }
    var service = global.MAOMAOChatService;
    var result = await (fields.stream ? service.sendTurnStream : service.sendTurn)({
      apiMessages: messages, requestFields: fields, apiConfig: config, signal: signal, connectMs: 60000
    });
    if (signal.aborted || accountIdNow() !== account || !findCharacter(id) || NS.chatSettings(id).blocked) throw Error('OWNER_CHANGED');
    var stream = result && result.streamResult;
    if (!stream || !stream.ok) throw Error('CALL_REPLY_FAILED');
    var text = global.AIResponseParser.chatText(stream.fullText || '');
    text = global.ChatHeartPolicy.extractMarkers(text).text.trim();
    if (!text) throw Error('EMPTY_REPLY');
    return text;
  };

  NS.generateRoleMoment = async function (input) {
    input = input || {};
    var roleId = String(input.roleId == null ? '' : input.roleId).trim();
    if (!roleId || roleId === 'me') return { ok: false, code: 'ROLE_REQUIRED' };
    var role = findCharacter(roleId);
    if (!role) return { ok: false, code: 'ROLE_NOT_FOUND' };
    var config = aiConfig();
    if (!config.apiKey) return { ok: false, code: 'MISSING_API_KEY' };
    var topic = String(input.topic || '').trim().slice(0, 200);
    var previous = current;
    var speakerName = String(role.name || role.nickname || role.remark || roleId).trim() || roleId;
    var tempCurrent = {
      id: String(role.id), type: 'role', name: speakerName, entity: role, openedAt: Date.now()
    };
    var context = null;
    var fields = null;
    try {
      current = tempCurrent;
      context = buildSystemPrompt(role, { text: topic, recent: [], group: null });
      fields = requestFields(config.model, config, role.id);
    } catch (error) {
      var contextCode = error && error.message ? error.message : 'ROLE_CONTEXT_UNAVAILABLE';
      return { ok: false, code: contextCode };
    } finally {
      current = previous;
    }
    if (!context || !context.system) return { ok: false, code: 'ROLE_CONTEXT_UNAVAILABLE' };
    var instruction = '[朋友圈生成任务]\n' +
      '现在以你本人的身份写一条朋友圈动态。这条内容会发布在你的个人时间轴，面向你的朋友。\n' +
      '请只输出一条可以直接发布的朋友圈正文：用你自然的口吻，结合你的性格、经历、记忆与近况；不要写标题、引号、解释、系统说明、Markdown 列表或角色心声标记。不要冒充用户发言。\n' +
      '正文长度约 20 到 120 字，最多 280 字。\n' +
      (topic ? ('本次主题：' + topic) : '本次没有指定主题，请结合你最近的生活状态、记忆或兴趣自然记录一件事。');
    var apiMessages = [
      { role: 'system', content: context.system + '\n\n' + instruction },
      { role: 'user', content: topic ? ('请围绕“' + topic + '”写一条朋友圈。') : '请结合你最近的生活写一条朋友圈。' }
    ];
    if (global.PhoneContext && typeof global.PhoneContext.fitChatMessages === 'function') {
      try {
        var fit = global.PhoneContext.fitChatMessages(apiMessages, fields, [context.memories || '']);
        if (!fit || fit.ok === false) return { ok: false, code: (fit && fit.code) || 'CONTEXT_BUDGET' };
      } catch (_) { return { ok: false, code: 'CONTEXT_BUDGET' }; }
    }
    var service = global.MAOMAOChatService;
    if (!service || typeof service.sendTurnStream !== 'function') return { ok: false, code: 'CHAT_SERVICE_UNAVAILABLE' };
    var send = fields.stream ? service.sendTurnStream : service.sendTurn;
    if (typeof send !== 'function') return { ok: false, code: 'CHAT_SERVICE_UNAVAILABLE' };
    var result;
    try {
      result = await send({
        apiMessages: apiMessages,
        requestFields: fields,
        apiConfig: config,
        connectMs: 60000
      });
    } catch (error) {
      return { ok: false, code: 'CHAT_SERVICE_DENIED' };
    }
    if (!result || result.ok === false) return { ok: false, code: (result && result.code) || 'CHAT_SERVICE_DENIED' };
    var streamResult = result.streamResult || {};
    if (!streamResult.ok) {
      var err = streamResult.error || {};
      var code = err.kind === 'http' && err.status ? 'HTTP_' + Number(err.status) : (err.kind || 'EMPTY_REPLY');
      if (!code || /empty/i.test(String(code)) || String(code).toLowerCase() === 'empty') code = 'EMPTY_REPLY';
      return { ok: false, code: code };
    }
    var text = String(streamResult.fullText || '').trim();
    if (global.AIResponseParser && typeof global.AIResponseParser.chatText === 'function') {
      try { text = global.AIResponseParser.chatText(text).trim(); } catch (_) {}
    }
    text = text.replace(/\[心声[:：][^\]]*\]/g, '').trim();
    // 只清理模型偶发的代码围栏和首尾整体引号，不改变生成正文内容。
    text = text.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '').replace(/\n?```$/, '').trim();
    if ((text.charAt(0) === '“' && text.charAt(text.length - 1) === '”') ||
        (text.charAt(0) === '"' && text.charAt(text.length - 1) === '"')) {
      text = text.slice(1, -1).trim();
    }
    if (!text) return { ok: false, code: 'EMPTY_REPLY' };
    return {
      ok: true,
      text: text.slice(0, 1000),
      role: { id: String(role.id), name: speakerName },
      model: config.model
    };
  };

  // 按消息自身关联（优先消息内直接心声，其次同一 turnId 的正式心声历史），绝不读取“最新一条”代替。
  NS.heartForMessage = function (message) {
    if (!message || typeof message !== 'object') return '';
    if (message.heartCleared === true) return '';
    var direct = typeof message.innerVoice === 'string' ? message.innerVoice.trim() : '';
    if (direct) return direct.slice(0, 200);
    var turnId = String(message.turnId || '');
    if (!turnId || !current || !global.ChatHeartPolicy ||
        typeof global.ChatHeartPolicy.findByTurn !== 'function') return '';
    var isGroup = current.type === 'group';
    var speakerId = isGroup ? String(message.speakerId || message.memberId || '') : String(current.id);
    if (!speakerId || (isGroup && speakerId === String(current.id))) return '';
    var result = global.ChatHeartPolicy.findByTurn(global.localStorage, {
      conversationId: String(current.id),
      speakerId: speakerId,
      isGroupChat: isGroup,
      legacyRoleId: isGroup ? '' : String(current.id)
    }, turnId);
    return result && result.ok ? String(result.text || '').trim().slice(0, 200) : '';
  };

  NS.listFavorites = function () {
    var targets = [];
    characters().forEach(function (item) {
      if (item && item.id != null) {
        targets.push({ id: String(item.id), type: 'role', name: item.name || item.nickname || String(item.id) });
      }
    });
    groups().forEach(function (item) {
      if (item && item.id != null) {
        targets.push({ id: String(item.id), type: 'group', name: item.groupName || item.name || item.title || String(item.id) });
      }
    });

    var records = [];
    var seenConversation = Object.create(null);
    targets.forEach(function (target) {
      if (seenConversation[target.id]) return;
      seenConversation[target.id] = true;
      loadRaw(target.id).forEach(function (message) {
        if (!message || message.favorite !== true || message.hiddenInV21 === true || message.type === 'recalled') return;
        records.push({
          contactId: target.id,
          contactName: target.name,
          conversationType: target.type,
          message: message,
          favoritedAt: Number(message.favoritedAt || message.time || 0)
        });
      });
    });
    return records.sort(function (a, b) { return b.favoritedAt - a.favoritedAt; });
  };

  NS.translateText = async function (text, targetLanguage) {
    text = String(text || '').trim();
    if (!text) return { ok: false, code: 'EMPTY_TEXT' };
    var config = aiConfig();
    if (!config.apiKey) return { ok: false, code: 'MISSING_API_KEY' };
    if (!global.MAOMAOChatService || typeof global.MAOMAOChatService.sendTurn !== 'function') {
      return { ok: false, code: 'CHAT_SERVICE_UNAVAILABLE' };
    }

    var names = {
      ZH: '简体中文', EN: 'English', JA: '日本語', KO: '한국어',
      FR: 'français', ES: 'español', DE: 'Deutsch'
    };
    var language = names[targetLanguage] || '简体中文';
    var system = '[任务]\n你是翻译引擎，只做翻译，不解释、不回答原文。\n' +
      '目标语言：' + language + '。\n' +
      '保留人名、地名、数字、URL、消息标记和换行；只输出译文。';
    var result = await global.MAOMAOChatService.sendTurnStream({
      apiMessages: [
        { role: 'system', content: system },
        { role: 'user', content: text }
      ],
      requestFields: {
        model: config.model,
        temperature: 0.1,
        max_tokens: Math.max(800, Number(config.maxTokens) || 1200),
        top_p: 1,
        stream: true
      },
      apiConfig: config,
      connectMs: 15000
    });
    var streamResult = result && result.streamResult;
    var translated = streamResult && String(streamResult.fullText || '').trim();
    if (!result || result.ok === false || !streamResult || streamResult.ok === false || !translated) {
      return {
        ok: false,
        code: (result && result.code) ||
          (streamResult && streamResult.error && streamResult.error.kind) ||
          'TRANSLATION_FAILED'
      };
    }
    return { ok: true, text: translated };
  };

  function memoryText(roleId,limit) {
    try {
      var result = global.MemoryRecall && global.MemoryRecall.getMemoriesResult
        ? global.MemoryRecall.getMemoriesResult(roleId)
        : { ok: true, value: readJSON('chat_memories_' + roleId, []) };
      var list = result && result.ok ? result.value : [];
      if (!Array.isArray(list) || !list.length) return '';
      var score = global.MemoryRecall && global.MemoryRecall.memoryValue;
      return list.slice()
        .sort(function (a, b) {
          var sa = typeof score === 'function' ? score(a) : Number(a.importance || 3);
          var sb = typeof score === 'function' ? score(b) : Number(b.importance || 3);
          return sb - sa;
        })
        .slice(0, limit || 12)
        .map(function (item) { return '- ' + String(item.content || item.text || '').trim(); })
        .filter(function (line) { return line.length > 3; })
        .join('\n');
    } catch (_) { return ''; }
  }

  function selectGroupSpeaker(group, text, history, options) {
    var followup = !!(options && options.followup);
    if (!group || !Array.isArray(group.members)) return null;
    var members = group.members.filter(function (member) {
      if (!member || member.id == null) return false;
      var id = String(member.id);
      if (id === 'user' || id === 'me' || member.isUser === true || member.type === 'user') return false;
      if (isGroupMemberMuted(member, Date.now())) return false;
      return true;
    });
    if (!members.length) return null;
    var previous = null;
    for (var i = history.length - 1; i >= 0; i -= 1) {
      var m = history[i];
      if (m && (m.role === 'assistant' || m.role === 'received') && (m.memberId || m.name)) {
        previous = m.memberId || m.name;
        break;
      }
    }
    if (global.GroupChatPolicy && typeof global.GroupChatPolicy.selectSpeaker === 'function') {
      var selected = global.GroupChatPolicy.selectSpeaker({
        availableMembers: members,
        members: group.members,
        text: text || '',
        previousSpeakerId: previous,
        isFollowup: followup,
        allowFallback: true
      });
      if (selected && selected.member) return selected.member;
    }
    return members[0];
  }

  NS.preferences = function () {
    return global.ChatPrefs && global.ChatPrefs.profile(current && current.type === 'role' ? current.id : '');
  };
  function feedback(event) {
    try {
      if (current && current.type === 'role') {
        var sound = NS.chatSettings(current.id);
        if (sound && (sound.mute || sound.soundMode === '静音')) return;
      }
      if (global.SoundSystem) global.SoundSystem.play(event,current.type === 'role' ? current.id : '');
    } catch (_) { /* Playback must not invalidate committed messages. */ }
  }
  // 第五轮：单聊对话设置 01–07 正式运行时读取（v21_chat_settings_<roleId> + 既有 legacy 键）。
  NS.chatSettings = function (roleId) {
    var id = String(roleId == null ? '' : roleId);
    var raw = readJSON('v21_chat_settings_' + id, {});
    if (!raw || typeof raw !== 'object') raw = {};
    var contextCount = parseInt(String(raw.contextCount == null ? '' : raw.contextCount).replace(/\D+/g, ''), 10);
    if ([10, 20, 30, 50].indexOf(contextCount) === -1) {
      var legacyLimit = parseInt(global.localStorage.getItem('chat_memory_limit_' + id), 10);
      contextCount = [10, 20, 30, 50].indexOf(legacyLimit) !== -1 ? legacyLimit : null;
    }
    var summary = String(raw.memorySummary || global.localStorage.getItem('chat_memory_summary_' + id) || '最近 30 条记录');
    var summaryLimit = summary === '全部记录' ? 1000000 : (summary === '最近 100 条记录' ? 100 : 30);
    var bubbleMap = { '单条': 'single', '连续多条': 'multi', '自动': 'auto' };
    var bubbleMode = raw.bubbleMode != null ? (bubbleMap[String(raw.bubbleMode)] || null) : null;
    if (raw.multiBubble === false) bubbleMode = 'single';
    return {
      raw: raw,
      contextCount: contextCount,
      memorySummary: summary,
      summaryLimit: summaryLimit,
      bubbleMode: bubbleMode,
      multiBubble: raw.multiBubble === undefined ? true : !!raw.multiBubble,
      timeAwareness: String(raw.timeAwareness || '真实时间'),
      virtualDate: String(raw.virtualDate || ''),
      virtualTime: String(raw.virtualTime || ''),
      virtualScene: String(raw.virtualScene || ''),
      stickerScope: String(raw.stickerScope || '角色表情'),
      soundMode: String(raw.soundMode || global.localStorage.getItem('chat_sound_mode_' + id) || '跟随全局默认'),
      mute: raw.mute === true,
      blocked: raw.blocked === true,
      autoChat: raw.autoChat === true,
      autoCall: raw.autoCall === true,
      callMode: String(raw.callMode || global.localStorage.getItem('chat_call_mode_' + id) || '跟随全局设置'),
      walletRead: raw.walletRead === true
    };
  };
  function historyLimit(roleId) {
    if (roleId != null) {
      var scoped = NS.chatSettings(roleId);
      if (scoped && scoped.contextCount) return scoped.contextCount;
    }
    var count = Number(aiConfig().memoryCount);
    return Number.isInteger(count) && count > 0 ? count : 40;
  }
  function buildSystemPrompt(speaker, options) {
    options = options || {};
    var user = options.identity || profile(options.group || null);
    var depth=readJSON('system-terminal-role-depth-preview',null);
    if (depth?.version!==1 || !Array.isArray(depth.sources) || !(Number(depth.depth)>=1 && Number(depth.depth)<=8)) depth=null;
    var envelope = null;
    if (global.MAOMAOChatRoleContext && typeof global.MAOMAOChatRoleContext.buildSavedSourceEnvelope === 'function') {
      envelope = global.MAOMAOChatRoleContext.buildSavedSourceEnvelope({
        role: speaker,
        settingsSources: depth?.sources,
        group: options.group || undefined,
        conversationId: current.id,
        currentText: options.text || '',
        recentMessages: options.recent || [],
        userName: user.name
      });
    }
    if (!envelope || envelope.ok === false) {
      var code = envelope && envelope.code || 'ROLE_CONTEXT_UNAVAILABLE';
      throw new Error(code);
    }

    var sections = [envelope.expandedProtocol];
    var prefs = NS.preferences();
    if (prefs && prefs.sources.language !== 'default') {
      var language = {zh:'中文',en:'英语',ja:'日语',ko:'韩语'}[prefs.language];
      if (language) sections.push('[回复语言] 请使用' + language + '回复。');
    }
    var identityGuide = global.MAOMAOChatRoleContext.buildIdentityAnswerGuidance;
    if (typeof identityGuide === 'function') sections.push(identityGuide(speaker));
    var userPersona = String(user.raw && (user.raw.about || user.raw.persona) || '').trim();
    if (userPersona) {
      sections.push('[当前用户身份 / 本人设定]\n' +
        '用户当前显示名：' + user.baseName + '\n' +
        '以下内容只描述用户本人，不是你的角色人设，也不得覆盖你的角色设定：\n' + userPersona);
    }
    if (user.groupNickname) {
      sections.push('[用户在本群的昵称]\n' + user.groupNickname + '\n仅当前群聊使用这个称呼；不要当作其他会话里的用户身份。');
    }

    // Balanced level four retains the existing 12-record limit. Never widen authorization.
    var limit=depth ? Number(depth.depth)*({compact:1,balanced:3,deep:4}[depth.mode]||3) : 12;
    var roleChatSettings = current.type === 'role' ? NS.chatSettings(current.id) : null;
    if (roleChatSettings && roleChatSettings.summaryLimit) limit = roleChatSettings.summaryLimit;
    var groupCfg = current.type === 'group' && options.group ? resolveGroupSettings(options.group) : null;
    var allowPrivateMemory = !groupCfg || groupCfg.memorySharing === true;
    var memories = (!allowPrivateMemory || (depth && !depth.sources.includes('memory'))) ? '' : memoryText(speaker.id,limit);
    if (current.type === 'role' && String(speaker.id) === current.id &&
        (!depth || depth.sources.includes('memory')) && global.MaoLifeMemory) {
      try {
        var life = global.MaoLifeMemory.dialogueBackground(current.id);
        if (life) memories = [memories,life].filter(Boolean).join('\n');
      } catch (_) {
        // A damaged optional life record must not block the original conversation.
      }
    }
    if (memories) {
      if (groupCfg) {
        sections.push('[当前发言者本人可参考的单聊长期记忆]\n' + memories +
          '\n这只是你自己的既有记忆，不是其他群成员已知的事，也不能冒充群内公开共同经历。');
      } else {
        sections.push('[长期记忆]\n' + memories);
      }
    }

    if (current.type === 'group' && options.group) {
      var groupName = options.group.name || options.group.groupName || current.name;
      sections.push(
        '[当前群聊]\n群名：' + groupName + '\n' +
        '你本轮只代表群成员「' + (speaker.name || speaker.nickname || '成员') + '」发言，' +
        '不能代替用户或其他成员说话。群内其他成员的发言使用【群成员 名称】标记。'
      );
    }
    if (roleChatSettings && roleChatSettings.timeAwareness !== '关闭') {
      var timeText = '';
      if (roleChatSettings.timeAwareness === '虚拟时间' && (roleChatSettings.virtualDate || roleChatSettings.virtualTime)) {
        timeText = [roleChatSettings.virtualDate, roleChatSettings.virtualTime, roleChatSettings.virtualScene].filter(Boolean).join(' ');
      } else {
        try { timeText = new Date().toLocaleString('zh-CN', { hour12: false }); } catch (_) { timeText = new Date().toString(); }
      }
      if (timeText) sections.push('[时间感知]\n当前时间：' + timeText + '\n可以自然感知时间，但不要机械报时或编造未提供的日期。');
    }
    sections.push('[输出要求]\n直接输出角色消息正文；不要输出模型解释、接口状态或系统说明。');
    return {
      system: sections.filter(Boolean).join('\n\n'),
      envelope: envelope,
      memories: memories
    };
  }

  function buildApiMessages(rawHistory, systemPrompt, speaker) {
    var messages = [{ role: 'system', content: systemPrompt }];
    rawHistory.slice(-historyLimit(current && current.id)).forEach(function (m) {
      if (!m || m.hiddenInV21 === true || m.type === 'recalled' || m.type === 'group_private') return;
      var text = messagePlainText(m);
      if (m.paymentId && (m.type === 'packet' || m.type === 'transfer')) {
        text = '[' + (m.type === 'packet' ? '虚拟红包' : '虚拟转账') + ' ¥' + m.amount +
          (m.opened ? ' 已领取' : ' 待领取') + '] ' + text;
      }
      if (m.type === 'momentShare' && m.postId) text = '[朋友圈已发布] ' + text;
      if (!text) return;
      if (m.type === 'date' || m.type === 'system') return;
      if (m.role === 'user') {
        var quote = m.quote && m.quote.text ? '（引用：' + m.quote.text + '）\n' : '';
        messages.push({ role: 'user', content: quote + text });
      } else {
        var name = m.name || m.authorName || (speaker && speaker.name) || current.name;
        var content = current.type === 'group' ? '【群成员 ' + name + '】\n' + text : text;
        messages.push({ role: 'assistant', content: content });
      }
    });
    var last = messages[messages.length - 1];
    if (last && last.role === 'assistant') messages.push({ role: 'user', content: '(继续)' });
    return messages;
  }

  function aiConfig() {
    // 与赴约等入口共用 PhoneAPI 的激活方案解析；共享模块缺失时保留同口径兜底。
    if (global.PhoneAPI && typeof global.PhoneAPI.resolveChatConfig === 'function') {
      return global.PhoneAPI.resolveChatConfig(global.localStorage);
    }
    var config = readJSON('api_settings', {}) || {};
    var profiles=readJSON('api_profiles_v1',[]);
    var active=global.localStorage.getItem('api_active_profile');
    if (Array.isArray(profiles) && profiles.length && active) {
      // A stale active id (e.g. profile removed elsewhere) must not blank the
      // runtime config; fall back to the synchronized api_settings mirror.
      var matched = profiles.find(function (row) { return row && String(row.id)===active; });
      if (matched) config = matched;
    }
    return {
      memoryCount:config.memoryCount,
      apiKey: String(config.apiKey || '').trim(),
      baseUrl: String(config.baseUrl || 'https://api.openai.com/v1').trim(),
      model: String(config.model || 'gpt-4o-mini').trim(),
      temperature: config.temperature != null ? config.temperature : 0.7,
      maxTokens: config.maxTokens,
      topP: config.topP,
      replyBubbleMode: config.replyBubbleMode || config.bubbleMode || 'auto',
      fallbackModels: Array.isArray(config.fallbackModels) ? config.fallbackModels : []
    };
  }

  function requestFields(model, config, conversationId) {
    var prefs = NS.preferences();
    var stream = !prefs || prefs.stream;
    if (conversationId != null && current && current.type === 'role') {
      try {
        var rawStream = global.localStorage.getItem('chat_stream_' + String(conversationId));
        if (rawStream === '0') stream = false;
        else if (rawStream === '1') stream = true;
      } catch (_) {}
    }
    var fields = { model: model, temperature: config.temperature, stream: stream };
    if (Number(config.maxTokens) > 0) fields.max_tokens = Math.floor(Number(config.maxTokens));
    if (Number(config.topP) > 0 && Number(config.topP) < 1) fields.top_p = Number(config.topP);
    return fields;
  }

  function paint(conversation, accountId, text, speakerName) {
    if (!conversation || !generationOwnerActive(conversation, accountId)) return;
    var cid = String(conversation.id);
    paintTextByConversation[cid] = String(text || '');
    if (paintTimerByConversation[cid]) return;
    paintTimerByConversation[cid] = global.setTimeout(function () {
      paintTimerByConversation[cid] = 0;
      if (!generationOwnerActive(conversation, accountId)) return;
      var raw = loadRaw(cid);
      renderViews(raw, { text: paintTextByConversation[cid] || '', name: speakerName });
    }, 60);
  }

  function clearPaint(conversation, refresh) {
    var cid = conversation && conversation.id != null ? String(conversation.id) : '';
    if (cid) {
      if (paintTimerByConversation[cid]) {
        global.clearTimeout(paintTimerByConversation[cid]);
        paintTimerByConversation[cid] = 0;
      }
      delete paintTextByConversation[cid];
    }
    if (refresh !== false && generationOwnerActive(conversation, accountIdNow())) NS.refresh();
  }

  function dynamicPrivacy(currentConversation, speaker, group) {
    var identity = global.document && global.document.querySelector ?
      global.document.querySelector('meta[name="mao-account-id"]') : null;
    if (!identity || !identity.content || !global.PhoneContext ||
        typeof global.PhoneContext.prepareChatPrivacy !== 'function') return null;
    var readers = null;
    if (global.RolePublicTimeline && global.PhoneStorage && typeof global.PhoneStorage.getMoments === 'function') {
      readers = {
        read: function () { return global.PhoneStorage.getMoments(); },
        role: function (id, posts, options) { return global.RolePublicTimeline.buildRolePrompt(id, posts, options); },
        group: function (members, posts, options) { return global.RolePublicTimeline.buildGroupPrompt(members, posts, options); }
      };
    }
    try {
      return global.PhoneContext.prepareChatPrivacy(
        String(speaker.id),
        group ? function () {
          var latest = findGroup(currentConversation.id);
          return latest && (!global.GroupGovernance || global.GroupGovernance.userIsInGroup(latest)) ? latest : null;
        } : null,
        readers
      );
    } catch (_) {
      throw new Error('CONTEXT_ACCESS_DENIED');
    }
  }

  async function markUserSendFailed(conversationId, mid, reason) {
    if (!conversationId || !mid) return false;
    var expected = loadRaw(conversationId);
    var changed = false;
    var replacement = expected.map(function (message) {
      if (!message || message.mid !== mid) return message;
      changed = true;
      return Object.assign({}, message, { sendFailed: true, sendFailedReason: reason || 'api-error' });
    });
    if (!changed) return false;
    try {
      if (global.ChatHistoryAtomic && typeof global.ChatHistoryAtomic.replaceIfUnchanged === 'function') {
        var outcome = await global.ChatHistoryAtomic.replaceIfUnchanged(
          conversationId, expected, replacement, expected
        );
        if (!outcome || outcome.ok === false) return false;
      } else {
        writeJSON(historyKey(conversationId), replacement);
      }
      return true;
    } catch (_) { return false; }
  }

  // 按指定会话清除某条用户消息的失败标记；用于用户已切走、重试在后台成功的场景，
  // 不能走绑定当前会话的 commitMutation，避免误改新会话历史。
  async function clearUserSendFailed(conversationId, mid) {
    if (!conversationId || !mid) return false;
    var expected = loadRaw(conversationId);
    var changed = false;
    var replacement = expected.map(function (message) {
      if (!message || message.mid !== mid || !message.sendFailed) return message;
      changed = true;
      var next = Object.assign({}, message);
      delete next.sendFailed;
      delete next.sendFailedReason;
      return next;
    });
    if (!changed) return false;
    try {
      if (global.ChatHistoryAtomic && typeof global.ChatHistoryAtomic.replaceIfUnchanged === 'function') {
        var outcome = await global.ChatHistoryAtomic.replaceIfUnchanged(
          conversationId, expected, replacement, expected
        );
        if (!outcome || outcome.ok === false) return false;
      } else {
        writeJSON(historyKey(conversationId), replacement);
      }
      return true;
    } catch (_) { return false; }
  }

  function viewingConversation(conversationId) {
    return !!current && String(current.id) === String(conversationId);
  }

  function groupMemberProfile(group, member) {
    var base = findCharacter(member.id) || {};
    var id = String(member.id);
    var roleName = String(base.name || base.nickname || member.name || id);
    var meta = member.meta && typeof member.meta === 'object' ? member.meta : {};
    var displayName = String(member.nickname || meta.nickname || base.nickname || roleName);
    var interests = Array.isArray(member.interests) ? member.interests
      : (Array.isArray(base.interests) ? base.interests : []);
    var talk = member.talkativeness != null ? Number(member.talkativeness)
      : (base.talkativeness != null ? Number(base.talkativeness) : 0.5);
    if (!isFinite(talk)) talk = 0.5;
    return Object.assign({}, base, {
      id: id,
      name: roleName,
      displayName: displayName,
      title: String(member.title || meta.title || base.title || ''),
      talkativeness: Math.max(0, Math.min(1, talk)),
      interests: interests
    });
  }

  function groupPublicMemoryText(group) {
    if (!group || group.id == null) return '';
    try {
      var list = [];
      if (global.MemoryRecall && typeof global.MemoryRecall.getMemories === 'function') {
        list = global.MemoryRecall.getMemories(String(group.id));
      } else {
        list = readJSON('chat_memories_' + String(group.id), []);
      }
      if (!Array.isArray(list)) return '';
      return list.filter(function (item) {
        if (!item || item.status === 'deleted') return false;
        if (item.visibility === 'private' || item.visibility === 'role_only') return false;
        if (item.type === 'group_private' || item.type === 'group_game_private') return false;
        if (/private|role_only/i.test(String(item.source || ''))) return false;
        return !!String(item.content || item.text || '').trim();
      }).slice(-20).map(function (item) {
        return '- ' + String(item.content || item.text || '').trim().slice(0, 300);
      }).join('\n');
    } catch (_) { return ''; }
  }

  function memberPromptName(group, member) {
    return isGroupMemberSecret(group, member)
      ? groupMemberAlias(group, member)
      : String(member.nickname || (member.meta && member.meta.nickname) || member.name || member.id || '成员');
  }

  function groupPromptSections(group, speaker, speakerName) {
    var settings = resolveGroupSettings(group);
    var rawMembers = groupMemberList(group);
    var rawSpeaker = rawMembers.find(function (member) { return String(member.id) === String(speaker.id); }) || null;
    var members = rawMembers.map(function (member) { return groupMemberProfile(group, member); });
    if (!members.some(function (member) { return member.id === String(speaker.id); })) {
      members.unshift(speaker);
    }
    var roster = rawMembers.map(function (member) { return memberPromptName(group, member); }).join('、') ||
      members.map(function (member) { return member.displayName || member.name || member.id; }).join('、') || '暂无成员';
    var lines = rawMembers.map(function (raw) {
      var member = members.find(function (item) { return item.id === String(raw.id); }) || groupMemberProfile(group, raw);
      var publicName = memberPromptName(group, raw);
      var talk = Math.round(member.talkativeness * 100);
      var interests = (member.interests || []).join('、') || '未特别设置';
      return '- ' + publicName + (publicName !== member.name ? '（内部成员编号，不在公开回复中暴露真实姓名）' : '（姓名：' + member.name + '）') +
        (member.title ? '；头衔：' + member.title : '') + '；话唠度=' + talk + '/100；兴趣=' + interests;
    });
    var publicSpeakerName = rawSpeaker ? memberPromptName(group, rawSpeaker) : speakerName;
    var sections = [
      '【本轮群聊参与者】你正在群聊「' + String(group.name || group.groupName || '群聊') +
        '」中，群成员有：' + roster + '。本轮由你（' + publicSpeakerName + '）以第一人称发言。',
      '[群内成员资料：仅用来理解其他人]\n' + lines.join('\n') +
        '\n不要把公开目录当成成员的人设，也不要冒用其他人的经历。',
      '[群聊回复规则]\n直接输出' + publicSpeakerName + '的聊天内容即可，不要输出名字前缀、不要用冒号开头、不要模拟其他成员发言，一次只由你一个人说话。',
      '[群成员自然互动]\n你们是在同一个群里的真实角色。先读懂最近几条群消息，再按自己的性格回应其中某一位成员；可以赞同、追问、补充、开玩笑或温和地不同意。不要每次都把话题拉回用户身上，不要机械复述上一句，不要替其他成员发言，也不要凭空编造人际关系或共同经历。回复保持简短自然，像群聊消息。',
      '[本轮角色发言倾向]\n话唠度=' + Math.round(speaker.talkativeness * 100) + '/100；兴趣=' +
        ((speaker.interests || []).join('、') || '未特别设置') +
        '。话唠度只影响自然参与群聊的主动性；兴趣只用于判断是否对话题有真实回应欲，不要机械提及这些设置。'
    ];
    if (settings.spectatorMode) {
      sections.push('[旁观模式]\n用户当前是旁观者。用户发来的文字是剧情走向提示或导演指令；角色之间优先自然交流、争论、互相回应，不要每句话都直接向用户提问或称呼用户，也不要替用户发言。');
    }
    if (settings.sharedHistory) {
      var publicMemory = groupPublicMemoryText(group);
      if (publicMemory) {
        sections.push('[群聊共同记忆]\n以下是本群公开的共同经历，仅来自群聊共享记忆，不包含任何成员的私聊或单聊记忆：\n' + publicMemory);
      }
    }
    var privateAllowed = settings.allowPrivateMessages !== false && settings.secretIdentity !== true &&
      !(rawSpeaker && isGroupMemberSecret(group, rawSpeaker));
    if (privateAllowed) {
      sections.push('[群成员私聊能力]\n你可以偶尔向用户发起私聊，但不要每轮都触发，仅在出现适合单独说的话、想补充秘密或想私下安慰用户时使用。仅允许给自己发私聊：在本轮正常群聊回复末尾另起一行写 [群私聊:你的准确角色ID:私聊内容]。角色ID必须从群成员名单中确认且是本轮发言者自己的ID；私聊内容控制在1-3句，不要解释标记。每轮最多一条。');
    }
    if (settings.allowRoleActions) {
      sections.push('[群管理行动]\n只有带有管理员或群主身份的成员才可以根据剧情执行群管理操作。若用户明确要求且你具有管理权限，可在正常台词末尾添加隐藏标记：[群动作:禁言:成员姓名或ID] 或 [群动作:解禁:成员姓名或ID]；也支持 [群动作:改名:新群名]、[群动作:邀请:角色名]、[群动作:移除:角色名]、[群动作:头衔:成员ID|新头衔]（头衔不超过20字）。不能禁言群主、不能越权管理其他管理员；未获允许不要擅自操作。系统会验证身份并保存，不要向用户解释隐藏标记。');
    }
    return sections;
  }

  function parseGroupReplyDirectives(text, group, speaker) {
    var source = String(text || '');
    var result = { text: source, privateMessage: null, actions: [] };
    if (!group) return result;
    var settings = resolveGroupSettings(group);
    var rawSpeaker = speaker && speaker.id != null ? findGroupMember(group, speaker.id) : null;
    var privateAllowed = settings.allowPrivateMessages !== false && settings.secretIdentity !== true &&
      !(rawSpeaker && isGroupMemberSecret(group, rawSpeaker)) &&
      !(rawSpeaker && isGroupMemberMuted(rawSpeaker));
    result.text = result.text.replace(/\[群私聊[:：]([^:：\]]+)[:：]([^\]]{1,300})\]/g, function (marker, targetKey, privateText) {
      if (!privateAllowed || result.privateMessage) return '';
      var target = findGroupMember(group, String(targetKey || '').trim());
      if (!target || !rawSpeaker || String(target.id) !== String(rawSpeaker.id)) return '';
      if (isGroupMemberMuted(target)) return '';
      var content = String(privateText || '').trim().slice(0, 300);
      if (!content) return '';
      result.privateMessage = {
        roleId: String(target.id),
        name: String(target.nickname || (target.meta && target.meta.nickname) || target.name || target.id),
        text: content
      };
      return '';
    });
    if (settings.allowRoleActions === true) {
      result.text = result.text.replace(/\[群动作[:：](改名|邀请|移除|禁言|解禁|头衔)[:：]([^\]]{1,80})\]/g, function (marker, action, targetName) {
        var target = String(targetName || '').trim();
        if (target) result.actions.push({ action: String(action), target: target });
        return '';
      });
    } else {
      result.text = result.text.replace(/\[群动作[:：](?:改名|邀请|移除|禁言|解禁|头衔)[:：][^\]]{1,80}\]/g, '');
    }
    // 不完整或被拒绝的隐藏指令不得进入公开群聊正文。
    result.text = result.text.replace(/\[(?:群私聊|群动作)[:：][\s\S]*/g, '');
    result.text = result.text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return result;
  }

  async function saveGroupPrivateMessage(group, speaker, pending) {
    if (!group || !pending || !pending.roleId || !pending.text) return false;
    var latest = findGroup(group.id) || group;
    var settings = resolveGroupSettings(latest);
    var rawSpeaker = findGroupMember(latest, speaker && speaker.id);
    if (!rawSpeaker || settings.allowPrivateMessages === false || settings.secretIdentity === true ||
        isGroupMemberSecret(latest, rawSpeaker) || isGroupMemberMuted(rawSpeaker)) return false;
    var role = findCharacter(pending.roleId);
    if (!role) return false;
    var time = Date.now();
    var privateMessage = {
      mid: uid('mid_'),
      role: 'assistant',
      type: 'text',
      text: pending.text,
      time: time,
      name: String(role.name || pending.name || pending.roleId),
      fromGroupId: String(latest.id),
      privateFromGroup: true,
      privateGroupReceiptV1: true,
      visibility: 'private'
    };
    try {
      await appendMessages(String(pending.roleId), [privateMessage]);
    } catch (_) {
      toast('群私聊消息没有保存成功，未显示已发送状态');
      return false;
    }
    var pointer = {
      mid: 'grp_receipt_' + String(pending.roleId) + '_' + privateMessage.mid,
      role: 'assistant',
      type: 'group_private',
      text: '',
      privateMessageId: privateMessage.mid,
      senderId: String(pending.roleId),
      privateRoleId: String(pending.roleId),
      senderName: pending.name,
      name: pending.name,
      fromGroupId: String(latest.id),
      time: time
    };
    try {
      await appendMessages(String(latest.id), [pointer]);
    } catch (_) {
      toast('私聊已保存，但群聊中的私聊入口没有保存成功');
      return false;
    }
    return true;
  }

  function applyQueuedGroupActions(groupId, speaker, actions) {
    if (!Array.isArray(actions) || !actions.length) return 0;
    if (!global.GroupGovernance || typeof global.GroupGovernance.apply !== 'function') return 0;
    var latest = findGroup(groupId);
    if (!latest || !latest.settings || typeof latest.settings !== 'object') return 0;
    var settings = resolveGroupSettings(latest);
    if (settings.allowRoleActions !== true) return 0;
    if (latest.settings.allowRoleActions !== true) latest.settings.allowRoleActions = true;
    var liveSpeaker = findGroupMember(latest, speaker && speaker.id);
    if (!liveSpeaker || isGroupMemberMuted(liveSpeaker)) return 0;
    var nameMap = { '改名': 'rename', '邀请': 'invite', '移除': 'remove', '禁言': 'mute', '解禁': 'unmute', '头衔': 'set-title' };
    var applied = 0;
    actions.slice(0, 4).forEach(function (item) {
      var actionName = nameMap[item.action];
      if (!actionName) return;
      var target = String(item.target || '').trim();
      var titleValue = '';
      if (actionName === 'set-title') {
        var separator = target.indexOf('|');
        if (separator < 1) return;
        titleValue = target.slice(separator + 1).trim();
        target = target.slice(0, separator).trim();
      }
      if (!target) return;
      var roles = [];
      try {
        if (global.PhoneStorage && typeof global.PhoneStorage.getCharacters === 'function') roles = global.PhoneStorage.getCharacters();
        else roles = characters();
      } catch (_) { roles = characters(); }
      if (!Array.isArray(roles)) roles = [];
      var result = global.GroupGovernance.apply({
        group: latest,
        actorId: String(speaker.id),
        action: actionName,
        target: target,
        options: { roles: roles, title: titleValue, minutes: 0 },
        save: function () {
          var list = groups();
          var index = list.findIndex(function (item) { return item && String(item.id) === String(groupId); });
          if (index < 0) return false;
          list[index] = latest;
          try {
            writeJSON('phone_groups', list);
            var check = readJSON('phone_groups', []);
            var saved = Array.isArray(check) && check.find(function (item) { return item && String(item.id) === String(groupId); });
            return !!saved && JSON.stringify(saved) === JSON.stringify(latest);
          } catch (_) { return false; }
        }
      });
      if (result && result.ok) {
        applied += 1;
        var fresh = findGroup(groupId);
        if (fresh && current && String(current.id) === String(groupId)) current.entity = fresh;
        if (result.message) toast(result.message);
      } else if (result && result.code !== 'DISABLED' && result.message) {
        toast(result.message);
      }
    });
    return applied;
  }

  NS.anniversaryDays = function (dateStr) {
    if (!dateStr) return '';
    var target = new Date(dateStr + 'T00:00:00');
    if (isNaN(target.getTime())) return '';
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var diff = Math.round((target - today) / 86400000);
    if (diff > 0) return '还有 ' + diff + ' 天';
    if (diff < 0) return '已过去 ' + Math.abs(diff) + ' 天';
    return '就是今天';
  };

  // Read only a complete, new model response. Never scan prose, history or stream fragments.
  function specialReply(wire) {
    if (!wire || !['location','gift','anniversary','narration','music'].includes(wire.type)) return null;
    var type = wire.type;
    var extra = {location:'address', anniversary:'date', music:'artist'}[type];
    if (Object.keys(wire).some(function (k) { return k !== 'type' && k !== 'text' && k !== extra; }) ||
        typeof wire.text !== 'string' || !wire.text.trim() || wire.text.length > 160 ||
        (extra && wire[extra] != null && (typeof wire[extra] !== 'string' || wire[extra].length > 160))) {
      throw Error('INVALID_SPECIAL_MESSAGE');
    }
    var text = wire.text.trim(), partial = {type:type, text:text};
    if (type === 'location') {
      partial.address = partial.coord = wire.address || text;
      partial.location = {virtual:true, name:text, description:wire.address || ''};
    } else if (type === 'anniversary') {
      var date = new Date(wire.date + 'T00:00:00Z');
      if (!/^\d{4}-\d\d-\d\d$/.test(wire.date) || !Number.isFinite(date.getTime()) ||
          date.toISOString().slice(0,10) !== wire.date) throw Error('INVALID_ANNIVERSARY');
      partial.date = wire.date;
      partial.daysText = NS.anniversaryDays(wire.date);
    } else if (type === 'music') {
      partial.trackName = text;
      partial.artist = wire.artist || '';
    }
    var normalized = normalizeOutgoingMessage(partial);
    if (!normalized.ok) throw Error(normalized.code);
    var message = normalized.message;
    delete message.userName;
    delete message.userMaskId;
    message.from = 'them';
    message.role = 'assistant';
    return message;
  }

  function canSendGroupPacket(group, id) {
    var member = groupMemberList(group).find(function (m) { return String(m.id) === String(id); });
    return !!member && !isGroupMemberMuted(member, Date.now()) && resolveGroupSettings(group).allowRoleActions;
  }

  function incomingPayment(raw) {
    var card;
    try { card = JSON.parse(raw); } catch (_) { return null; }
    if (!card || !['transfer', 'packet', 'redpacket'].includes(card.type)) return null;
    if (Object.keys(card).some(function (k) { return !['type','amount','text','innerVoice'].includes(k); }) ||
        !['string','number'].includes(typeof card.amount) ||
        !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(String(card.amount)) || Number(card.amount) <= 0 || Number(card.amount) > 99999 ||
        (card.text != null && (typeof card.text !== 'string' || card.text.length > 80))) {
      throw Error('INVALID_PAYMENT');
    }
    return { type: card.type === 'transfer' ? 'transfer' : 'packet',
      amount: Number(card.amount), text: String(card.text || '').trim() };
  }

  async function runGeneration(options) {
    if (!current) throw new Error('NO_ACTIVE_CONVERSATION');
    var conversation = current;
    var generationAccountId = accountIdNow();
    var generationCid = String(conversation.id);
    if (conversation.type === 'role' && NS.chatSettings(conversation.id).blocked) throw new Error('ROLE_BLOCKED');
    if (isConversationBusy(generationCid)) throw new Error('CHAT_BUSY');
    busyCountByConversation[generationCid] = (busyCountByConversation[generationCid] || 0) + 1;
    if (viewingConversation(generationCid)) { try { NS.refresh(); } catch (_) {} }
    try {
      var history = loadRaw(conversation.id);
      var regenTarget = null;
      if (options.regenTargetMid) {
        var regenIndex = history.findIndex(function (message) {
          return message && String(message.mid) === String(options.regenTargetMid);
        });
        if (regenIndex < 0) throw new Error('REPLAY_TARGET_NOT_FOUND');
        regenTarget = history[regenIndex];
        if (regenTarget.actionId || regenTarget.paymentId || regenTarget.postId || regenTarget.inviteId) throw Error('INVALID_REPLAY_TARGET');
        if (!regenTarget || (regenTarget.role !== 'assistant' && regenTarget.role !== 'received' && regenTarget.role !== 'ai')) {
          throw new Error('INVALID_REPLAY_TARGET');
        }
      }
      var promptHistory = history;
      if (regenTarget) {
        promptHistory = history.filter(function (message) {
          if (!message) return false;
          if (regenTarget.turnId && message.turnId === regenTarget.turnId) return false;
          return String(message.mid || '') !== String(regenTarget.mid || '');
        });
      }
      var group = null;
      var speaker = null;
      var speakerName = current.name;

      if (current.type === 'group') {
        group = findGroup(current.id) || current.entity;
        if (group) current.entity = group;
        var member = selectGroupSpeaker(group, options.text || '', promptHistory, {
          followup: options.groupFollowup === true
        });
        if (!member) throw new Error('NO_AVAILABLE_GROUP_SPEAKER');
        speaker = groupMemberProfile(group, member);
        speakerName = speaker.displayName || speaker.name || member.name || '群成员';
      } else {
        speaker = current.entity || findCharacter(current.id);
        if (!speaker) throw new Error('CHARACTER_NOT_FOUND');
        speakerName = speaker.name || current.name;
      }

      var identitySnapshot = profile(group);
      var context = buildSystemPrompt(speaker, {
        text: options.text || '',
        recent: promptHistory.slice(-Math.min(20,historyLimit(current && current.id))),
        group: group,
        identity: identitySnapshot
      });
      if (group) context.system += '\n\n' + groupPromptSections(group, speaker, speakerName).join('\n\n');
      if (group && options.groupFollowup === true && Number(options.groupAutoDepth) > 0) {
        context.system += '\n\n[自主接话回合 ' + Number(options.groupAutoDepth) + ']' +
          '\n这是系统安排的自动接话，不是用户新发的消息。请接着最近一位群成员的话题说，' +
          '当前发言者应当与上一位发言者不同，只输出你自己的 1-3 句群聊消息。' +
          '如果话题已经自然结束、没有值得补充的内容，请只输出隐藏标记 [群聊结束]，不必硬聊。' +
          '禁止把“继续”当成用户实际说的话。';
      }
      if (!group && !regenTarget) {
        context.system += '\n要实际发送虚拟转账或红包时，整条回复仅输出一个 JSON 对象，type 为 transfer 或 packet，amount 为正数（最多两位小数），text 为简短备注。讨论交易时只用普通文字。卡片待用户领取，不得声称已到账。';
      }
      if (!group && !regenTarget) context.system += '\n需要发送特殊消息时仅输出单个 JSON 对象，字段 type 和 text。type 可用 location（虚拟地点，可附 address）、gift（虚拟礼物）、anniversary（须附 date，YYYY-MM-DD）、music（可附 artist）、narration（旁白）。不能冒充系统通知。';
      if (group && !regenTarget && !options.groupFollowup && canSendGroupPacket(group, speaker.id)) {
        context.system += '\n发送虚拟群红包时仅输出 JSON 对象，type 为 packet，amount 为正数，text 为祝福语。不得代替用户领取或转账。';
      }
      context.system += '\n普通聊天中仅外语气泡可在同一段末尾附 [中译:中文译文]，中文原文不要附译文。';
      var actionSource = history.slice().reverse().find(function (m) { return m && m.role === 'user'; });
      var actionKey = !group && !regenTarget && actionSource && actionSource.mid &&
        JSON.stringify([generationCid, actionSource.mid]);
      var mayPost = actionKey && /^(?:请|麻烦|帮我|你|能不能|可以|现在|给我|再|来|\s)*(?:发|发布)(?:个|一条|条|一个|一下)?朋友圈/.test(String(actionSource.text || '').trim());
      if (mayPost) context.system += '\n若同意发布应用内朋友圈，整条仅输出 {"type":"moment","text":"动态正文"}，最多280字。由系统确认发布结果。';
      var allowInvite = actionKey && global.localStorage.getItem('call_ai_initiate') === 'true';
      if (allowInvite && global.localStorage.getItem('call_dnd') !== 'true') {
        context.system += '\n实际来电请整条仅输出 {"type":"call","call":{"type":"voice"}}，视频来电用 video。语音消息不是来电。不得只描述正在呼叫。';
      }
      if (global.ChatHeartPolicy && typeof global.ChatHeartPolicy.buildPrompt === 'function') {
        context.system += '\n\n' + global.ChatHeartPolicy.buildPrompt({ isGroupChat: !!group });
      } else {
        context.system += '\n\n[角色心声]\n每一轮角色回复都必须生成一条隐藏心声，在整条回复最后另起一行输出且只输出一次 [心声:简短的内心念头]。无论界面是否显示心声都不得省略；心声不得混入可见正文或译文，不要解释标记，不替用户或其他成员发言。';
      }
      var privacy = dynamicPrivacy(conversation, speaker, group);
      if (privacy && privacy.text) {
        context.privacyText = '\n\n' + privacy.text;
        context.system += context.privacyText;
      }
      // 角色专属表情库：仅单聊可触发；从正式 sticker_libraries + 角色收藏解析并按需回填 IDB 图片。
      var roleStickerCatalog = [];
      if (!group && !regenTarget && global.RoleStickerLibrary &&
          typeof global.RoleStickerLibrary.resolveSelected === 'function' &&
          typeof global.RoleStickerLibrary.buildReplyPrompt === 'function') {
        try {
          var roleStickerLibraries = readJSON('sticker_libraries', []);
          var chatSettingsForSticker = NS.chatSettings(conversation.id);
          if (chatSettingsForSticker && chatSettingsForSticker.stickerScope === '全部表情' && Array.isArray(roleStickerLibraries)) {
            var allStickerSeen = Object.create(null);
            roleStickerLibraries.forEach(function (library) {
              if (!library || !Array.isArray(library.stickers)) return;
              library.stickers.forEach(function (sticker) {
                if (!sticker || (!sticker.img && !sticker.mediaKey) || sticker.id == null || roleStickerCatalog.length >= 16) return;
                var key = String(library.id) + ':' + String(sticker.id);
                if (allStickerSeen[key]) return;
                allStickerSeen[key] = true;
                roleStickerCatalog.push({
                  key: key, libraryId: String(library.id), stickerId: String(sticker.id),
                  libraryName: String(library.name || ''), img: String(sticker.img || ''),
                  mediaKey: sticker.mediaKey ? String(sticker.mediaKey) : '', desc: String(sticker.desc || '')
                });
              });
            });
          } else {
            roleStickerCatalog = global.RoleStickerLibrary.resolveSelected(
              String(conversation.id), roleStickerLibraries, 16
            );
          }
          if (roleStickerCatalog.length && typeof global.RoleStickerLibrary.hydrateCatalog === 'function') {
            roleStickerCatalog = await global.RoleStickerLibrary.hydrateCatalog(roleStickerCatalog);
          }
          var roleStickerPrompt = global.RoleStickerLibrary.buildReplyPrompt(roleStickerCatalog);
          if (roleStickerPrompt) context.system += '\n\n' + roleStickerPrompt;
        } catch (_) { roleStickerCatalog = []; }
      }
      var apiMessages = buildApiMessages(promptHistory, context.system, speaker);
      var config = aiConfig();
      if (!config.apiKey) throw new Error('MISSING_API_KEY');

      var fields = requestFields(config.model, config, generationCid);
      if (global.PhoneContext && typeof global.PhoneContext.fitChatMessages === 'function') {
        var fit = global.PhoneContext.fitChatMessages(apiMessages, fields,
          [context.memories, context.privacyText].filter(Boolean));
        if (!fit || fit.ok === false) throw new Error((fit && fit.code) || 'CONTEXT_BUDGET');
      }

      var diagnostic = global.MAOMAOPromptDiagnostic;
      var beforeSend = diagnostic && typeof diagnostic.isEnabled === 'function' &&
        typeof diagnostic.beforeSend === 'function' && diagnostic.isEnabled()
        ? function (messages) { return diagnostic.beforeSend(messages); } : null;
      var privacyVerify = privacy ? function () { privacy.verify(); } : null;
      var service = global.MAOMAOChatService;
      var send = fields.stream ? service.sendTurnStream : service.sendTurn;
      var result = await send({
        apiMessages: apiMessages,
        requestFields: fields,
        apiConfig: config,
        connectMs: 60000,
        beforeSend: beforeSend,
        privacyVerify: privacyVerify,
        onPaint: function (text) {
          var shown = text;
          if (roleStickerCatalog.length && global.RoleStickerLibrary &&
              typeof global.RoleStickerLibrary.stripStreamMarker === 'function') {
            shown = global.RoleStickerLibrary.stripStreamMarker(text);
          }
          // 心声通过隐藏解密入口按需查看，不混入流式正文（兼顾全角/圆括号与未闭合的流式片段）。
          shown = String(shown || '');
          if (global.ChatHeartPolicy && typeof global.ChatHeartPolicy.stripMarkers === 'function') {
            shown = global.ChatHeartPolicy.stripMarkers(shown);
          }
          shown = shown.replace(/(?:\[|【|［|\(|（)\s*(?:心声|心聲)\s*[:：][^\]】］\)）]*[\]】］\)）]?/g, '');
          paint(conversation, generationAccountId, shown, speakerName);
        }
      });
      // 账号已切换：旧账号响应不得写入当前（可能已隔离的）存储，也不按生成失败标记。
      if (!generationOwnerActive(conversation, generationAccountId) &&
          accountIdNow() && generationAccountId &&
          accountIdNow() !== generationAccountId) {
        var accountError = new Error('ACCOUNT_CHANGED');
        accountError.ownershipStale = true;
        throw accountError;
      }
      if (!result || result.ok === false) {
        throw new Error(result && result.code || 'CHAT_SERVICE_DENIED');
      }
      var streamResult = result.streamResult || {};
      var fullText = String(streamResult.fullText || paintTextByConversation[generationCid] || '').trim();
      var wire;
      try { wire = JSON.parse(fullText); } catch (_) { wire = null; }
      var special = specialReply(wire);
      if (special) {
        if (!actionKey || current !== conversation || accountIdNow() !== generationAccountId ||
            NS.chatSettings(generationCid).blocked || !findCharacter(generationCid) ||
            history.some(function (m) { return m && m.actionId === actionKey; })) throw Error('SPECIAL_ACTION_DENIED');
        fullText = special.text;
      }
      var moment = wire && wire.type === 'moment';
      if (moment) {
        if (!mayPost || typeof wire.text !== 'string' || !wire.text.trim() || wire.text.length > 280 ||
            Object.keys(wire).some(function (key) { return !['type','text'].includes(key); })) throw Error('INVALID_MOMENT');
        fullText = '[朋友圈分享]';
      }
      var requestedCall = wire && wire.type === 'call' && wire.call && wire.call.type;
      if (requestedCall) {
        if (!allowInvite || !['voice','video'].includes(requestedCall) ||
            global.localStorage.getItem('call_dnd') === 'true') throw Error('CALL_UNAVAILABLE');
        fullText = '[通话邀请]';
      }
      var payment = streamResult.ok ? incomingPayment(fullText) : null;
      if (payment && group && (payment.type !== 'packet' || options.groupFollowup ||
          !canSendGroupPacket(findGroup(generationCid), speaker.id))) throw Error('GROUP_ACTION_DENIED');
      if (payment && regenTarget) throw Error('INVALID_REPLAY_TARGET');
      var parsedHeartMarkers = { text: fullText, hearts: [] };
      try {
        // 先读取原始返回（包括 JSON 里的 innerVoice 等兼容字段和正文末尾标记），
        // 再让统一解析器提取正文，避免结构化返回的心声在 chatText 阶段被丢弃。
        if (global.ChatHeartPolicy && typeof global.ChatHeartPolicy.extractMarkers === 'function') {
          parsedHeartMarkers = global.ChatHeartPolicy.extractMarkers(fullText);
        } else {
          var heartRegex = /(?:\[|【|［|\(|（)\s*(?:心声|心聲)\s*[:：]\s*([^\]】］\)）]{1,200}?)\s*(?:\]|】|］|\)|）)/g;
          var heartMatch;
          while ((heartMatch = heartRegex.exec(fullText)) !== null) {
            if (String(heartMatch[1] || '').trim()) parsedHeartMarkers.hearts.push(String(heartMatch[1]).trim());
          }
          parsedHeartMarkers.text = fullText.replace(heartRegex, '').replace(/[ \t]+\n/g, '\n').replace(/\s+$/, '');
        }
        var replyForParser = String(parsedHeartMarkers.text || '');
        if (global.AIResponseParser && typeof global.AIResponseParser.chatText === 'function') {
          replyForParser = global.AIResponseParser.chatText(replyForParser).trim();
        }
        if (global.ChatHeartPolicy && typeof global.ChatHeartPolicy.extractMarkers === 'function') {
          var parsedFromReply = global.ChatHeartPolicy.extractMarkers(replyForParser);
          var combinedHearts = (parsedHeartMarkers.hearts || []).slice();
          (parsedFromReply.hearts || []).forEach(function (heart) {
            var value = String(heart || '').trim().slice(0, 200);
            if (value && combinedHearts.indexOf(value) < 0) combinedHearts.push(value);
          });
          parsedHeartMarkers = { text: String(parsedFromReply.text || '').trim(), hearts: combinedHearts };
        } else {
          parsedHeartMarkers.text = String(replyForParser || '').trim();
        }
      } catch (_) { parsedHeartMarkers = { text: fullText, hearts: [] }; }
      if (payment) parsedHeartMarkers.text = payment.type === 'transfer' ? '[转账]' : '[红包]';
      fullText = String(parsedHeartMarkers.text || '').trim();
      if (!streamResult.ok || !fullText) {
        var streamError = streamResult.error || {};
        // 保留 HTTP 状态以便区分 401 改钥 / 404 模型不存在 / 429 限流或额度；
        // 只落错误码，不保存服务商响应体，避免把敏感细节或密钥写进聊天记录。
        var failureCode = streamError.kind === 'http' && streamError.status
          ? 'HTTP_' + Number(streamError.status)
          : (streamError.kind || 'EMPTY_REPLY');
        if (streamResult.ok && !fullText) failureCode = 'EMPTY_REPLY';
        throw new Error(failureCode);
      }

      var ownerStillActive = generationOwnerActive(conversation, generationAccountId);
      // 群自动接话时模型可用 [群聊结束] 收尾：控制标记不作为可见消息落库。
      if (group && options.groupFollowup === true &&
          !String(fullText).replace(/\[群聊结束\]/g, '').trim()) {
        clearPaint(conversation, false);
        return null;
      }
      var invite = !special && allowInvite && (requestedCall || /\[发起语音通话\]\s*$/.test(fullText));
      if (invite && (current !== conversation || accountIdNow() !== generationAccountId ||
          history.some(function (m) { return m && m.inviteId === actionKey; }))) throw Error('CALL_UNAVAILABLE');
      fullText = fullText.replace(/\[发起语音通话\]/g,'').trim();
      if (!fullText && invite) fullText = '[通话邀请]';
      if (!fullText) throw Error('EMPTY_REPLY');
      if (global.ChatRegexPolicy) {
        fullText=global.ChatRegexPolicy.applySaved(fullText,global.localStorage).trim();
        if (!fullText) throw Error('EMPTY_REPLY');
      }
      var groupDirective = null;
      if (conversation.type === 'group' && group) {
        groupDirective = parseGroupReplyDirectives(fullText, group, speaker);
        fullText = groupDirective.text;
        if (!fullText) {
          if (groupDirective.privateMessage) {
            await saveGroupPrivateMessage(group, speaker, groupDirective.privateMessage);
          }
          if (groupDirective.actions.length) {
            applyQueuedGroupActions(group.id, speaker, groupDirective.actions);
          }
          if (options.groupFollowup === true) {
            clearPaint(conversation, false);
            return null;
          }
          if (groupDirective.privateMessage || groupDirective.actions.length) {
            clearPaint(conversation, false);
            return null;
          }
          throw Error('EMPTY_REPLY');
        }
      }
      var parsedRoleSticker = { text: fullText, stickers: [] };
      if (!group && !regenTarget && roleStickerCatalog.length && global.RoleStickerLibrary &&
          typeof global.RoleStickerLibrary.parseReply === 'function') {
        parsedRoleSticker = global.RoleStickerLibrary.parseReply(fullText, roleStickerCatalog, 1);
        fullText = parsedRoleSticker.text;
        if (!fullText && !(parsedRoleSticker.stickers || []).length) throw Error('EMPTY_REPLY');
      }
      var bubbleMode = speaker.replyBubbleMode || config.replyBubbleMode || 'auto';
      if (conversation.type === 'role') {
        var formalBubbleSettings = NS.chatSettings(conversation.id);
        if (formalBubbleSettings && formalBubbleSettings.bubbleMode) bubbleMode = formalBubbleSettings.bubbleMode;
      }
      var turnId = 'turn_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      var replyMeta = {
        naturalSplit: true,
        time: Date.now(),
        turnId: turnId
      };
      if (conversation.type === 'group') {
        replyMeta.name = speakerName;
        replyMeta.memberId = String(speaker.id);
      }
      var replies;
      if (special) {
        special.turnId = turnId;
        special.actionId = actionKey;
        replies = [special];
      } else if (moment) {
        if (!global.navigator.locks) throw Error('MOMENT_LOCK_UNAVAILABLE');
        var publication = await global.navigator.locks.request('maomao-moments-publish', function () {
          var author = findCharacter(generationCid);
          var latest = loadRaw(generationCid);
          if (!author || current !== conversation || accountIdNow() !== generationAccountId ||
              NS.chatSettings(generationCid).blocked || JSON.stringify(latest) !== JSON.stringify(history)) {
            throw Error('MOMENT_OWNER_CHANGED');
          }
          return NS.createMomentWithMedia({ actionId: actionKey, text: wire.text.trim(), authorId: generationCid,
            author: author.name || speakerName, avatar: author.avatar || author.avatarUrl || '' });
        });
        if (!publication.ok || accountIdNow() !== generationAccountId) throw Error('MOMENT_SAVE_FAILED');
        var post = publication.post;
        if (history.some(function (m) { return m && m.postId === post.id; })) throw Error('DUPLICATE_MOMENT');
        replies = [{ mid: uid('mid_'), role: 'assistant', type: 'momentShare', postId: post.id,
          text: post.content, excerpt: post.content, author: post.author, time: post.time, turnId: turnId }];
      } else if (payment) {
        var source = actionSource;
        if (!group && (NS.chatSettings(generationCid).blocked || !findCharacter(generationCid))) throw Error('ROLE_BLOCKED');
        if (!source || !source.mid || current !== conversation || accountIdNow() !== generationAccountId) {
          throw Error('PAYMENT_OWNER_CHANGED');
        }
        var paymentId = 'chat_' + JSON.stringify([generationCid, source.mid]);
        if (history.some(function (m) { return m && m.paymentId === paymentId; })) throw Error('DUPLICATE_PAYMENT');
        replies = [Object.assign({}, group ? { memberId: String(speaker.id), name: speakerName } : {}, payment, { mid: uid('mid_'), paymentId: paymentId,
          role: 'assistant', turnId: turnId, time: replyMeta.time, packetStatus: '待领取', opened: false })];
      } else if (!fullText && parsedRoleSticker.stickers.length && !regenTarget) {
        replies = [];
      } else if (global.ChatMessagePolicy && typeof global.ChatMessagePolicy.buildReplyMessages === 'function') {
        replies = global.ChatMessagePolicy.buildReplyMessages(fullText, bubbleMode, replyMeta);
      } else {
        replies = [{
          mid: uid('mid_'),
          turnId: turnId,
          bubbleIndex: 0,
          bubbleCount: 1,
          role: 'assistant',
          type: 'text',
          text: fullText,
          time: replyMeta.time
        }];
        if (conversation.type === 'group') {
          replies[0].name = speakerName;
          replies[0].memberId = String(speaker.id);
        }
      }
      if (parsedHeartMarkers.hearts.length) {
        var heartText = parsedHeartMarkers.hearts.join('\n').slice(0, 200);
        for (var hi = replies.length - 1; hi >= 0; hi--) {
          var heartReply = replies[hi];
          if (heartReply && (heartReply.role === 'assistant' || heartReply.role === 'received' || heartReply.role === 'ai') && (!heartReply.type || heartReply.type === 'text')) {
            heartReply.innerVoice = heartText;
            break;
          }
        }
      }
      if (!group && !regenTarget && parsedRoleSticker.stickers.length) {
        parsedRoleSticker.stickers.slice(0, 1).forEach(function (sticker) {
          if (!sticker || !sticker.stickerId) return;
          replies.push({
            mid: uid('mid_'),
            role: 'assistant',
            type: 'sticker',
            stickerId: String(sticker.stickerId),
            text: '[表情]',
            time: Date.now() + 1
          });
        });
      }
      replies.forEach(function (item) {
        if (item.translation && (!NS.needsChineseTranslation(item.text) ||
            item.translation.trim() === String(item.text).trim())) delete item.translation;
      });
      if (invite) replies[0].inviteId = actionKey;
      // 无论用户是否仍停留在本会话，成功响应都归属写回发起会话；不写当前新会话。
      if (regenTarget) {
        // 重玩：保留旧回复直到新回复成功；在同一历史版本上移除旧回复并写入新回复。
        if (!global.ChatHistoryAtomic || typeof global.ChatHistoryAtomic.replaceIfUnchanged !== 'function') {
          throw new Error('ATOMIC_HISTORY_UNAVAILABLE');
        }
        var expectedHistory = loadRaw(generationCid);
        var targetStill = expectedHistory.some(function (message) {
          return message && String(message.mid || '') === String(regenTarget.mid || '');
        });
        if (!targetStill) throw new Error('REPLAY_TARGET_CHANGED');
        var excludeMid = String(regenTarget.mid || '');
        var excludeTurn = regenTarget.turnId ? String(regenTarget.turnId) : '';
        var nextHistory = expectedHistory.filter(function (message) {
          if (!message) return false;
          if (excludeTurn && String(message.turnId || '') === excludeTurn) return false;
          return String(message.mid || '') !== excludeMid;
        }).concat(replies);
        var replaced = await global.ChatHistoryAtomic.replaceIfUnchanged(generationCid, expectedHistory, nextHistory);
        if (!replaced || replaced.ok === false) {
          throw new Error(replaced && replaced.error && replaced.error.code || 'HISTORY_WRITE_FAILED');
        }
      } else {
        if (payment || invite || moment || special) {
          var savedCard = await global.ChatHistoryAtomic.replaceIfUnchanged(generationCid, history, history.concat(replies));
          if (!savedCard || !savedCard.ok) throw Error('HISTORY_WRITE_FAILED');
        } else await appendMessages(generationCid, replies);
      }
      if (groupDirective) {
        if (groupDirective.privateMessage) {
          await saveGroupPrivateMessage(group, speaker, groupDirective.privateMessage);
        }
        if (groupDirective.actions.length) {
          applyQueuedGroupActions(group.id, speaker, groupDirective.actions);
        }
      }
      if (parsedHeartMarkers.hearts.length && global.ChatHeartPolicy && typeof global.ChatHeartPolicy.appendHearts === 'function') {
        try {
          var heartScopeId = String(conversation.id);
          var heartSpeakerId = group ? String(speaker.id) : String(conversation.id);
          global.ChatHeartPolicy.appendHearts(global.localStorage, {
            conversationId: heartScopeId,
            speakerId: heartSpeakerId,
            isGroupChat: !!group,
            legacyRoleId: group ? '' : String(conversation.id),
            turnId: String(turnId || '')
          }, parsedHeartMarkers.hearts, Date.now());
        } catch (_) { /* 心声历史为增量索引，失败不阻塞已落库正文 */ }
      }
      var lastReply = replies[replies.length - 1];
      if (!ownerStillActive) {
        // 不刷新当前会话：A 的后台落库不能清掉 B 正在显示的流式草稿。
        clearPaint(conversation, false);
        lastReply.backgrounded = true;
        return lastReply;
      }
      if (invite && NS.inviteCall && global.localStorage.getItem('call_dnd') !== 'true') NS.inviteCall(conversation, requestedCall, function () {
        return current === conversation && accountIdNow() === generationAccountId &&
          !NS.chatSettings(generationCid).blocked && !!findCharacter(generationCid);
      }, function (kind) {
        return appendMessages(generationCid, [{ mid: uid('mid_'), role: 'assistant', type: 'call', time: Date.now(),
          call: { type: kind, connected: false, duration: 0, text: '已拒绝' } }]).then(function () {
          if (current === conversation) NS.refresh();
        });
      });
      feedback('receive');
      clearPaint(conversation, true);
      return lastReply;
    } finally {
      busyCountByConversation[generationCid] = Math.max(0, (busyCountByConversation[generationCid] || 1) - 1);
      if (!busyCountByConversation[generationCid]) delete busyCountByConversation[generationCid];
      if (paintTimerByConversation[generationCid]) {
        global.clearTimeout(paintTimerByConversation[generationCid]);
        paintTimerByConversation[generationCid] = 0;
      }
      delete paintTextByConversation[generationCid];
      if (viewingConversation(generationCid)) { try { NS.refresh(); } catch (_) {} }
    }
  }

  // 群聊自动往返编排：一次用户发言只在群设置开启时追加角色接话，
  // 含首次回应在内硬顶 3 个角色回合；用户新发言或手动继续会开启新的一段。
  var GROUP_AUTO_TOTAL_HARD_LIMIT = 3;
  var groupChainToken = 0;

  function groupAutoExtraTurns(group) {
    var settings = resolveGroupSettings(group);
    if (settings.autoTalkEnabled !== true) return 0;
    if (Number.isFinite(Number(settings.autoTalkTotalRounds))) {
      var total = Math.round(Number(settings.autoTalkTotalRounds));
      return Math.max(0, Math.min(GROUP_AUTO_TOTAL_HARD_LIMIT, total) - 1);
    }
    return 0;
  }

  function groupCanAutoTalk(group) {
    if (!group || !Array.isArray(group.members)) return false;
    var now = Date.now();
    var speakers = group.members.filter(function (member) {
      if (!member || member.type === 'user' || member.isUser === true || String(member.id) === 'user' || String(member.id) === 'me') return false;
      return !isGroupMemberMuted(member, now);
    });
    return speakers.length >= 2;
  }

  function groupFollowupDelayMs(group) {
    var settings = resolveGroupSettings(group);
    var configured = Number(settings.autoTalkDelayMs);
    if (Number.isFinite(configured) && configured >= 0) return configured;
    return 800;
  }

  async function runGroupAutoFollowups(conversationId, token) {
    var generated = 0;
    var group = current && current.id === conversationId ? current.entity : findGroup(conversationId);
    var extra = groupAutoExtraTurns(group);
    if (extra <= 0 || !groupCanAutoTalk(group)) return 0;

    for (var depth = 1; depth <= extra; depth++) {
      if (token !== groupChainToken) break;
      if (!current || current.id !== conversationId || current.type !== 'group') break;

      var latest = findGroup(conversationId);
      if (latest) {
        group = latest;
        current.entity = latest;
      }
      if (groupAutoExtraTurns(group) < depth || !groupCanAutoTalk(group)) break;

      var delay = groupFollowupDelayMs(group);
      if (delay > 0) {
        await new Promise(function (resolve) { setTimeout(resolve, delay); });
      }
      if (token !== groupChainToken) break;
      if (!current || current.id !== conversationId || current.type !== 'group') break;

      try {
        var followup = await runGeneration({
          text: '',
          groupFollowup: true,
          groupAutoDepth: depth
        });
        // 模型输出 [群聊结束] 或本轮无可见正文时自然收尾，不报错、不硬聊。
        if (!followup) break;
        generated += 1;
        NS.refresh();
      } catch (error) {
        // 自动接话失败时保留此前已生成消息并停止连锁，不重复写用户消息。
        break;
      }
    }
    return generated;
  }

  NS.sendText = async function (text, options) {
    if (!current) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    text = String(text || '').trim();
    var conversationId = String(current.id);
    if (!text || isConversationBusy(conversationId)) {
      return { ok: false, code: isConversationBusy(conversationId) ? 'BUSY' : 'EMPTY' };
    }
    var chainToken = ++groupChainToken;

    var quote = options && options.quote ? options.quote : null;
    var senderIdentity = profile(current.type === 'group' ? (findGroup(current.id) || current.entity) : null);
    var userMessage = {
      mid: uid('mid_'),
      role: 'user',
      type: 'text',
      text: text,
      userName: senderIdentity.name,
      userMaskId: senderIdentity.maskId || '',
      time: Date.now()
    };
    if (quote && quote.mid) {
      userMessage.quote = {
        mid: quote.mid,
        text: quote.text,
        fromRole: quote.fromRole,
        authorName: quote.authorName
      };
    }

    try {
      await appendMessages(conversationId, [userMessage]);
      if (viewingConversation(conversationId)) {
        feedback('send');
        NS.refresh();
      }
    } catch (error) {
      return { ok: false, code: error.message || 'HISTORY_WRITE_FAILED' };
    }

    if (!aiConfig().apiKey) {
      toast('尚未配置 API Key，消息已保存');
      return { ok: true, persisted: true, reply: null, code: 'MISSING_API_KEY' };
    }

    try {
      var reply = await runGeneration({ text: text });
      // 用户已切到别的会话：回复已在 runGeneration 内写回原会话，不再驱动群自动连锁或当前 UI。
      if (reply && reply.backgrounded) {
        return { ok: true, persisted: true, backgrounded: true, conversationId: conversationId, reply: reply };
      }
      var groupFollowups = 0;
      if (reply && current && current.type === 'group' && chainToken === groupChainToken) {
        groupFollowups = await runGroupAutoFollowups(conversationId, chainToken);
      }
      if (reply && current && current.type === 'role' && String(current.id) === conversationId &&
          NS.chatSettings(conversationId).autoChat === true) {
        // 自动聊天：用户发送后若开启自动聊天，自动补一轮角色主动延续（不递归、可被新发送/切换会话取消）。
        global.setTimeout(function () {
          if (!current || String(current.id) !== conversationId || current.type !== 'role') return;
          if (isConversationBusy(conversationId)) return;
          runGeneration({ text: '', autoChat: true }).catch(function () {});
        }, 1500);
      }
      return { ok: true, persisted: true, reply: reply, groupFollowups: groupFollowups };
    } catch (error) {
      var reason = error && error.message || 'GENERATION_FAILED';
      // 账号切换等归属失效不是服务商失败：不写失败标记、不弹重试，避免污染新账号/新会话。
      if (error && error.ownershipStale) {
        return { ok: true, persisted: true, backgrounded: true, code: reason };
      }
      await markUserSendFailed(conversationId, userMessage.mid, reason);
      var stillOnOrigin = viewingConversation(conversationId);
      if (stillOnOrigin) NS.refresh();
      return {
        ok: false,
        persisted: true,
        code: reason,
        retryMid: userMessage.mid,
        backgrounded: !stillOnOrigin,
        silent: !stillOnOrigin
      };
    }
  };

  // 重试一条已落库但生成失败的用户消息：不新增用户气泡/历史，直接基于现有
  // 历史重新生成；成功追加助手回复后，再原子清除原失败标记。失败则保留/更新标记。
  NS.retryMessage = async function (mid) {
    if (!current) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    if (isConversationBusy(current.id)) return { ok: false, code: 'BUSY' };
    if (mid == null || String(mid) === '') return { ok: false, code: 'RETRY_TARGET_REQUIRED' };

    var conversationId = String(current.id);
    var target = loadRaw(conversationId).find(function (message) {
      return message && message.role === 'user' && String(message.mid) === String(mid);
    });
    if (!target) return { ok: false, code: 'RETRY_TARGET_NOT_FOUND' };
    if (!aiConfig().apiKey) return { ok: false, code: 'MISSING_API_KEY', retryMid: String(mid) };

    try {
      var reply = await runGeneration({ text: target.text || '', retryMid: String(mid) });
      if (reply && reply.backgrounded) {
        // 用户重试后切走：回复已写回原会话，按原会话 id 清除失败标记，不触碰当前会话。
        await clearUserSendFailed(conversationId, mid);
        return { ok: true, retryMid: String(mid), backgrounded: true, reply: reply };
      }
      // 助手回复已由 runGeneration 追加；这里基于最新历史清除失败标记，
      // commitMutation 内部重新读取并做版本校验，不会覆盖刚追加的回复。
      try {
        await commitMutation(mid, function (message) {
          if (message.sendFailed) {
            delete message.sendFailed;
            delete message.sendFailedReason;
            return true;
          }
          return false;
        });
      } catch (_) { /* 标记清理失败不影响已确认的回复落库；消息仍可再次重试。 */ }
      if (viewingConversation(conversationId)) NS.refresh();
      return { ok: true, retryMid: String(mid), reply: reply };
    } catch (error) {
      var reason = error && error.message || 'GENERATION_FAILED';
      if (error && error.ownershipStale) {
        return { ok: true, backgrounded: true, code: reason, retryMid: String(mid) };
      }
      await markUserSendFailed(conversationId, mid, reason);
      var stillOnOrigin = viewingConversation(conversationId);
      if (stillOnOrigin) NS.refresh();
      return {
        ok: false,
        code: reason,
        retryMid: String(mid),
        backgrounded: !stillOnOrigin,
        silent: !stillOnOrigin
      };
    }
  };

  // 重玩上一条（或指定 mid）AI 回复：不新增用户消息；新回复成功落库后才替换旧回复。
  NS.regenerateReply = async function (mid) {
    if (!current) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    if (isConversationBusy(current.id)) return { ok: false, code: 'BUSY' };
    var conversationId = String(current.id);
    var history = loadRaw(conversationId);
    var target = null;
    if (mid != null && String(mid) !== '') {
      target = history.find(function (message) {
        return message && String(message.mid || '') === String(mid);
      }) || null;
    } else {
      for (var i = history.length - 1; i >= 0; i -= 1) {
        var candidate = history[i];
        if (candidate && (candidate.role === 'assistant' || candidate.role === 'received' || candidate.role === 'ai') &&
            candidate.hiddenInV21 !== true) { target = candidate; break; }
      }
    }
    if (!target) return { ok: false, code: 'NO_REPLY_TO_REPLAY' };
    if (target.role !== 'assistant' && target.role !== 'received' && target.role !== 'ai') {
      return { ok: false, code: 'INVALID_REPLAY_TARGET' };
    }
    if (!aiConfig().apiKey) return { ok: false, code: 'MISSING_API_KEY' };
    var lastUserText = '';
    var targetIndex = history.indexOf(target);
    for (var j = Math.max(0, targetIndex - 1); j >= 0; j -= 1) {
      var previous = history[j];
      if (previous && (previous.role === 'user' || previous.from === 'me') && previous.type !== 'system' && previous.type !== 'sys') {
        lastUserText = messagePlainText(previous) || '';
        break;
      }
    }
    try {
      var reply = await runGeneration({ text: lastUserText, regenTargetMid: String(target.mid || '') });
      if (reply && reply.backgrounded) {
        return { ok: true, reply: reply, backgrounded: true };
      }
      return { ok: true, reply: reply };
    } catch (error) {
      clearPaint(current && String(current.id) === conversationId ? current : { id: conversationId }, false);
      if (viewingConversation(conversationId)) NS.refresh();
      var code = error && error.message || 'REPLAY_FAILED';
      if (error && error.ownershipStale) return { ok: true, backgrounded: true, code: code };
      return { ok: false, code: code };
    }
  };

  // 群聊达到自动上限后，由用户手动“继续生成”：追加一条角色接话。
  // 手动触发是新的一段，不依赖 autoTalkEnabled，也不在此再次自动连锁。
  NS.continueGroup = async function () {
    if (!current || current.type !== 'group') return { ok: false, code: 'NOT_GROUP' };
    if (isConversationBusy(current.id)) return { ok: false, code: 'BUSY' };
    if (!aiConfig().apiKey) return { ok: false, code: 'MISSING_API_KEY' };
    var conversationId = String(current.id);
    var token = ++groupChainToken;
    try {
      var reply = await runGeneration({
        text: '',
        groupFollowup: true,
        manualContinue: true,
        groupAutoDepth: 1
      });
      if (reply && reply.backgrounded) {
        return { ok: true, persisted: true, backgrounded: true, reply: reply };
      }
      if (token !== groupChainToken) return { ok: false, code: 'SUPERSEDED' };
      if (viewingConversation(conversationId)) NS.refresh();
      return { ok: true, persisted: true, reply: reply };
    } catch (error) {
      if (error && error.ownershipStale) {
        return { ok: true, backgrounded: true, code: error.message };
      }
      if (viewingConversation(conversationId)) NS.refresh();
      return {
        ok: false,
        code: error && error.message || 'GROUP_CONTINUE_FAILED',
        backgrounded: !viewingConversation(conversationId),
        silent: !viewingConversation(conversationId)
      };
    }
  };

  var outgoingAllowedFields = [
    'type', 'text', 'duration', 'transcript', 'photo', 'photoAssetId', 'file', 'location', 'coord',
    'userName', 'userMaskId',
    'amount', 'packetStatus', 'opened', 'card', 'cardId', 'cardName', 'title', 'address',
    'lat', 'lng', 'name', 'memberId', 'quote', 'stickerId', 'voiceDuration', 'call',
    'options', 'entries', 'vote', 'closed', 'poll', 'chain', 'gift', 'anniversary',
    'accepted', 'date', 'daysText', 'due', 'note', 'done', 'author', 'excerpt', 'outcome',
    'music', 'trackName', 'artist', 'inviteId', 'status'
  ];

  function clonePlainData(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch (_) { return undefined; }
  }

  // 正式消息模型：投票/接龙复用旧产品 group_poll/group_chain 的 poll/chain 结构，
  // 礼物/纪念日/音乐/旁白等使用专用字段落盘；视图映射在 toViewMessage 中完成。
  function normalizeOutgoingMessage(partial) {
    var inputType = String(partial.type || 'text');
    var reservedMid = typeof partial.mid === 'string' && /^mid_[a-z0-9_-]{6,}$/i.test(partial.mid) ? partial.mid : '';
    var message = { mid: reservedMid || uid('mid_'), role: 'user', from: 'me', type: 'text', time: Date.now() };
    var senderIdentity = profile(current && current.type === 'group' ? (findGroup(current.id) || current.entity) : null);
    message.userName = senderIdentity.name;
    if (senderIdentity.maskId) message.userMaskId = senderIdentity.maskId;
    outgoingAllowedFields.forEach(function (field) {
      if (partial[field] === undefined) return;
      var value = partial[field];
      if (value && typeof value === 'object') value = clonePlainData(value);
      if (value !== undefined) message[field] = value;
    });
    if (inputType === 'poll' || inputType === 'group_poll') {
      var srcPoll = partial.poll && typeof partial.poll === 'object' ? partial.poll : {};
      var question = String(srcPoll.question || partial.text || '').trim();
      var rawOptions = Array.isArray(srcPoll.options) ? srcPoll.options :
        (Array.isArray(partial.options) ? partial.options : []);
      var options = rawOptions.map(function (option) { return String(option == null ? '' : option).trim(); }).filter(Boolean);
      if (!question) return { ok: false, code: 'INVALID_POLL_QUESTION' };
      if (options.length < 2 || options.length > 8 || new Set(options).size !== options.length ||
          options.some(function (option) { return option.length > 80; })) {
        return { ok: false, code: 'INVALID_POLL_OPTIONS' };
      }
      var votes = srcPoll.votes && typeof srcPoll.votes === 'object' ? clonePlainData(srcPoll.votes) || {} : {};
      if (!Object.keys(votes).length && Number.isInteger(partial.vote) && partial.vote >= 0) votes.__user = partial.vote;
      message.type = 'group_poll';
      message.poll = { question: question, options: options, votes: votes, closed: srcPoll.closed === true || partial.closed === true };
      message.text = '[群投票] ' + question;
      message.vote = Number.isInteger(votes.__user) ? votes.__user : -1;
      message.closed = message.poll.closed;
      return { ok: true, message: message };
    }
    if (inputType === 'chain' || inputType === 'group_chain') {
      var srcChain = partial.chain && typeof partial.chain === 'object' ? partial.chain : {};
      var chainTitle = String(srcChain.title || partial.text || '').trim();
      if (!chainTitle) return { ok: false, code: 'INVALID_CHAIN_TITLE' };
      var rawEntries = Array.isArray(srcChain.entries) ? srcChain.entries :
        (Array.isArray(partial.entries) ? partial.entries : []);
      var entries = [];
      rawEntries.forEach(function (entry) {
        if (typeof entry === 'string') {
          var textOnly = entry.trim();
          if (textOnly) entries.push({ name: profile().name || '我', text: textOnly.slice(0, 160) });
          return;
        }
        if (!entry || typeof entry !== 'object') return;
        var entryText = String(entry.text || '').trim();
        if (!entryText) return;
        entries.push({
          name: String(entry.name || entry.authorName || profile().name || '我'),
          memberId: String(entry.memberId || (entry.byMe === true ? 'user' : '')),
          byMe: entry.byMe === true || entry.memberId === 'user',
          text: entryText.slice(0, 160)
        });
      });
      message.type = 'group_chain';
      message.chain = { title: chainTitle, entries: entries, closed: srcChain.closed === true || partial.closed === true };
      message.text = '[群接龙] ' + chainTitle;
      message.closed = message.chain.closed;
      return { ok: true, message: message };
    }
    if (inputType === 'gift') {
      var giftSrc = partial.gift && typeof partial.gift === 'object' ? partial.gift : {};
      var giftName = String(giftSrc.name || giftSrc.title || partial.text || '').trim();
      if (!giftName) return { ok: false, code: 'INVALID_GIFT_NAME' };
      message.type = 'gift';
      message.gift = Object.assign({}, giftSrc, {
        name: giftName,
        tag: String(giftSrc.tag || giftName),
        message: String(giftSrc.message || '')
      });
      message.text = '[礼物] ' + giftName;
      message.accepted = partial.accepted === true;
      return { ok: true, message: message };
    }
    if (inputType === 'anniversary') {
      var anniSrc = partial.anniversary && typeof partial.anniversary === 'object' ? partial.anniversary : {};
      var anniName = String(anniSrc.name || anniSrc.text || partial.text || '').trim();
      var anniDate = String(anniSrc.date || partial.date || '').trim();
      if (!anniName || !anniDate) return { ok: false, code: 'INVALID_ANNIVERSARY' };
      message.type = 'anniversary';
      message.anniversary = {
        name: anniName,
        date: anniDate,
        daysText: String(anniSrc.daysText || partial.daysText || '')
      };
      message.text = '[纪念日] ' + anniName + ' · ' + anniDate;
      return { ok: true, message: message };
    }
    if (inputType === 'music' || inputType === 'musicShare' || inputType === 'music_invite') {
      var musicSrc = partial.music && typeof partial.music === 'object' ? partial.music : {};
      var trackName = String(musicSrc.trackName || musicSrc.name || partial.trackName || partial.text || '').trim();
      if (!trackName) return { ok: false, code: 'INVALID_MUSIC_TRACK' };
      var artistName = String(musicSrc.artist || partial.artist || '').trim();
      var rawType = inputType === 'music_invite' || musicSrc.inviteId || partial.inviteId ? 'music_invite' : 'music';
      message.type = rawType;
      message.music = {
        inviteId: String(musicSrc.inviteId || partial.inviteId || ''),
        trackId: String(musicSrc.trackId || ''),
        trackName: trackName,
        artist: artistName,
        status: String(musicSrc.status || partial.status || (rawType === 'music_invite' ? 'pending' : ''))
      };
      message.text = (rawType === 'music_invite' ? '一起听歌 · 《' : '分享歌曲 · 《') + trackName + '》' + (artistName ? ' — ' + artistName : '');
      return { ok: true, message: message };
    }
    if (inputType === 'narration') {
      var narrationText = String(partial.text || '').trim();
      if (!narrationText) return { ok: false, code: 'INVALID_NARRATION' };
      message.type = 'narration';
      message.text = narrationText;
      return { ok: true, message: message };
    }
    message.type = inputType === 'musicShare' ? 'music' : inputType;
    return { ok: true, message: message };
  }

  NS.appendOutgoing = async function (partial) {
    if (!current) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    partial = partial && typeof partial === 'object' ? partial : {};
    var normalized = normalizeOutgoingMessage(partial);
    if (!normalized.ok) return normalized;
    var message = normalized.message;
    if (!message.text && message.type === 'voice') {
      message.text = String(message.duration || message.voiceDuration || 0) + ' SEC';
    }
    try {
      await appendMessages(current.id, [message]);
      NS.refresh();
      return { ok: true, message: message };
    } catch (error) {
      return { ok: false, code: error.message || 'HISTORY_WRITE_FAILED' };
    }
  };

  // 第四轮：红包/转账领取状态持久化（原子写回 chat_history，刷新/重进后保持一致；重复领取直接拒绝）
  NS.receivePayment = async function (mid) {
    var owner = current, account = accountIdNow();
    if (!owner || !['role','group'].includes(owner.type) || !global.navigator.locks || !global.WalletLedger) return false;
    return global.navigator.locks.request('maomao-wallet-workData-v1', async function () {
      if (current !== owner || accountIdNow() !== account) return false;
      var list = loadRaw(owner.id);
      var card = list.find(function (m) { return m && m.mid === mid; });
      if (!card || !card.paymentId || card.opened || card.role !== 'assistant' ||
          !['packet','transfer'].includes(card.type)) return false;
      if (owner.type === 'group' && (card.type !== 'packet' || !card.memberId ||
          !groupMemberList(findGroup(owner.id)).some(function (member) { return String(member.id) === card.memberId; }))) return false;
      var receipt = global.WalletLedger.receiveUnderLock(global.localStorage, {
        paymentId: card.paymentId, conversationId: String(owner.id), role: card.role,
        kind: card.type === 'packet' ? 'redpacket' : 'transfer',
        amount: card.amount, note: card.text, now: Date.now()
      });
      if (!receipt.ok) return false;
      // The ledger deduplicates retries if the history compare-and-swap fails.
      var next = list.slice();
      next[next.indexOf(card)] = Object.assign({}, card, { opened: true, packetStatus: '已领取' });
      next.push({ mid: uid('mid_'), role: 'system', type: 'sys', time: Date.now(),
        text: '[ 你已领取 ' + (card.name || owner.name) + ' 的模拟' + (card.type === 'packet' ? '红包' : '转账') + ' ]' });
      var saved = await global.ChatHistoryAtomic.replaceIfUnchanged(owner.id, list, next);
      if (current === owner && accountIdNow() === account) NS.refresh();
      return !!(saved && saved.ok);
    });
  };

  NS.markPacketOpened = async function (mid) {
    if (!current || mid == null) return { ok: false, code: 'NO_TARGET_MESSAGE' };
    var name = current.name;
    var result = await commitMutation(mid, function (message) {
      if (!message || (message.type !== 'packet' && message.type !== 'transfer')) return false;
      if (message.opened || message.paymentId) return false;
      message.opened = true;
      if (message.packetStatus === '待领取' || !message.packetStatus) message.packetStatus = '已领取';
      return true;
    });
    if (result && result.ok) {
      try {
        await appendMessages(current.id, [{ mid: uid('mid_'), role: 'system', type: 'sys', text: '[ 你已领取 ' + name + ' 的模拟红包 ]', time: Date.now() }]);
        NS.refresh();
      } catch (_) {}
    }
    return result;
  };

  // 专用富消息状态写回：投票/接龙/待办/礼物签收均原子写入正式聊天记录。
  NS.votePoll = function (mid, optionIndex) {
    optionIndex = Number(optionIndex);
    return commitMutation(mid, function (message) {
      if (!message || (message.type !== 'group_poll' && message.type !== 'poll')) return false;
      var poll = message.poll && typeof message.poll === 'object' ? message.poll : null;
      if (!poll) {
        poll = {
          question: String(message.text || ''),
          options: Array.isArray(message.options) ? message.options.slice() : [],
          votes: {},
          closed: message.closed === true
        };
        message.poll = poll;
      }
      if (poll.closed === true || message.closed === true) return false;
      if (!Array.isArray(poll.options) || !Number.isInteger(optionIndex) ||
          optionIndex < 0 || optionIndex >= poll.options.length) return false;
      if (!poll.votes || typeof poll.votes !== 'object') poll.votes = {};
      var previous = Number.isInteger(poll.votes.__user) ? poll.votes.__user : -1;
      poll.votes.__user = previous === optionIndex ? -1 : optionIndex;
      message.vote = poll.votes.__user;
      return true;
    });
  };

  NS.joinChain = function (mid, text) {
    text = String(text == null ? '' : text).trim().slice(0, 160);
    if (!text) return Promise.resolve({ ok: false, code: 'EMPTY_CHAIN_ENTRY' });
    return commitMutation(mid, function (message) {
      if (!message || (message.type !== 'group_chain' && message.type !== 'chain')) return false;
      var chain = message.chain && typeof message.chain === 'object' ? message.chain : null;
      if (!chain) {
        chain = message.chain = {
          title: String(message.text || ''),
          entries: Array.isArray(message.entries) ? message.entries.slice() : [],
          closed: message.closed === true
        };
      }
      if (chain.closed === true) return false;
      if (!Array.isArray(chain.entries)) chain.entries = [];
      var selfIndex = chain.entries.findIndex(function (entry) {
        return entry && typeof entry === 'object' && (entry.byMe === true || entry.memberId === 'user');
      });
      if (selfIndex >= 0) {
        chain.entries[selfIndex].text = text;
        chain.entries[selfIndex].byMe = true;
        chain.entries[selfIndex].memberId = 'user';
        if (!chain.entries[selfIndex].name) chain.entries[selfIndex].name = profile().name || '我';
      } else {
        chain.entries.push({ name: profile().name || '我', memberId: 'user', byMe: true, text: text });
      }
      return true;
    });
  };

  NS.closeInteraction = function (mid) {
    return commitMutation(mid, function (message) {
      if (!message) return false;
      if (message.type === 'group_poll' || message.type === 'poll') {
        if (message.poll && typeof message.poll === 'object') message.poll.closed = true;
        message.closed = true;
        return true;
      }
      if (message.type === 'group_chain' || message.type === 'chain') {
        if (message.chain && typeof message.chain === 'object') message.chain.closed = true;
        message.closed = true;
        return true;
      }
      return false;
    });
  };

  NS.toggleTodo = function (mid) {
    return commitMutation(mid, function (message) {
      if (!message || message.type !== 'todo') return false;
      var items = message.todo && Array.isArray(message.todo.items) ? message.todo.items : null;
      var wasDone = message.done === true || (!!items && items.length > 0 &&
        items.every(function (item) { return !!(item && item.done); }));
      var nextDone = !wasDone;
      message.done = nextDone;
      if (items) items.forEach(function (item) { if (item && typeof item === 'object') item.done = nextDone; });
      message.todoDoneAt = Date.now();
      return true;
    });
  };

  NS.acceptGift = function (mid) {
    return commitMutation(mid, function (message) {
      if (!message || (message.type !== 'gift' && message.type !== 'family')) return false;
      if (message.accepted === true) return false;
      message.accepted = true;
      message.acceptedAt = Date.now();
      return true;
    });
  };

  NS.forwardMessage = async function (sourceMid, targetId) {
    if (!current) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    targetId = String(targetId == null ? '' : targetId);
    if (!targetId) return { ok: false, code: 'FORWARD_TARGET_REQUIRED' };
    if (targetId === String(current.id)) return { ok: false, code: 'FORWARD_SAME_CONVERSATION' };
    var contacts = NS.listContacts();
    var known = (contacts.roles || []).concat(contacts.groups || []).some(function (contact) {
      return contact && String(contact.id) === targetId;
    });
    if (!known) return { ok: false, code: 'FORWARD_TARGET_NOT_FOUND' };
    var source = loadRaw(current.id).find(function (message) {
      return message && String(message.mid) === String(sourceMid);
    });
    if (!source || source.hiddenInV21 === true) return { ok: false, code: 'FORWARD_SOURCE_NOT_FOUND' };
    var interactive = ['packet', 'transfer', 'groupInvite', 'group_poll', 'poll', 'group_chain', 'chain',
      'gift', 'family', 'gameResult', 'todo', 'privateHint'];
    var copy;
    if (interactive.indexOf(source.type) >= 0) {
      var plain = '';
      if (source.type === 'packet') plain = '[ 红包 ] ' + String(source.text || '');
      else if (source.type === 'transfer') plain = '[ 转账 ] ' + String(source.text || '');
      else if (source.type === 'group_poll' || source.type === 'poll') plain = messagePlainText(source);
      else if (source.type === 'group_chain' || source.type === 'chain') plain = messagePlainText(source);
      else if (source.type === 'gift' || source.type === 'family') plain = '[ 礼物 ] ' + String((source.gift && source.gift.name) || source.text || '');
      else if (source.type === 'gameResult') plain = '[ 游戏结果 ] ' + String(source.text || '');
      else if (source.type === 'todo') plain = messagePlainText(source);
      else if (source.type === 'privateHint') plain = '[ 群成员私聊 ] ' + String(source.text || '');
      else plain = messagePlainText(source) || '[ 消息 ]';
      copy = { type: 'text', text: plain };
    } else {
      copy = clonePlainData(source) || { type: 'text', text: messagePlainText(source) };
      delete copy.mid; delete copy.time; delete copy.role; delete copy.from;
      ['hiddenInV21', 'favorite', 'favoritedAt', 'translation', 'translationLanguage', 'translationHidden',
        'translationAt', 'innerVoice', 'heartCleared', 'sendFailed', 'sendFailedReason', 'retriedAt', 'editedAt', 'recalledAt',
        'turnId', 'bubbleIndex', 'bubbleCount', 'senderName', 'senderId', 'sendState', 'delivery',
        'packetStatus', 'opening', 'opened', 'memberId', 'meta'].forEach(function (key) { delete copy[key]; });
    }
    copy.mid = uid('mid_');
    copy.role = 'user';
    copy.from = 'me';
    copy.time = Date.now();
    copy.forwarded = true;
    try {
      await appendMessages(targetId, [copy]);
      return { ok: true, targetId: targetId, message: copy };
    } catch (error) {
      return { ok: false, code: error.message || 'FORWARD_WRITE_FAILED' };
    }
  };

  NS.generate = async function () {
    if (!current) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    if (!aiConfig().apiKey) return { ok: false, code: 'MISSING_API_KEY' };
    try {
      var reply = await runGeneration({ text: '' });
      return { ok: true, reply: reply };
    } catch (error) {
      NS.refresh();
      return { ok: false, code: error.message || 'GENERATION_FAILED' };
    }
  };

  NS.isBusy = function (id) {
    var key = id != null ? String(id) : (current && current.id);
    return isConversationBusy(key);
  };
})(window);
