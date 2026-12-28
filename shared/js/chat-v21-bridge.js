/*
 * R21/R34 原件直接移植桥接层。
 * 只负责：真实只读数据装配、路由、会话状态持久化、桌面返回和视口适配。
 * 不复制/重写原件 CSS 与页面结构；尚未接通的写操作明确提示接口缺口。
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var isR21 = /\/chat\/v21\/r21\.html(?:[?#]|$)/.test(location.pathname + location.search);
  var isR34 = /\/chat\/v21\/home\.html(?:[?#]|$)/.test(location.pathname + location.search);

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null || raw === '') return fallback;
      var value = JSON.parse(raw);
      return value == null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  // Parse only the last maxItems elements of a JSON array string.
  // Conversation previews need the last message and the chat page needs the
  // last 200; full JSON.parse of every history on entry scales with total
  // stored messages. Backward scan: string state is decided by backslash
  // parity (valid for JSON), depth tracking finds top-level element starts.
  // Returns { items, complete } or null; any doubt falls back to full parse.
  function parseArrayTail(raw, maxItems) {
    if (typeof raw !== 'string' || maxItems <= 0) return null;
    var i = raw.length - 1;
    while (i >= 0 && (raw[i] === ' ' || raw[i] === '\n' || raw[i] === '\r' || raw[i] === '\t')) i -= 1;
    if (i < 1 || raw[i] !== ']') return null;
    var end = i;
    i -= 1;
    var depth = 0;
    var inString = false;
    var elements = 0;
    var start = -1;
    var complete = false;
    function isEscaped(pos) {
      var bs = 0;
      for (var j = pos - 1; j >= 0 && raw[j] === '\\'; j -= 1) bs += 1;
      return bs % 2 === 1;
    }
    for (; i >= 0; i -= 1) {
      var c = raw[i];
      if (inString) {
        if (c === '"' && !isEscaped(i)) {
          inString = false;
          if (depth === 0) {
            elements += 1;
            if (elements >= maxItems) { start = i; break; }
          }
        }
        continue;
      }
      if (c === '"') { inString = true; continue; }
      if (c === '}' || c === ']') { depth += 1; continue; }
      if (c === '{' || c === '[') {
        if (depth === 0) {
          if (c === '[') { start = i + 1; complete = true; break; }
          return null;
        }
        depth -= 1;
        if (depth === 0) {
          elements += 1;
          if (elements >= maxItems) { start = i; break; }
        }
        continue;
      }
      if (depth === 0 && c !== ',' && c !== ' ' && c !== '\n' && c !== '\r' && c !== '\t') {
        var k = i;
        while (k >= 0 && ',[]{} \n\r\t'.indexOf(raw[k]) < 0) k -= 1;
        elements += 1;
        if (elements >= maxItems) { start = k + 1; break; }
        i = k + 1;
      }
    }
    if (start < 0) return null;
    // Reject truncated/corrupt storage that merely ends at a nested close:
    // the value must start with '[', and an incomplete tail must begin right
    // after a top-level comma (or be the first element, i.e. actually
    // complete). E.g. '[[1,2]' (missing outer ']') must fall back, not
    // return the pseudo-tail [1,2].
    var first = 0;
    while (first < raw.length && (raw[first] === ' ' || raw[first] === '\n' || raw[first] === '\r' || raw[first] === '\t')) first += 1;
    if (raw[first] !== '[') return null;
    if (!complete) {
      var prev = start - 1;
      while (prev >= 0 && (raw[prev] === ' ' || raw[prev] === '\n' || raw[prev] === '\r' || raw[prev] === '\t')) prev -= 1;
      if (prev === first) complete = true;
      else if (raw[prev] !== ',') return null;
    } else if (start - 1 !== first) {
      // Scan stopped at a '[' that is not the array opener (corrupt prefix).
      return null;
    }
    var slice = raw.slice(start, end).trim();
    if (!slice) return { items: [], complete: true };
    try {
      var items = JSON.parse('[' + slice + ']');
      if (!Array.isArray(items) || items.length > maxItems) return null;
      if (!complete && items.length < maxItems) return null;
      return { items: items, complete: complete };
    } catch (error) {
      return null;
    }
  }

  // Last maxItems entries of a stored JSON array, or null when the stored
  // value is not a parseable array tail (caller decides the fallback).
  function readArrayTail(key, maxItems) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null || raw === '') return { items: [], complete: true };
      return parseArrayTail(raw, maxItems);
    } catch (error) {
      return null;
    }
  }

  function text(value) {
    if (value == null) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
      return value.map(function (part) {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        if (part && typeof part.content === 'string') return part.content;
        return '';
      }).filter(Boolean).join('');
    }
    if (typeof value === 'object') {
      if (typeof value.text === 'string') return value.text;
      if (typeof value.content === 'string') return value.content;
      if (value.content != null) return text(value.content);
    }
    return '';
  }

  function avatarOf(item) {
    if (!item || typeof item !== 'object') return '';
    var fields = ['avatar', 'avatarUrl', 'avatar_url', 'portrait', 'cover', 'photo'];
    for (var i = 0; i < fields.length; i += 1) {
      var value = item[fields[i]];
      if (typeof value === 'string' && /^(?:data:image\/|https?:\/\/|\/|\.\/|\.\.\/)/i.test(value)) {
        return value;
      }
    }
    return '';
  }

  function timeOf(value) {
    if (!value) return '';
    var date;
    if (typeof value === 'number') {
      date = new Date(value < 1e12 ? value * 1000 : value);
    } else {
      date = new Date(value);
    }
    if (Number.isNaN(date.getTime())) return '';
    var now = new Date();
    var sameDay = date.toDateString() === now.toDateString();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    if (sameDay) return pad(date.getHours()) + ':' + pad(date.getMinutes());
    return (date.getMonth() + 1) + '.' + date.getDate();
  }

  function lastHistoryMessage(id) {
    if (!id) return null;
    // Preview only needs the newest displayable message; parse the tail and
    // fall back to the full history only when the tail has none.
    var tail = readArrayTail('chat_history_' + id, 20);
    var list = tail ? tail.items : readJSON('chat_history_' + id, []);
    if (!Array.isArray(list)) return null;
    var found = scanLastMessage(list);
    if (found) return found;
    if (tail && !tail.complete) {
      // Tail held only system/date/empty rows; the preview may be older.
      var full = readJSON('chat_history_' + id, []);
      if (Array.isArray(full)) return scanLastMessage(full);
    }
    return null;
  }

  function scanLastMessage(list) {
    for (var i = list.length - 1; i >= 0; i -= 1) {
      var message = list[i];
      if (!message || message.type === 'date' || message.type === 'system') continue;
      var content = text(message.content || message.text || message.message);
      if (content) {
        return {
          text: content.replace(/\s+/g, ' ').trim(),
          time: timeOf(message.timestamp || message.time || message.createdAt || message.date)
        };
      }
    }
    return null;
  }

  function historyForR21(id) {
    var tail = readArrayTail('chat_history_' + id, 200);
    var full = tail ? null : readJSON('chat_history_' + id, []);
    var list = tail ? tail.items : (Array.isArray(full) ? full.slice(-200) : []);
    if (!Array.isArray(list)) return [];
    return list.map(function (message) {
      if (!message || typeof message !== 'object') return null;
      if (message.type === 'date') {
        return { type: 'date', text: text(message.text || message.content) };
      }
      if (message.type === 'system' || message.role === 'system') {
        return { type: 'sys', text: text(message.text || message.content) };
      }
      var role = String(message.role || message.sender || message.from || '').toLowerCase();
      var fromMe = message.from === 'me' || role === 'user' || role === 'me' || message.isSelf === true;
      var result = {
        from: fromMe ? 'me' : 'them',
        text: text(message.content || message.text || message.message)
      };
      if (!result.text) result.text = '[ 非文本消息 ]';
      var time = timeOf(message.timestamp || message.time || message.createdAt || message.date);
      if (time) result.meta = time;
      return result;
    }).filter(Boolean);
  }

  function hiddenIds(key) {
    var list = readJSON(key, []);
    return new Set(Array.isArray(list) ? list.map(String) : []);
  }

  function buildConversations() {
    var characters = readJSON('ai_custom_characters', []);
    var groups = readJSON('phone_groups', []);
    var hiddenRoles = hiddenIds('hidden_chat_dialog_ids');
    var hiddenGroups = hiddenIds('hidden_chat_group_ids');
    var rows = [];
    var flags = {};
    var meta = {};
    var avatars = new Map();

    function add(item, type) {
      if (!item || item.id == null || !item.name) return;
      var id = String(item.id);
      var hidden = type === 'group' ? hiddenGroups.has(id) : hiddenRoles.has(id);
      if (hidden) return;

      var history = lastHistoryMessage(id);
      var pinned = localStorage.getItem('chat_pin_' + id) === 'true';
      var explicitUnread = localStorage.getItem('r91_unread_' + id);
      var unread = explicitUnread == null ? false : explicitUnread === '1';
      var avatar = avatarOf(item);
      var avatarKey = avatar ? 'v21-avatar:' + id : '';
      if (avatar) avatars.set(avatarKey, avatar);

      flags[id] = { pinned: pinned, unread: unread, deleted: false };
      meta[id] = { type: type, name: String(item.name), avatar: avatar };
      rows.push([
        String(item.name),
        (history && history.time) || '',
        (history && history.text) || '暂无消息',
        avatarKey,
        unread,
        id,
        type
      ]);
    }

    (Array.isArray(characters) ? characters : []).forEach(function (item) { add(item, 'role'); });
    (Array.isArray(groups) ? groups : []).forEach(function (item) { add(item, 'group'); });

    rows.sort(function (a, b) {
      return Number(!!flags[b[5]].pinned) - Number(!!flags[a[5]].pinned);
    });

    return { rows: rows, flags: flags, meta: meta, avatars: avatars };
  }

  var conversationData = isR34 ? buildConversations() : { rows: [], flags: {}, meta: {}, avatars: new Map() };
  window.__MAO_V21_CONVERSATIONS__ = conversationData.rows;
  window.__MAO_V21_FLAGS__ = conversationData.flags;
  window.__MAO_V21_META__ = conversationData.meta;
  window.__MAO_V21_AVATARS__ = conversationData.avatars;

  if (isR21) {
    var chatId = params.get('chat') || params.get('id') || '';
    var chatName = params.get('name') || '';
    var chatType = params.get('type') || '';
    if (chatId && !chatName) {
      var roleList = readJSON('ai_custom_characters', []);
      var matchedRole = Array.isArray(roleList) ? roleList.find(function (item) {
        return item && String(item.id) === String(chatId);
      }) : null;
      if (matchedRole) {
        chatName = String(matchedRole.name || matchedRole.nickname || matchedRole.title || chatId);
        chatType = 'role';
      } else {
        var groupList = readJSON('phone_groups', []);
        var matchedGroup = Array.isArray(groupList) ? groupList.find(function (item) {
          return item && String(item.id) === String(chatId);
        }) : null;
        if (matchedGroup) {
          chatName = String(matchedGroup.groupName || matchedGroup.name || matchedGroup.title || chatId);
          chatType = 'group';
        }
      }
    }
    window.__MAO_V21_CHAT_ID__ = chatId;
    window.__MAO_V21_CHAT_NAME__ = chatName;
    window.__MAO_V21_CHAT_TYPE__ = chatType || 'role';
    window.__MAO_V21_INITIAL_MESSAGES__ = chatId ? historyForR21(chatId) : [];
    if (!chatId && !params.get('page') && !params.get('action')) {
      location.replace('home.html');
    }
  }

  function myProfile() {
    var profile = readJSON('myProfile', {});
    return profile && typeof profile === 'object' ? profile : {};
  }

  function installKeyboardAdapter() {
    var viewport = window.visualViewport;
    var phone = document.getElementById('phone');
    if (!phone) return;

    var meta = document.querySelector('meta[name="viewport"]');
    if (meta && !/interactive-widget=/.test(meta.content)) {
      meta.setAttribute('content', meta.content + ',interactive-widget=resizes-content');
    }

    var style = document.createElement('style');
    style.textContent = [
      '.phone[data-v21-keyboard="open"]{',
      'position:fixed!important;left:50%!important;top:var(--v21-vv-offset,0px)!important;',
      'transform:translateX(-50%)!important;width:100%!important;max-width:430px!important;',
      'height:var(--v21-vh,100dvh)!important;max-height:none!important;',
      '}',
      '.phone[data-v21-keyboard="open"] .scroll,.phone[data-v21-keyboard="open"] .stream{',
      'padding-bottom:12px!important;',
      '}'
    ].join('');
    document.head.appendChild(style);

    var restoreTimer = 0;
    function sync() {
      if (!viewport) return;
      var keyboardHeight = window.innerHeight - viewport.height - viewport.offsetTop;
      var open = keyboardHeight > 80;
      window.clearTimeout(restoreTimer);
      if (open) {
        phone.setAttribute('data-v21-keyboard', 'open');
        phone.style.setProperty('--v21-vh', viewport.height + 'px');
        phone.style.setProperty('--v21-vv-offset', viewport.offsetTop + 'px');
        var active = document.activeElement;
        if (active && /^(INPUT|TEXTAREA)$/.test(active.tagName)) {
          window.setTimeout(function () {
            try { active.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (error) {}
          }, 80);
        }
      } else {
        restoreTimer = window.setTimeout(function () {
          phone.removeAttribute('data-v21-keyboard');
          phone.style.removeProperty('--v21-vh');
          phone.style.removeProperty('--v21-vv-offset');
        }, 120);
      }
    }

    if (viewport) {
      viewport.addEventListener('resize', sync);
      viewport.addEventListener('scroll', sync);
    }
    window.addEventListener('resize', sync);
    document.addEventListener('focusin', function () { window.setTimeout(sync, 60); });
    document.addEventListener('focusout', function () { window.setTimeout(sync, 160); });

    // IME composition guard (batch-4 parity for the r21 live surface;
    // keep the state machine in sync with chat/chat/chat-detail.html and
    // chat/date/date.html). Some browsers (Safari/WebViews) fire
    // compositionend BEFORE the confirming Enter keydown, so isComposing
    // alone is false by then: track composition explicitly and suppress
    // an Enter/implicit submit arriving within 50ms after compositionend.
    // The composer is a <form onsubmit>: keydown stopPropagation alone
    // never stopped the native implicit submission, which is how a
    // composing Enter used to send the half-typed pinyin.
    var imeGuard = createImeGuard();
    window.__MAO_V21_IME_GUARD__ = imeGuard;
    document.addEventListener('compositionstart', function () {
      imeGuard.compositionStart();
    }, true);
    document.addEventListener('compositionend', function () {
      imeGuard.compositionEnd();
    }, true);
    document.addEventListener('focusout', function () { imeGuard.blur(); }, true);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey && imeGuard.justEnded()) {
        // compositionend already fired; swallow this Enter so it cannot
        // implicitly submit the composer form.
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.isComposing || event.keyCode === 229) {
        // While composition is active the Enter belongs to candidate
        // confirmation: never preventDefault here.
        event.stopPropagation();
      }
    }, true);
    // Explicit-activation tracking: Chrome sets SubmitEvent.submitter to
    // the default button even for implicit (Enter) submission, so the
    // legacy `!event.submitter` test cannot tell a composing Enter from
    // a tap on SEND here. A real tap/keyboard activation of the button
    // is preceded by pointerdown (or Enter/Space keydown on the button
    // itself); implicit submission is not.
    var explicitSubmitAt = -Infinity;
    document.addEventListener('pointerdown', function (event) {
      if (event.target && event.target.closest &&
          event.target.closest('button[type="submit"], input[type="submit"]')) {
        explicitSubmitAt = Date.now();
      }
    }, true);
    document.addEventListener('keydown', function (event) {
      if ((event.key === 'Enter' || event.key === ' ') && event.target &&
          event.target.closest &&
          event.target.closest('button[type="submit"], input[type="submit"]')) {
        explicitSubmitAt = Date.now();
      }
    }, true);
    document.addEventListener('submit', function (event) {
      // Implicit submit (soft-keyboard / composing Enter) confirms a
      // candidate; an explicit tap on the send button still sends.
      var explicit = Date.now() - explicitSubmitAt < 1000;
      if (imeGuard.suppressSubmit(event, explicit)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);

    // Stop control: while generating, the existing SEND button becomes
    // STOP (same shape/styles, legacy send-pair parity). Driven by the
    // runtime's generation events so GEN-triggered replies count too.
    window.addEventListener('mao:v21-generation', function () {
      syncStopControl();
    });
    syncStopControl();
  }

  function createImeGuard(now) {
    var composing = false;
    var endedAt = -Infinity;
    var clock = typeof now === 'function' ? now : function () { return Date.now(); };
    function justEnded() { return !composing && clock() - endedAt < 50; }
    return {
      compositionStart: function () { composing = true; },
      compositionEnd: function () { composing = false; endedAt = clock(); },
      // A compositionstart without compositionend (programmatic blur)
      // must not wedge Enter/implicit submit forever.
      blur: function () { composing = false; endedAt = -Infinity; },
      justEnded: justEnded,
      confirming: function () { return composing || justEnded(); },
      suppressEnter: function (e) {
        return !!(e && (e.isComposing || e.keyCode === 229)) || composing || justEnded();
      },
      // `explicit` = the submit came from a real tap/activation of the
      // submit button (tracked by the caller; see above). Without it,
      // fall back to the legacy submitter test.
      suppressSubmit: function (e, explicit) {
        var implicit = explicit != null ? !explicit : !(e && e.submitter);
        return implicit && (composing || justEnded());
      }
    };
  }

  function syncStopControl() {
    var runtime = window.MaoV21Chat;
    var generating = !!(runtime && typeof runtime.isGenerating === 'function' &&
      runtime.isGenerating());
    var btn = document.querySelector('#p-chat .send-pair .send');
    if (!btn) return generating;
    if (generating) {
      btn.textContent = 'STOP';
      btn.setAttribute('aria-label', '停止生成');
      btn.title = '停止生成';
    } else {
      btn.textContent = 'SEND';
      btn.setAttribute('aria-label', '发送文字');
      btn.title = '';
    }
    return generating;
  }

  function installDesktopReturn() {
    window.addEventListener('mao:return-to-desktop', function (event) {
      event.preventDefault();
      location.href = '../../index.html';
    });
  }

  function gapOverlay(title, message) {
    if (typeof window.showOverlay !== 'function') {
      window.alert(title + '\n' + message);
      return;
    }
    window.showOverlay(
      '<div class="sysheader"><span>' + title + '</span><span>PENDING API</span></div>' +
      '<p class="serif" style="font-size:14px;line-height:1.9">' + message + '</p>' +
      '<p class="sub">新版视觉已保留；当前没有用样机数据冒充正式写入。</p>' +
      '<div class="actions"><button class="primary" onclick="closeOverlay()">[ 知道了 ]</button></div>'
    );
  }

  function installAvatarBridge() {
    var originalPic = window.pic;
    if (typeof originalPic !== 'function') return;
    window.pic = function (name, className) {
      var url = window.__MAO_V21_AVATARS__ && window.__MAO_V21_AVATARS__.get(String(name));
      if (url) {
        return '<div class="' + (className || 'photo') + '" style="background-image:url(&quot;' +
          String(url).replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '&quot;)"></div>';
      }
      return originalPic.apply(this, arguments);
    };
  }

  var R34_DIARY_KEY = 'maomao_diary_entries_v1';
  var R34_MEMO_KEY = 'v19.r31.memo';
  var R34_MEMO_MIGRATION_KEY = 'v19.r31.memo.diaryMigrated';

  function readDiaryEntriesSafe() {
    try {
      var raw = localStorage.getItem(R34_DIARY_KEY);
      if (raw == null || raw === '') return { ok: true, list: [] };
      var parsed = JSON.parse(raw);
      return { ok: Array.isArray(parsed), list: Array.isArray(parsed) ? parsed : [] };
    } catch (error) {
      return { ok: false, list: [] };
    }
  }

  function writeDiaryEntries(list) {
    localStorage.setItem(R34_DIARY_KEY, JSON.stringify(list));
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: R34_DIARY_KEY }));
    } catch (_) {}
  }

  function isDiaryMemo(entry) {
    if (!entry || typeof entry !== 'object') return false;
    var meta = entry.meta && typeof entry.meta === 'object' ? entry.meta : {};
    if (meta.chatDrawerDeleted === true) return false;
    return entry.noteType === '备忘' || meta.noteType === '备忘' || entry.type === '备忘';
  }

  function diaryMemoToView(entry) {
    var meta = entry.meta && typeof entry.meta === 'object' ? entry.meta : {};
    return {
      id: String(entry.id),
      text: String(entry.title || entry.body || '未命名备忘'),
      done: meta.chatDrawerDone === true || entry.chatDrawerDone === true
    };
  }

  function r34DateString(date) {
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function createDiaryMemo(text, done) {
    var now = new Date();
    var iso = now.toISOString();
    return {
      id: 'memo_' + now.getTime() + '_' + Math.random().toString(36).slice(2, 8),
      date: r34DateString(now),
      title: String(text).slice(0, 80),
      body: '',
      noteType: '备忘',
      type: '备忘',
      chatDrawerDone: !!done,
      meta: { noteType: '备忘', chatDrawerDone: !!done },
      createdAt: iso,
      updatedAt: iso
    };
  }

  function seedR34MemoStorage() {
    if (!isR34) return;
    var diaryState = readDiaryEntriesSafe();
    var migrated = localStorage.getItem(R34_MEMO_MIGRATION_KEY) === '1';
    var entries = diaryState.list;

    if (!migrated) {
      var legacy = readJSON(R34_MEMO_KEY, null);
      if (Array.isArray(legacy)) {
        if (!diaryState.ok) return; // 日记数据无法解析时不覆盖原存储，也不迁移。
        legacy.forEach(function (item) {
          if (!item || typeof item.text !== 'string') return;
          entries.push(createDiaryMemo(item.text, item.done === true));
        });
        try {
          writeDiaryEntries(entries);
        } catch (_) {
          return;
        }
      }
      try { localStorage.setItem(R34_MEMO_MIGRATION_KEY, '1'); } catch (_) {}
    }

    if (!diaryState.ok) return;
    var memos = entries.filter(isDiaryMemo).sort(function (a, b) {
      return String(b.updatedAt || b.date || '').localeCompare(String(a.updatedAt || a.date || ''));
    }).slice(0, 30).map(diaryMemoToView);
    writeJSON(R34_MEMO_KEY, memos);
  }

  function sendR34MusicCommand(action) {
    var command = { action: action, at: Date.now(), nonce: Math.random().toString(36).slice(2) };
    try {
      localStorage.setItem('music_remote_command_v1', JSON.stringify(command));
      window.dispatchEvent(new CustomEvent('maomao:music-command', { detail: command }));
    } catch (_) {}
    try {
      if ('BroadcastChannel' in window) {
        new BroadcastChannel('maomao-music-control').postMessage(command);
      }
    } catch (_) {}
  }

  function installR34MusicCommands() {
    [
      ['toggleMusic', 'toggle'],
      ['nextTrack', 'next'],
      ['prevTrack', 'prev']
    ].forEach(function (pair) {
      var name = pair[0];
      var action = pair[1];
      var original = window[name];
      if (typeof original !== 'function') return;
      window[name] = function () {
        var result = original.apply(this, arguments);
        sendR34MusicCommand(action);
        return result;
      };
    });
  }

  function installR34CoverSync() {
    var savedCover = '';
    try { savedCover = localStorage.getItem('chat_list_cover_v1') || ''; } catch (_) {}
    if (savedCover) {
      var state = window.__MAO_V21_STATE__;
      if (state) state.cover = savedCover;
      if (typeof window.applyHomeCover === 'function') window.applyHomeCover();
    }

    function persistCover(cover) {
      if (typeof cover !== 'string' || !cover) return;
      if (!/^data:image\//i.test(cover) && !/^(snow|forest|ridge)$/.test(cover)) return;
      try {
        localStorage.setItem('chat_list_cover_v1', cover);
        localStorage.setItem('chat_list_cover_migrated_v1', '1');
        window.dispatchEvent(new StorageEvent('storage', { key: 'chat_list_cover_v1' }));
      } catch (_) {}
    }

    var originalSetCover = window.setCover;
    if (typeof originalSetCover === 'function') {
      window.setCover = function (cover) {
        var result = originalSetCover.apply(this, arguments);
        persistCover(cover);
        return result;
      };
    }

    var originalChangeHomeCover = window.changeHomeCover;
    if (typeof originalChangeHomeCover === 'function') {
      window.changeHomeCover = function () {
        var result = originalChangeHomeCover.apply(this, arguments);
        var current = window.__MAO_V21_STATE__;
        if (current) persistCover(current.cover);
        return result;
      };
    }
  }

  function installR34MemoSync() {
    var items = window.__MAO_V21_MEMO_ITEMS__;
    if (!Array.isArray(items) || typeof window.saveMemo !== 'function') return;

    var knownIds = new Set(items.map(function (item) { return item && item.id; }).filter(Boolean));
    var originalSaveMemo = window.saveMemo;

    window.saveMemo = function () {
      var result = originalSaveMemo.apply(this, arguments);
      var current = window.__MAO_V21_MEMO_ITEMS__;
      var diaryState = readDiaryEntriesSafe();
      if (!Array.isArray(current) || !diaryState.ok) return result;

      var entries = diaryState.list;
      var changed = false;
      var nowIso = new Date().toISOString();

      current.forEach(function (item) {
        if (!item || typeof item.text !== 'string') return;
        if (!item.id) {
          var created = createDiaryMemo(item.text, item.done === true);
          item.id = created.id;
          entries.unshift(created);
          changed = true;
          return;
        }

        var target = entries.find(function (entry) { return entry && String(entry.id) === String(item.id); });
        if (!target) {
          var restored = createDiaryMemo(item.text, item.done === true);
          restored.id = String(item.id);
          entries.unshift(restored);
          changed = true;
          return;
        }

        var meta = target.meta && typeof target.meta === 'object' ? target.meta : (target.meta = {});
        var nextText = String(item.text).slice(0, 80);
        var itemChanged = false;
        if (target.title !== nextText) {
          if (!target.body || target.body === target.title) target.body = nextText;
          target.title = nextText;
          itemChanged = true;
        }
        if (meta.chatDrawerDone !== (item.done === true)) {
          meta.chatDrawerDone = item.done === true;
          target.chatDrawerDone = item.done === true;
          itemChanged = true;
        }
        if (itemChanged) {
          target.updatedAt = nowIso;
          changed = true;
        }
      });

      knownIds.forEach(function (id) {
        if (current.some(function (item) { return item && String(item.id) === String(id); })) return;
        var target = entries.find(function (entry) { return entry && String(entry.id) === String(id); });
        if (!target) return;
        if (!target.meta || typeof target.meta !== 'object') target.meta = {};
        target.meta.chatDrawerDeleted = true;
        target.meta.chatDrawerDeletedAt = nowIso;
        target.updatedAt = nowIso;
        changed = true;
      });

      if (changed) {
        try { writeDiaryEntries(entries); } catch (_) {}
      }
      writeJSON(R34_MEMO_KEY, current);
      knownIds = new Set(current.map(function (item) { return item && item.id; }).filter(Boolean));
      return result;
    };
  }

  seedR34MemoStorage();

  function installR34MomentSync() {
    var MOMENTS_KEY = 'moments';
    function imageValue(value) {
      var raw = typeof value === 'string' ? value.trim() : '';
      if (!raw) return '';
      if (/^(data:image\/|blob:|https?:\/\/|\.\.?\/|\/)/i.test(raw)) return raw;
      return '';
    }
    function authorName(item) {
      if (item.authorName || item.userName || item.name) return item.authorName || item.userName || item.name;
      if (item.isMe || item.authorId === 'me') return myProfile().nickname || '我';
      var roles = readJSON('ai_custom_characters', []);
      var id = String(item.authorId || item.roleId || item.characterId || '');
      var role = Array.isArray(roles) && roles.find(function (item) { return item && String(item.id) === id; });
      return role ? (role.name || role.nickname || '朋友圈') : '朋友圈';
    }
    function renderMomentCard() {
      var box = document.querySelector('.drawer-moments');
      if (!box) return;
      var list = [];
      if (window.PhoneStorage && typeof window.PhoneStorage.getMoments === 'function') {
        var stored = window.PhoneStorage.getMoments();
        list = Array.isArray(stored) ? stored : (stored && Array.isArray(stored.data) ? stored.data : []);
      } else {
        list = readJSON(MOMENTS_KEY, []);
      }
      list = (Array.isArray(list) ? list : []).filter(function (item) {
        return item && (item.content || item.imageData || item.image || (Array.isArray(item.images) && item.images.length));
      });
      var count = box.querySelector('.dm-head span:last-child');
      if (count) count.textContent = String(Math.min(list.length, 99)).padStart(2, '0');
      box.querySelectorAll('.moment-card,.list-empty').forEach(function (node) { node.remove(); });
      if (!list.length) {
        var empty = document.createElement('button');
        empty.type = 'button';
        empty.className = 'list-empty';
        empty.style.width = '100%';
        empty.style.textAlign = 'left';
        empty.textContent = '暂无朋友圈，点击进入朋友圈。';
        empty.addEventListener('click', function () { location.href = 'r21.html?page=moments'; });
        box.appendChild(empty);
        return;
      }
      var item = list[0];
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'moment-card';
      var image = imageValue(item.imageData || item.image || (Array.isArray(item.images) ? item.images[0] : ''));
      card.innerHTML = '<span class="m-head"><span class="m-av"></span><span class="m-meta"><span class="serif"></span>' +
        '<span class="mono">LATEST MOMENT</span></span></span><span class="m-text"></span>' +
        (image ? '<span class="m-photo"><span class="r34-photo-date">MOMENT</span></span>' : '');
      card.querySelector('.serif').textContent = authorName(item);
      card.querySelector('.m-text').textContent = String(item.content || '');
      var avatar = imageValue(item.avatar || item.authorAvatar || '');
      if (avatar) card.querySelector('.m-av').style.backgroundImage = 'url("' + avatar.replace(/"/g, '\\"') + '")';
      if (image) card.querySelector('.m-photo').style.backgroundImage = 'url("' + image.replace(/"/g, '\\"') + '")';
      card.addEventListener('click', function () { location.href = 'r21.html?page=moments'; });
      box.appendChild(card);
    }
    renderMomentCard();
    window.addEventListener('storage', function (event) {
      if (event.key === MOMENTS_KEY) renderMomentCard();
    });
  }

  function installR34() {
    installAvatarBridge();
    if (typeof window.renderHome === 'function') window.renderHome();
    installR34MomentSync();
    installR34MemoSync();
    installR34MusicCommands();
    installR34CoverSync();

    var profile = myProfile();
    var state = window.__MAO_V21_STATE__;
    if (state) {
      if (profile.nickname || profile.name) state.name = profile.nickname || profile.name;
      if (profile.wechatId || profile.account) {
        state.handle = '@' + String(profile.wechatId || profile.account).replace(/^@/, '');
      }
      if (profile.avatar || profile.avatarUrl || profile.portrait) {
        state.avatar = profile.avatar || profile.avatarUrl || profile.portrait;
      }
      if (profile.cover) state.cover = profile.cover;
      if (typeof window.renderDrawer === 'function') window.renderDrawer();
      if (typeof window.applyHomeCover === 'function') window.applyHomeCover();
    }

    var initialSignature = profile.sign || profile.signature || profile.signatureText || '';
    if (initialSignature) {
      localStorage.setItem('v19.r31.signature', String(initialSignature).slice(0, 8));
      if (typeof window.drawSignature === 'function') window.drawSignature();
    }
    var originalSaveSignature = window.saveSignature;
    if (typeof originalSaveSignature === 'function') {
      window.saveSignature = function () {
        var result = originalSaveSignature.apply(this, arguments);
        try {
          var next = localStorage.getItem('v19.r31.signature') || '';
          var current = readJSON('myProfile', {});
          current.sign = next;
          current.signature = next;
          writeJSON('myProfile', current);
        } catch (_) {}
        return result;
      };
    }

    var originalGo = window.go;
    window.go = function (page) {
      if (page === 'addContact') {
        location.href = 'r21.html?page=contacts';
        return;
      }
      if (page && page !== 'home') {
        location.href = 'r21.html?page=' + encodeURIComponent(page);
        return;
      }
      return originalGo.apply(this, arguments);
    };

    window.addFriend = function () {
      closeOverlay();
      location.href = 'r21.html?page=contacts';
    };
    window.newGroup = function () {
      closeOverlay();
      if (typeof window.toast === 'function') window.toast('群聊创建待接入正式群管理。');
    };
    window.scanQR = function () {
      closeOverlay();
      if (typeof window.toast === 'function') window.toast('扫一扫暂未接入新版。');
    };

    window.openChat = function (id) {
      var meta = (window.__MAO_V21_META__ || {})[id] || {};
      var query = new URLSearchParams({
        chat: id,
        name: meta.name || id,
        type: meta.type || 'role'
      });
      location.href = 'r21.html?' + query.toString();
    };

    window.swipeAction = function (button, actionIndex) {
      var row = button.closest('.archive-swipe');
      if (!row) return;
      var id = row.dataset.conversation;
      var meta = (window.__MAO_V21_META__ || {})[id] || { type: 'role' };
      var flags = window.__MAO_V21_FLAGS__ || {};
      var current = flags[id] || (flags[id] = { pinned: false, unread: false, deleted: false });

      if (actionIndex === 3) {
        if (typeof window.confirmAction !== 'function') return;
        window.confirmAction(
          '删除该会话入口？',
          '只会从当前列表隐藏，不会删除聊天记录、角色资料或群数据。',
          function () {
            var key = meta.type === 'group' ? 'hidden_chat_group_ids' : 'hidden_chat_dialog_ids';
            var hidden = readJSON(key, []);
            if (!Array.isArray(hidden)) hidden = [];
            if (hidden.map(String).indexOf(String(id)) === -1) hidden.push(String(id));
            writeJSON(key, hidden);
            current.deleted = true;
            if (typeof window.renderHome === 'function') window.renderHome();
          }
        );
        return;
      }

      if (actionIndex === 0) {
        current.pinned = !current.pinned;
        localStorage.setItem('chat_pin_' + id, current.pinned ? 'true' : 'false');
      } else if (actionIndex === 2) {
        var unread = !(current.unread === true);
        current.unread = unread;
        var now = String(Date.now());
        localStorage.setItem('r91_unread_' + id, unread ? '1' : '0');
        localStorage.setItem('chat_lastread_' + id, unread ? '0' : now);
        if (meta.type === 'group') localStorage.setItem('chat_group_read_' + id, unread ? '0' : now);
      }
      if (typeof window.renderHome === 'function') window.renderHome();
    };

    function r34Escape(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
      });
    }

    var runtime = window.MaoV21Chat;
    window.updateOverlaySearch = function (query) {
      var box = document.getElementById('overlayResults');
      if (!box) return;
      var q = String(query || '').trim();
      if (!q) { box.innerHTML = ''; return; }
      if (!runtime || typeof runtime.search !== 'function') {
        box.innerHTML = '<p class="list-empty">搜索服务暂不可用。</p>';
        return;
      }
      var result;
      try { result = runtime.search(q); } catch (_) { result = { contacts: [], messages: [] }; }
      var html = '';
      (result.contacts || []).forEach(function (person) {
        var kind = person.type === 'group' ? 'GROUP' : 'CONTACT';
        html += '<button class="search-result" type="button" data-v21-r34-search-id="' + r34Escape(person.id) +
          '" data-v21-r34-search-name="' + r34Escape(person.name) + '" data-v21-r34-search-type="' + r34Escape(person.type) + '">' +
          '<span>' + r34Escape(person.name) + '</span><span>' + kind + '</span></button>';
      });
      (result.messages || []).forEach(function (message) {
        html += '<button class="search-result" type="button" data-v21-r34-search-id="' + r34Escape(message.id) +
          '" data-v21-r34-search-name="' + r34Escape(message.conversationName) + '" data-v21-r34-search-type="' + r34Escape(message.conversationType) + '">' +
          '<span>[MESSAGE] ' + r34Escape(message.conversationName) + ' · ' + r34Escape(message.text) +
          '</span><span>[ CHAT ]</span></button>';
      });
      if (!html) html = '<p class="list-empty">没有匹配的角色、群聊或聊天记录。</p>';
      box.innerHTML = html;
    };

    var overlayNode = document.getElementById('overlay');
    if (overlayNode) {
      overlayNode.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('[data-v21-r34-search-id]');
        if (!button) return;
        if (typeof window.closeOverlay === 'function') window.closeOverlay();
        window.openChat(button.dataset.v21R34SearchId);
      });
    }

    var originalSaveProfile = window.saveProfile;
    if (typeof originalSaveProfile === 'function') {
      window.saveProfile = function () {
        var state = window.__MAO_V21_STATE__;
        var input = document.getElementById('epName');
        var nextName = input ? String(input.value || '').trim().slice(0, 16) : '';
        var result = originalSaveProfile.apply(this, arguments);
        try {
          var current = readJSON('myProfile', {});
          if (!current || typeof current !== 'object') current = {};
          if (nextName) {
            current.nickname = nextName;
            current.name = nextName;
          }
          if (state && state.avatar && /^(data:image\/|https?:\/\/|blob:)/i.test(String(state.avatar))) {
            current.avatar = state.avatar;
          }
          writeJSON('myProfile', current);
          if (state && current.avatar && !/^(data:image\/|https?:\/\/|blob:)/i.test(String(state.avatar || ''))) {
            state.avatar = current.avatar;
            if (typeof window.renderDrawer === 'function') window.renderDrawer();
          }
        } catch (_) {}
        return result;
      };
    }
  }

  function installR21() {
    installAvatarBridge();

    var chatId = window.__MAO_V21_CHAT_ID__;
    var chatName = window.__MAO_V21_CHAT_NAME__;
    var chatType = window.__MAO_V21_CHAT_TYPE__;
    var runtime = window.MaoV21Chat;

    var originalGo = window.go;
    window.go = function (page, root) {
      if (page === 'home') {
        location.href = 'home.html';
        return;
      }
      if (page === 'chatSettings' && chatType === 'group') page = 'groupSettings';
      return originalGo.call(this, page, root);
    };

    function quoteSnapshot() {
      try {
        var draft = document.getElementById('quoteDraft');
        if (!draft || draft.hidden) return null;
        var clone = draft.cloneNode(true);
        clone.querySelectorAll('button').forEach(function (button) { button.remove(); });
        var textNode = clone.querySelector('[data-quote-mid]');
        var text = clone.textContent.replace(/\s+/g, ' ').trim();
        if (!text) return null;
        return {
          mid: textNode ? textNode.getAttribute('data-quote-mid') || null : null,
          authorName: textNode ? textNode.getAttribute('data-quote-author') || '' : '',
          fromRole: textNode ? textNode.getAttribute('data-quote-role') || '' : '',
          text: text
        };
      } catch (_) { return null; }
    }

    function reportChatError(code) {
      var messages = {
        MISSING_API_KEY: '还没有配置可用的 API Key。你的消息已经保存，配置后可继续生成回复。',
        CHARACTER_NOT_FOUND: '没有找到当前角色档案，已停止生成；消息保存未受影响。',
        GROUP_NOT_FOUND: '没有找到当前群资料，已停止生成；消息保存未受影响。',
        NO_AVAILABLE_GROUP_SPEAKER: '当前没有可发言的群成员，请检查群成员或禁言设置。',
        MISSING_ROLE_CONTEXT: '角色人设、世界书或全局协议未完整读取，已停止本轮请求。',
        WORLD_BOOK_POLICY: '世界书读取策略未就绪，已停止本轮请求。',
        CONTEXT_BUDGET: '上下文超过当前模型预算，请减少挂载内容或历史条数后重试。',
        EMPTY_REPLY: '模型没有返回有效文本，本轮回复未写入。',
        HISTORY_WRITE_FAILED: '聊天记录没有通过安全写入校验，输入内容已保留。',
        MESSAGE_SAVE_FAILED: '这条特殊消息未能写入正式聊天记录，刷新后不会保留。',
        TARGET_CONVERSATION_NOT_FOUND: '没有找到目标会话，这条消息未能写入正式聊天记录。'
      };
      gapOverlay('CHAT SERVICE', messages[code] || ('聊天服务暂时不可用：' + code));
    }

    window.sendMsg = async function (event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      var input = document.getElementById('messageInput');
      var text = input ? input.value.trim() : '';
      // Busy check before the empty-text check: while generating this
      // control is STOP, and GEN-triggered generation (or a draft the
      // user cleared mid-generation) leaves the input empty — an empty
      // draft must not swallow the stop click (round2 review P1).
      if (runtime && typeof runtime.isBusy === 'function' && runtime.isBusy()) {
        var stopped = typeof runtime.stopGeneration === 'function' &&
          runtime.stopGeneration();
        // No toast on a successful stop here: the runtime toasts when a
        // partial reply is kept, and the original caller below toasts on
        // GENERATION_STOPPED — exactly one toast either way.
        if (!stopped && typeof window.toast === 'function') {
          window.toast('TA 正在回复中，稍等一下');
        }
        return;
      }
      if (!text) return;
      if (!runtime || typeof runtime.sendText !== 'function') {
        reportChatError('RUNTIME_UNAVAILABLE');
        return;
      }

      var quote = quoteSnapshot();
      var result = await runtime.sendText(text, { quote: quote });
      syncStopControl();
      if (result && result.code === 'GENERATION_STOPPED') {
        // Message persisted, generation stopped by the user: not an error.
        if (input && input.value.trim() === text) {
          input.value = '';
          input.style.height = 'auto';
        }
        if (quote && typeof window.clearChatQuote === 'function') window.clearChatQuote();
        if (typeof window.toast === 'function') window.toast('已停止生成');
        return;
      }
      if (!result || result.ok === false) {
        reportChatError(result && result.code || 'SEND_FAILED');
        return;
      }
      if (input && input.value.trim() === text) {
        input.value = '';
        input.style.height = 'auto';
      }
      if (quote && typeof window.clearChatQuote === 'function') window.clearChatQuote();
      if (result.code === 'MISSING_API_KEY') reportChatError('MISSING_API_KEY');
    };

    window.v19GenerateReply = async function () {
      if (!runtime || typeof runtime.generate !== 'function') {
        reportChatError('RUNTIME_UNAVAILABLE');
        return;
      }
      if (runtime.isBusy()) {
        syncStopControl();
        if (typeof window.toast === 'function') {
          window.toast('正在生成，点 STOP 可停止生成');
        }
        return;
      }
      var result = await runtime.generate();
      syncStopControl();
      if (result && result.code === 'GENERATION_STOPPED') {
        if (typeof window.toast === 'function') window.toast('已停止生成');
        return;
      }
      if (!result || result.ok === false) reportChatError(result && result.code || 'GENERATION_FAILED');
    };

    window.sendMoney = function () {
      gapOverlay('PAYMENT BRIDGE PENDING', '红包 / 转账视觉组件已保留，当前不写入任何交易或消息数据。');
    };

    function activeViewMessage(index) {
      var state = window.__MAO_V21_R21_STATE__;
      var list = state && state.messages && state.messages[state.contact];
      return Array.isArray(list) ? list[index] : null;
    }

    // Menu/edit overlays capture a window index, but expanding the
    // history window (loadOlder) or appending a message while they are
    // open shifts every index (review P1-1). The menu records the target
    // mid when it opens; re-locate it here, at the outermost entry.
    // Returns -1 when the captured message left the window: aborting is
    // correct, acting on whatever now sits at the index is not.
    function resolveMenuIndex(index) {
      var target = window.__MAO_V21_MENU_TARGET__;
      var state = window.__MAO_V21_R21_STATE__;
      if (!target || !state || target.contact !== state.contact ||
          target.index !== index) return index;
      var list = state.messages && state.messages[state.contact];
      if (!Array.isArray(list)) return index;
      if (target.mid != null) {
        return list.findIndex(function (m) {
          return m && m.mid != null && String(m.mid) === String(target.mid);
        });
      }
      // Mid-less (demo) rows relocate by object identity; once the object
      // has left the window there is nothing safe to act on, so abort (-1)
      // rather than fall back to the stale index.
      return list.indexOf(target.message);
    }

    var originalSaveMessage = window.saveMessage;
    window.saveMessage = async function (index) {
      index = resolveMenuIndex(index);
      if (index < 0) return;
      var message = activeViewMessage(index);
      var input = document.getElementById('editMessage');
      var value = input ? input.value : '';
      if (!message || !message.mid || !runtime) {
        if (typeof originalSaveMessage === 'function') return originalSaveMessage(index);
        return;
      }
      var result = await runtime.editMessage(message.mid, value);
      if (!result || result.ok === false) {
        reportChatError(result && result.code || 'MESSAGE_EDIT_FAILED');
        return;
      }
      if (typeof window.closeOverlay === 'function') window.closeOverlay();
      runtime.refresh();
    };

    var originalMessageAction = window.messageAction;
    window.messageAction = function (index, action) {
      index = resolveMenuIndex(index);
      if (index < 0) {
        if (typeof window.closeOverlay === 'function') window.closeOverlay();
        return;
      }
      var message = activeViewMessage(index);
      if (action === 3 && message && message.mid && runtime) {
        if (typeof window.confirmAction !== 'function') return;
        window.confirmAction('从当前列表隐藏这条消息？', '原始聊天记录仍会保留，不会物理删除。', async function () {
          var result = await runtime.hideMessage(message.mid);
          if (!result || result.ok === false) {
            reportChatError(result && result.code || 'MESSAGE_HIDE_FAILED');
            return;
          }
          if (typeof window.closeOverlay === 'function') window.closeOverlay();
          runtime.refresh();
        });
        return;
      }
      // Pass the re-located index explicitly: this IIFE is strict mode, so
      // `arguments` does not alias the reassigned `index` parameter and
      // forwarding it would hand the original the stale menu index.
      var returned = originalMessageAction.call(this, index, action);
      if (action === 8 && message && message.mid && runtime) {
        var favored = false;
        try {
          favored = typeof window.r12FavoriteIndex === 'function' && window.r12FavoriteIndex(message) >= 0;
        } catch (_) {}
        Promise.resolve(runtime.setFavorite(message.mid, favored)).then(function () {
          return syncFavorites();
        }).catch(function () {});
      }
      return returned;
    };

    var originalExtraMessageAction = window.extraMessageAction;
    window.extraMessageAction = function (index, action) {
      index = resolveMenuIndex(index);
      if (index < 0) return;
      var message = activeViewMessage(index);
      if (action === 6 && message && message.mid && runtime) {
        if (typeof window.closeOverlay === 'function') window.closeOverlay();
        if (typeof window.confirmAction !== 'function') return;
        window.confirmAction('撤回这条消息？', '撤回状态会写入正式聊天记录。', async function () {
          var result = await runtime.recallMessage(message.mid);
          if (!result || result.ok === false) {
            reportChatError(result && result.code || 'MESSAGE_RECALL_FAILED');
            return;
          }
          runtime.refresh();
        });
        return;
      }
      // Explicit re-located index, not `arguments` (strict mode: see
      // messageAction above).
      return originalExtraMessageAction.call(this, index, action);
    };

    var originalDeleteSelected = window.deleteSelected;
    window.deleteSelected = function () {
      if (!runtime) {
        return originalDeleteSelected && originalDeleteSelected.apply(this, arguments);
      }
      var indices = Array.prototype.slice.call(
        document.querySelectorAll('#chatStream [data-archive-message][data-selected="true"]')
      ).map(function (node) { return Number(node.dataset.archiveMessage); });
      var seenMids = Object.create(null);
      var mids = indices.map(activeViewMessage).filter(Boolean)
        .map(function (m) { return m.mid; })
        .filter(function (mid) {
          if (mid == null || seenMids[String(mid)]) return false;
          seenMids[String(mid)] = true;
          return true;
        });
      if (!mids.length) return;
      if (typeof window.confirmAction !== 'function') return;
      window.confirmAction('隐藏所选消息？', '原始聊天记录仍会保留，不会批量物理删除。', async function () {
        for (var i = 0; i < mids.length; i += 1) {
          var result = await runtime.hideMessage(mids[i]);
          if (!result || result.ok === false) {
            reportChatError(result && result.code || 'MESSAGE_HIDE_FAILED');
            break;
          }
        }
        if (typeof window.clearSelection === 'function') window.clearSelection(false);
        runtime.refresh();
      });
    };

    var favoriteRecords = window.__MAO_V21_FAVORITE_RECORDS__;

    async function syncFavorites() {
      if (!runtime || typeof runtime.listFavorites !== 'function' || !Array.isArray(favoriteRecords)) return;
      try {
        var records = await runtime.listFavorites();
        favoriteRecords.splice(0, favoriteRecords.length);
        records.forEach(function (record) {
          favoriteRecords.push({
            contactId: record.contactId,
            contact: record.contactName,
            conversationType: record.conversationType,
            message: record.message,
            original: record.message
          });
        });
        var state = window.__MAO_V21_R21_STATE__;
        var drawFavorites = window.__MAO_V21_DRAW_FAVORITES__ || window.drawFavorites;
        if (state && state.page === 'favorites' && typeof drawFavorites === 'function') {
          drawFavorites();
        }
      } catch (_) {}
    }

    if (typeof window.renderRoute === 'function') {
      var originalRenderRoute = window.renderRoute;
      window.renderRoute = function (page) {
        var result = originalRenderRoute.apply(this, arguments);
        if (page === 'favorites') syncFavorites();
        return result;
      };
    }

    if (typeof window.b1RemoveFavorite === 'function') {
      window.b1RemoveFavorite = function (index) {
        var record = favoriteRecords && favoriteRecords[index];
        if (!record || !record.message || !record.message.mid || !runtime) return;
        if (typeof window.confirmAction !== 'function') return;
        window.confirmAction('移出这条收藏？', '原消息仍会保留。', async function () {
          var result = await runtime.setFavorite(record.message.mid, false);
          if (!result || result.ok === false) {
            reportChatError(result && result.code || 'FAVORITE_UPDATE_FAILED');
            return;
          }
          await syncFavorites();
        });
      };
    }

    if (typeof window.r12FavoriteIndex === 'function') {
      var originalFavoriteIndex = window.r12FavoriteIndex;
      window.r12FavoriteIndex = function (message) {
        if (message && message.mid != null && Array.isArray(favoriteRecords)) {
          var byMid = favoriteRecords.findIndex(function (record) {
            var stored = record.message || record.original;
            return stored && String(stored.mid) === String(message.mid);
          });
          if (byMid >= 0) return byMid;
        }
        return originalFavoriteIndex.apply(this, arguments);
      };
    }

    if (window.V19TranslationBridge && typeof runtime.translateText === 'function') {
      window.V19TranslationBridge.setAdapter(async function (request) {
        var result = await runtime.translateText(request.text, request.targetLanguage);
        if (!result || result.ok === false) {
          throw new Error(result && result.code || 'TRANSLATION_FAILED');
        }
        return result.text;
      });
    }

    if (typeof window.b1Translate === 'function') {
      var originalTranslate = window.b1Translate;
      window.b1Translate = async function (index) {
        var result = await originalTranslate.apply(this, arguments);
        var message = activeViewMessage(index);
        if (message && message.mid && message.translation && runtime.saveTranslation) {
          await runtime.saveTranslation(message.mid, message.translation, message.translationLanguage);
        }
        return result;
      };
    }

    // Outgoing special messages (legacy-A #2): every typed card the UI
    // can send either persists as plain JSON or produces an explicit
    // gap notice. Nothing typed may vanish silently on refresh.
    var persistableOutgoingTypes = new Set([
      'voice', 'location', 'card', 'sticker',
      'todo', 'momentShare', 'gameResult', 'poll', 'chain',
      'gift', 'family', 'anniversary', 'groupInvite',
      'innerVoice', 'privateHint', 'call', 'file', 'image'
    ]);
    if (typeof window.appendChatMessage === 'function') {
      var originalAppendChatMessage = window.appendChatMessage;
      window.appendChatMessage = function (message, contact) {
        var quote = quoteSnapshot();
        var result = originalAppendChatMessage.apply(this, arguments);
        try {
          // Plain text goes through runtime.sendText; untyped rows are
          // demo/state-only by design and stay out of this path.
          if (!message || !message.type || message.type === 'text') return result;
          if (!runtime || typeof runtime.appendOutgoing !== 'function') {
            gapOverlay('MESSAGE BRIDGE PENDING',
              '这条特殊消息当前无法写入正式聊天记录，刷新后不会保留。');
            return result;
          }
          if (!persistableOutgoingTypes.has(message.type)) {
            // e.g. packet/transfer reaching here directly: payment data
            // is never written by this bridge (see sendMoney gap).
            gapOverlay('MESSAGE BRIDGE PENDING',
              '这类消息当前不写入正式聊天记录，刷新后不会保留。');
            return result;
          }
          var payload = Object.assign({}, message);
          delete payload.meta;
          delete payload.sendState;
          // Local blob media has no durable store yet: persisting the
          // blob: URL would resurrect as a broken card after reload.
          if ((message.type === 'sticker' || message.type === 'image') &&
              /^blob:/i.test(String(message.photo || ''))) {
            gapOverlay('MEDIA BRIDGE PENDING',
              '本地图片 / 表情尚未接入持久媒体库，这条消息刷新后不会保留。');
            return result;
          }
          if (message.type === 'image' &&
              /^data:/i.test(String(message.photo || ''))) {
            // No large Base64 in localStorage history (project rule);
            // durable images belong in the media repository.
            gapOverlay('MEDIA BRIDGE PENDING',
              '本地图片尚未接入持久媒体库，这条消息刷新后不会保留。');
            return result;
          }
          if (message.type === 'file' && message.file &&
              typeof message.file.text === 'string' &&
              message.file.text.length > 100000) {
            payload.file = Object.assign({}, message.file);
            delete payload.file.text;
            delete payload.file.url;
            gapOverlay('MEDIA BRIDGE PENDING',
              '文件卡片已保存，但文件内容过大、尚未接入持久媒体库，刷新后无法打开原文。');
          } else if (message.type === 'file' && message.file &&
              /^blob:/i.test(String(message.file.url || '')) &&
              typeof message.file.text !== 'string') {
            // Keep the file card metadata, drop the dead blob link, and
            // say so: the attachment bytes are not saved.
            payload.file = Object.assign({}, message.file);
            delete payload.file.url;
            gapOverlay('MEDIA BRIDGE PENDING',
              '文件卡片已保存，但附件内容尚未接入持久媒体库，刷新后无法下载原文件。');
          } else if (message.type === 'file' && message.file &&
              /^blob:/i.test(String(message.file.url || ''))) {
            payload.file = Object.assign({}, message.file);
            delete payload.file.url;
          }
          if (!payload.quote && quote) payload.quote = quote;
          runtime.appendOutgoing(payload, contact).then(function (saved) {
            if (!saved || saved.ok === false) {
              reportChatError(saved && saved.code || 'MESSAGE_SAVE_FAILED');
            }
          });
        } catch (_) {
          gapOverlay('MESSAGE BRIDGE PENDING',
            '这条特殊消息未能写入正式聊天记录，刷新后不会保留。');
        }
        return result;
      };
    }

    function installDirectoryBridges() {
      if (!runtime || typeof runtime.listContacts !== 'function') return;

      function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
          return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
        });
      }

      function safeImage(value) {
        value = String(value || '');
        return /^(https?:\/\/|data:image\/|blob:)/i.test(value) ? value : '';
      }

      function initialLetter(name) {
        var first = String(name || '').trim().charAt(0).toUpperCase();
        return /^[A-Z]$/.test(first) ? first : '#';
      }

      function avatarMarkup(person, extraClass) {
        var image = safeImage(person.avatar);
        return '<span class="photo sheet-photo ' + (extraClass || '') + '" data-v21-avatar="' +
          escapeHtml(image) + '" data-v21-fallback="' + escapeHtml(String(person.name || '?').slice(0, 1)) +
          '" aria-hidden="true"></span>';
      }

      function contactRow(person, index) {
        var typeLabel = person.type === 'group' ? 'GROUP' : 'FRIEND';
        var handle = person.handle ? escapeHtml(person.handle) : typeLabel;
        return '<div class="contact" data-v21-contact="' + escapeHtml(person.id) + '" data-v21-type="' +
          escapeHtml(person.type) + '" data-v21-name="' + escapeHtml(person.name) + '">' +
          '<button class="contact-head" type="button" onclick="toggleContact(this)">' +
          '<span style="position:relative"><span class="index">' + String(index + 1).padStart(2, '0') + '</span>' +
          avatarMarkup(person) + '</span>' +
          '<span class="info"><span class="name" style="display:block">' + escapeHtml(person.name) + '</span>' +
          '<span class="mono muted">' + handle + ' · ' + typeLabel + '</span></span>' +
          '<span class="mono muted fold-glyph">+</span></button>' +
          '<div class="drawer"><div><div class="contact-actions">' +
          '<button type="button" data-v21-action="chat">[ 发送消息 ]</button>' +
          '<button type="button" data-v21-action="profile">[ 查看资料 ]</button>' +
          '</div></div></div></div>';
      }

      function renderContacts() {
        var root = document.querySelector('#p-contacts .contacts');
        if (!root) return;
        var data = runtime.listContacts();
        var directory = root.querySelector('.contact-directory');
        root.querySelectorAll(':scope > .letter,:scope > .contact').forEach(function (node) { node.remove(); });

        var people = data.roles.concat(data.groups);
        if (!people.length) {
          root.insertAdjacentHTML('beforeend', '<p class="list-empty">暂无角色或群聊。可先在角色档案中创建。</p>');
          return;
        }

        var groups = new Map();
        people.forEach(function (person) {
          var letter = initialLetter(person.name);
          if (!groups.has(letter)) groups.set(letter, []);
          groups.get(letter).push(person);
        });

        var html = '';
        Array.from(groups.keys()).sort(function (a, b) {
          if (a === '#') return 1;
          if (b === '#') return -1;
          return a < b ? -1 : 1;
        }).forEach(function (letter) {
          html += '<div class="letter">' + escapeHtml(letter) + '</div>';
          groups.get(letter).forEach(function (person, index) {
            html += contactRow(person, index);
          });
        });
        root.insertAdjacentHTML('beforeend', html);

        root.querySelectorAll('[data-v21-avatar]').forEach(function (node) {
          var image = node.getAttribute('data-v21-avatar');
          if (image) node.style.backgroundImage = 'url("' + image.replace(/"/g, '\\"') + '")';
        });
        if (typeof window.syncDrawer === 'function') {
          root.querySelectorAll('.contact').forEach(function (node) { window.syncDrawer(node); });
        }
      }

      function syncMe() {
        var profile = runtime.listContacts().profile;
        var page = document.getElementById('p-me');
        if (!page) return;
        var name = page.querySelector('.me-portrait .name');
        var handle = page.querySelector('.me-portrait .mono');
        var bio = page.querySelector('.me-portrait .bio');
        var avatar = page.querySelector('.me-portrait .sheet-photo');
        if (name) name.textContent = profile.name || '我';
        if (handle) handle.textContent = profile.raw.wechatId || profile.raw.account || profile.raw.wechat_id || '@MAO';
        if (bio) {
          var signature = profile.raw.sign || profile.raw.signature || profile.raw.signatureText || '';
          bio.textContent = signature || '尚未设置个性签名。';
        }
        if (avatar) {
          var image = safeImage(profile.raw.avatar || profile.raw.avatarUrl || profile.raw.portrait);
          if (image) avatar.style.backgroundImage = 'url("' + image.replace(/"/g, '\\"') + '")';
        }
        var stats = page.querySelectorAll('.me-stats .stat strong');
        if (stats[0]) stats[0].textContent = String(runtime.listContacts().roles.length).padStart(2, '0');
        if (stats[1]) stats[1].textContent = String(runtime.listMoments().length).padStart(2, '0');
      }

      var editingSelfProfile = false;
      if (typeof window.viewProfile === 'function') {
        var originalViewProfile = window.viewProfile;
        window.viewProfile = function (name) {
          editingSelfProfile = String(name || '') === 'Una';
          return originalViewProfile.apply(this, arguments);
        };
      }

      if (typeof window.saveEditRecord === 'function') {
        var originalSaveEditRecord = window.saveEditRecord;
        window.saveEditRecord = function () {
          var nameInput = document.getElementById('record-name');
          var bioInput = document.getElementById('record-bio');
          var nextName = nameInput ? nameInput.value.trim() : '';
          var nextBio = bioInput ? bioInput.value.trim() : '';
          if (editingSelfProfile && nextName) {
            runtime.updateMyProfile({
              nickname: nextName,
              name: nextName,
              sign: nextBio,
              signature: nextBio,
              signatureText: nextBio
            });
          }
          return originalSaveEditRecord.apply(this, arguments);
        };
      }

      function searchTypeLabel(type) {
        return type === 'group' ? 'GROUP' : (type === 'message' ? 'MESSAGE' : 'FRIEND');
      }

      function renderFormalSearch() {
        var input = document.getElementById('searchInput');
        var list = document.getElementById('searchList');
        if (!input || !list) return false;
        var query = input.value.trim();
        var heading = typeof window.label === 'function' ? window.label('SEARCH RESULTS') :
          '<div class="section-label"><span>SEARCH RESULTS</span></div>';
        if (!query) {
          list.innerHTML = heading + '<p class="list-empty">输入角色、群聊或消息关键词。</p>';
          return true;
        }
        var result = runtime.search(query);
        var html = heading;
        result.contacts.forEach(function (person) {
          html += '<button class="search-result" data-v21-search-chat="1" data-id="' + escapeHtml(person.id) +
            '" data-type="' + escapeHtml(person.type) + '" data-name="' + escapeHtml(person.name) + '">' +
            '<span><span class="mono muted">' + searchTypeLabel(person.type) + '</span>　' +
            escapeHtml(person.name) + (person.detail ? '<span class="sub">' + escapeHtml(person.detail) + '</span>' : '') +
            '</span><span>[ OPEN ]</span></button>';
        });
        result.messages.forEach(function (message) {
          html += '<button class="search-result" data-v21-search-chat="1" data-id="' + escapeHtml(message.id) +
            '" data-type="' + escapeHtml(message.conversationType) + '" data-name="' + escapeHtml(message.conversationName) +
            '" data-mid="' + escapeHtml(message.mid) + '">' +
            '<span><span class="mono muted">MESSAGE</span>　' + escapeHtml(message.conversationName) +
            '<span class="sub">' + escapeHtml(message.from + '：' + message.text) + '</span></span><span>[ CHAT ]</span></button>';
        });
        if (!result.contacts.length && !result.messages.length) {
          html += '<p class="list-empty">没有匹配的角色、群聊或消息。</p>';
        }
        list.innerHTML = html;
        return true;
      }

      if (typeof window.renderSearch === 'function') {
        var originalRenderSearch = window.renderSearch;
        window.renderSearch = function () {
          try {
            if (renderFormalSearch()) return;
          } catch (_) {}
          return originalRenderSearch.apply(this, arguments);
        };
      }

      document.addEventListener('click', function (event) {
        var row = event.target.closest && event.target.closest('[data-v21-search-chat]');
        if (!row || !document.getElementById('searchList') || !document.getElementById('searchList').contains(row)) return;
        if (typeof window.v21OpenConversation === 'function') {
          window.v21OpenConversation(row.dataset.id, row.dataset.type, row.dataset.name);
        }
      });

      function momentDate(value) {
        var date = new Date(Number(value) || Date.now());
        var month = String(date.getMonth() + 1).padStart(2, '0');
        var day = String(date.getDate()).padStart(2, '0');
        return month + '.' + day;
      }

      function momentComments(post) {
        var source = Array.isArray(post.commentList) ? post.commentList :
          (Array.isArray(post.comments) ? post.comments : []);
        return source.map(function (comment) {
          if (typeof comment === 'string') {
            var split = comment.indexOf(':');
            return split > 0 ? { name: comment.slice(0, split), text: comment.slice(split + 1).trim(), own: false } :
              { name: '', text: comment, own: false };
          }
          return {
            name: comment.authorName || comment.name || '',
            text: comment.content || comment.text || '',
            image: comment.image || '',
            own: comment.authorId === 'me' || comment.own === true
          };
        }).filter(function (comment) { return comment.text || comment.image; });
      }

      function mapMoment(post) {
        var contacts = runtime.listContacts();
        var role = contacts.roles.find(function (item) { return String(item.id) === String(post.authorId); });
        var name = post.author || post.authorName || (role && role.name) || '动态';
        return {
          formalId: String(post.id || ''),
          name: name,
          avatar: safeImage(post.avatar || (role && role.avatar) || ''),
          date: post.date || momentDate(post.time || post.createdAt),
          text: post.content || post.text || '',
          sub: post.sub || post.subtitle || '',
          images: Array.isArray(post.images) && post.images.length ? post.images :
            (post.image ? [post.image] : []),
          comments: momentComments(post),
          liked: post.liked === true,
          likeCount: Number(post.likes || post.likeCount || 0),
          own: post.authorId === 'me' || post.mine === true || post.own === true || post.byAI === false,
          open: false
        };
      }

      function syncMoments() {
        var state = window.__MAO_V21_R21_STATE__;
        if (!state || !Array.isArray(state.posts)) return;
        var posts = runtime.listMoments()
          .filter(function (post) { return post && post.deletedInV21 !== true; })
          .map(mapMoment);
        state.posts.splice(0, state.posts.length);
        posts.forEach(function (post) { state.posts.push(post); });
      }

      function paintMomentAvatars() {
        var state = window.__MAO_V21_R21_STATE__;
        if (!state) return;
        document.querySelectorAll('#postList .timeline-item').forEach(function (node, index) {
          var post = state.posts[index];
          var avatar = post && safeImage(post.avatar);
          var avatarNode = node.querySelector('.author .photo');
          if (avatar && avatarNode) avatarNode.style.backgroundImage = 'url("' + avatar.replace(/"/g, '\\"') + '")';
          (post && post.images || []).forEach(function (image, imageIndex) {
            var url = safeImage(image);
            var imageNode = node.querySelectorAll('.paperpic .photo')[imageIndex];
            if (url && imageNode) imageNode.style.backgroundImage = 'url("' + url.replace(/"/g, '\\"') + '")';
          });
        });
      }

      document.addEventListener('click', function (event) {
        var button = event.target.closest && event.target.closest('#postList .momentbar button');
        if (!button || !/赞|LIKE/i.test(button.textContent || '')) return;
        var stateAtClick = window.__MAO_V21_R21_STATE__;
        var itemAtClick = button.closest('.timeline-item');
        var listAtClick = document.querySelector('#postList');
        var indexAtClick = stateAtClick && itemAtClick && listAtClick ?
          Array.from(listAtClick.children).indexOf(itemAtClick) : -1;
        var postAtClick = indexAtClick >= 0 ? stateAtClick.posts[indexAtClick] : null;
        if (!postAtClick || !postAtClick.formalId) return;
        var momentId = postAtClick.formalId;
        var nextLiked = postAtClick.liked !== true;
        runtime.setMomentLike(momentId, nextLiked);
      }, true);

      var pendingMomentDeleteId = '';
      if (typeof window.deletePost === 'function') {
        var originalDeletePost = window.deletePost;
        window.deletePost = function (index) {
          var state = window.__MAO_V21_R21_STATE__;
          var post = state && state.posts ? state.posts[index] : null;
          pendingMomentDeleteId = post && post.formalId ? String(post.formalId) : '';
          return originalDeletePost.apply(this, arguments);
        };
      }

      if (typeof window.confirmAction === 'function') {
        var originalMomentConfirm = window.confirmAction;
        window.confirmAction = function (title, description, action) {
          if (pendingMomentDeleteId && /删除这条动态/.test(String(title || ''))) {
            var momentId = pendingMomentDeleteId;
            pendingMomentDeleteId = '';
            var wrappedAction = function () {
              runtime.hideMoment(momentId);
              if (typeof action === 'function') return action.apply(this, arguments);
            };
            return originalMomentConfirm.call(this, title, description, wrappedAction);
          }
          pendingMomentDeleteId = '';
          return originalMomentConfirm.apply(this, arguments);
        };
      }

      if (typeof window.addComment === 'function') {
        var originalAddComment = window.addComment;
        window.addComment = function (event, index) {
          var state = window.__MAO_V21_R21_STATE__;
          var before = state && state.posts[index] && Array.isArray(state.posts[index].comments) ?
            state.posts[index].comments.length : 0;
          var result = originalAddComment.apply(this, arguments);
          var post = state && state.posts[index];
          if (post && post.formalId && Array.isArray(post.comments) && post.comments.length > before) {
            var comment = post.comments[post.comments.length - 1];
            runtime.addMomentComment(post.formalId, {
              text: typeof comment === 'string' ? comment : comment.text || ''
            });
          }
          return result;
        };
      }

      window.__MAO_V21_PERSIST_MOMENT__ = function (post) {
        if (!post || post.formalId) return post && post.formalId;
        var saved = runtime.createMoment({
          text: post.text,
          sub: post.sub,
          images: post.images
        });
        if (saved.ok) {
          post.formalId = saved.post.id;
          post.date = momentDate(saved.post.time);
        }
        return saved.ok ? saved.post.id : '';
      };

      window.__MAO_V21_SYNC_MOMENTS__ = syncMoments;

      window.v21OpenConversation = function (id, type, name) {
        if (!id || !name) return;
        runtime.open({ id: String(id), name: String(name), type: type === 'group' ? 'group' : 'role' });
        if (typeof window.openChat === 'function') window.openChat(String(name));
        runtime.refresh({ forceBottom: true });
        try {
          var query = new URLSearchParams({ chat: String(id), name: String(name), type: type === 'group' ? 'group' : 'role' });
          window.history.replaceState(null, '', 'r21.html?' + query.toString());
        } catch (_) {}
      };

      function showProfile(person) {
        if (!person) return;
        var signature = person.signature || '暂无签名或角色说明。';
        if (typeof window.showOverlay !== 'function') return;
        window.showOverlay(
          '<div class="sysheader"><span>PROFILE</span><span>' + (person.type === 'group' ? 'GROUP' : 'ROLE') + '</span></div>' +
          '<div class="profile-sheet"><span class="photo sheet-photo" data-v21-overlay-avatar></span>' +
          '<div><div class="serif" style="font-size:24px;letter-spacing:2px;margin-bottom:8px">' + escapeHtml(person.name) + '</div>' +
          '<span class="mono muted">' + escapeHtml(person.handle || '') + '</span></div></div>' +
          '<p class="quote" style="font-size:13px;line-height:1.9;border-color:#d0d0d0;margin-bottom:25px">' +
          escapeHtml(signature) + '</p>' +
          '<div class="actions"><button onclick="closeOverlay()">[ CLOSE ]</button>' +
          '<button class="primary" data-v21-profile-chat>[ SEND ]</button></div>'
        );
        var avatarNode = document.querySelector('#overlay [data-v21-overlay-avatar]');
        var image = safeImage(person.avatar);
        if (avatarNode && image) avatarNode.style.backgroundImage = 'url("' + image.replace(/"/g, '\\"') + '")';
        var send = document.querySelector('#overlay [data-v21-profile-chat]');
        if (send) {
          send.addEventListener('click', function () {
            if (typeof window.closeOverlay === 'function') window.closeOverlay();
            window.v21OpenConversation(person.id, person.type, person.name);
          });
        }
      }

      document.addEventListener('click', function (event) {
        var actionButton = event.target.closest && event.target.closest('[data-v21-action]');
        if (!actionButton) return;
        var row = actionButton.closest('[data-v21-contact]');
        if (!row) return;
        var person = {
          id: row.dataset.v21Contact,
          type: row.dataset.v21Type,
          name: row.dataset.v21Name
        };
        var data = runtime.listContacts();
        var full = data.roles.concat(data.groups).find(function (item) { return String(item.id) === String(person.id); }) || person;
        if (actionButton.dataset.v21Action === 'chat') {
          window.v21OpenConversation(full.id, full.type, full.name);
        } else if (actionButton.dataset.v21Action === 'profile') {
          showProfile(full);
        }
      });

      var originalRouteForDirectory = window.renderRoute;
      if (typeof originalRouteForDirectory === 'function') {
        window.renderRoute = function (page) {
          if (page === 'moments') syncMoments();
          if (page === 'search') {
            var searchInput = document.getElementById('searchInput');
            if (searchInput && searchInput.value === '静寂') searchInput.value = '';
          }
          var result = originalRouteForDirectory.apply(this, arguments);
          if (page === 'contacts') window.setTimeout(renderContacts, 0);
          if (page === 'me') window.setTimeout(syncMe, 0);
          if (page === 'moments') window.setTimeout(paintMomentAvatars, 0);
          if (page === 'search') window.setTimeout(function () {
            if (typeof window.renderSearch === 'function') window.renderSearch();
          }, 0);
          return result;
        };
      }
      window.__MAO_V21_SYNC_DIRECTORY__ = renderContacts;
      window.__MAO_V21_SYNC_ME__ = syncMe;
    }

    installDirectoryBridges();

    if (chatId && chatName) {
      window.setTimeout(function () {
        if (runtime) runtime.open({ id: chatId, name: chatName, type: chatType });
        if (typeof window.openChat === 'function') window.openChat(chatName);
        if (runtime) {
          runtime.refresh({ forceBottom: true });
          syncFavorites();
        }
      }, 0);
    } else {
      var page = params.get('page');
      if (page) {
        window.setTimeout(function () {
          if (typeof window.go === 'function') window.go(page, true);
        }, 0);
      }
    }
  }

  function install() {
    installKeyboardAdapter();
    installDesktopReturn();
    if (isR34) installR34();
    if (isR21) installR21();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', install);
  } else {
    install();
  }
})();
