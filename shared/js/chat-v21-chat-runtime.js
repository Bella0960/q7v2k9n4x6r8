/*
 * MAOMAO Chat V21 business bridge — core conversation runtime.
 * Visual pages own DOM; this module only connects existing storage, context,
 * history atomic writer and chat transport. It never renders a legacy page.
 */
(function (global) {
  'use strict';

  var NS = global.MaoV21Chat = { version: 1 };
  var current = null;
  var busy = false;
  // Generation ownership (batch-4 parity for the r21 live surface):
  // exactly one in-flight request owns the stop control. The token also
  // snapshots the origin conversation so a late response can never land
  // in whichever conversation the user opened while it was streaming.
  var activeGeneration = null;
  function emitGenerationState() {
    try {
      if (typeof global.dispatchEvent === 'function' &&
          typeof global.CustomEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent('mao:v21-generation', {
          detail: {
            generating: !!activeGeneration,
            conversationId: activeGeneration ? activeGeneration.conversationId : null
          }
        }));
      }
    } catch (_) {}
  }
  function stopGeneration() {
    if (!activeGeneration) return false;
    activeGeneration.stopped = true;
    try { activeGeneration.controller.abort(); } catch (_) {}
    return true;
  }
  var streamTimer = 0;
  var streamText = '';
  // History windowing (batch-3 perf): render only the latest page of a long
  // conversation; scrolling to the top expands the window by one page.
  // Matches the bridge's existing slice(-200) history window.
  var VIEW_PAGE = 200;
  var viewWindow = { id: null, count: VIEW_PAGE, total: 0 };
  var streamBodyEl = null;
  var scrollHookInstalled = false;
  var autoExpandDepth = 0;

  // Raw-keyed parse cache: unchanged localStorage bytes are never re-parsed.
  // Callers treat parsed values as read-only (mutations go through deep
  // copies or the atomic writer); loadRaw additionally returns a shallow
  // copy so append fallbacks cannot mutate the cached array.
  var parseCache = new Map();
  var parseCacheChars = 0;
  // Retention caps (review P2-2): the cache trades memory for parse time,
  // so bound it. At most 2 conversation histories stay resident (a search
  // across every conversation must not pin all of them for the page
  // lifetime), at most 32 keys, and ~3M raw chars total; LRU eviction.
  var PARSE_CACHE_MAX_KEYS = 32;
  var PARSE_CACHE_MAX_CHARS = 3000000;
  var PARSE_CACHE_MAX_HISTORIES = 2;
  function parseCacheEvict(keepKey) {
    var histories = 0;
    var keys = Array.from(parseCache.keys());
    for (var i = keys.length - 1; i >= 0; i -= 1) {
      if (keys[i].indexOf('chat_history_') === 0) {
        histories += 1;
        if (histories > PARSE_CACHE_MAX_HISTORIES && keys[i] !== keepKey) {
          parseCacheChars -= parseCache.get(keys[i]).raw.length;
          parseCache.delete(keys[i]);
        }
      }
    }
    keys = Array.from(parseCache.keys());
    for (var j = 0; j < keys.length; j += 1) {
      if (parseCache.size <= PARSE_CACHE_MAX_KEYS &&
          parseCacheChars <= PARSE_CACHE_MAX_CHARS) break;
      if (keys[j] === keepKey) continue;
      parseCacheChars -= parseCache.get(keys[j]).raw.length;
      parseCache.delete(keys[j]);
    }
  }
  function readJSON(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (raw == null || raw === '') return fallback;
      var hit = parseCache.get(key);
      if (hit && hit.raw === raw) {
        // Refresh LRU position.
        parseCache.delete(key);
        parseCache.set(key, hit);
        return hit.value;
      }
      var value = JSON.parse(raw);
      if (hit) parseCacheChars -= hit.raw.length;
      parseCache.delete(key);
      parseCache.set(key, { raw: raw, value: value });
      parseCacheChars += raw.length;
      parseCacheEvict(key);
      return value;
    } catch (_) { return fallback; }
  }
  function invalidateParseCache(key) {
    var hit = parseCache.get(key);
    if (hit) {
      parseCacheChars -= hit.raw.length;
      parseCache.delete(key);
    }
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

  function toast(message) {
    try {
      if (typeof global.toast === 'function') global.toast(String(message || ''));
    } catch (_) {}
  }

  function profile() {
    var p = readJSON('myProfile', {});
    return {
      name: String(p.nickname || p.name || p.wechatId || '我').trim() || '我',
      // Shallow copy: p is the cached parse; callers must not mutate it.
      raw: Object.assign({}, p)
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

  NS.open = function (selection) {
    if (!selection || !selection.id) return null;
    var type = selection.type === 'group' ? 'group' : 'role';
    var entity = type === 'group' ? findGroup(selection.id) : findCharacter(selection.id);
    var name = String(selection.name || (entity && (entity.name || entity.groupName || entity.title)) || '聊天');
    current = {
      id: String(selection.id),
      type: type,
      name: name,
      // Shallow copy: entity comes from the parse cache.
      entity: entity ? Object.assign({}, entity) : entity,
      openedAt: Date.now()
    };
    // Every (re)open starts from the latest page again; an expanded
    // window must not stick to the conversation for the page lifetime.
    viewWindow = { id: current.id, count: VIEW_PAGE, total: 0 };
    streamBodyEl = null;
    return current;
  };

  NS.current = function () { return current; };

  function historyKey(id) { return 'chat_history_' + String(id); }

  function loadRaw(id) {
    var list = readJSON(historyKey(id), []);
    // Shallow copy: the parsed array is cached and shared; callers may
    // push/splice their copy without corrupting the cache.
    return Array.isArray(list)
      ? list.filter(function (m) { return m && typeof m === 'object'; })
      : [];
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

  function messagePlainText(message) {
    if (!message || typeof message !== 'object') return '';
    if (message.hiddenInV21 === true || message.type === 'recalled') return '';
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
    var map = {
      image: '[图片]', voice: '[语音]', sticker: '[表情]', packet: '[红包]',
      transfer: '[转账]', file: '[文件]', location: '[位置]', call: '[通话]',
      momentShare: '[朋友圈分享]', card: '[名片]', todo: '[待办]', poll: '[投票]',
      chain: '[接龙]', gameResult: '[游戏结果]'
    };
    return map[message.type] || '';
  }

  function toViewMessage(message, fallbackName) {
    if (!message || typeof message !== 'object' || message.hiddenInV21 === true) return null;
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
      from: mine ? 'me' : 'them',
      name: mine ? profile().name : String(message.name || message.authorName || fallbackName || ''),
      text: messagePlainText(message),
      time: message.time || Date.now()
    };
    if (message.quote && message.quote.text) {
      view.quote = {
        mid: message.quote.mid || null,
        text: String(message.quote.text).slice(0, 120),
        authorName: message.quote.authorName || message.quote.name || '',
        fromRole: message.quote.fromRole || ''
      };
    }
    if (message.type === 'voice') {
      view.type = 'voice';
      view.duration = message.duration || message.text || 0;
      view.transcript = message.transcript || '';
    }
    if (message.type === 'sticker') {
      view.type = 'sticker';
      view.photo = String(message.photo || message.image || '');
    }
    if (message.type === 'location') {
      view.type = 'location';
      view.text = message.text || message.address || '[位置]';
      view.address = message.address || '';
      view.coord = message.coord || '';
      view.location = message.location || (message.lat != null ? { lat: message.lat, lng: message.lng } : null);
    }
    if (message.type === 'card') {
      view.type = 'card';
      view.card = message.card || {
        name: message.cardName || message.name || '',
        title: message.title || '',
        text: message.text || ''
      };
      // b2 card renderer/detail read these flat fields.
      view.cardId = message.cardId || (view.card && view.card.id) || '';
      view.cardName = message.cardName || (view.card && view.card.name) || '';
      if (!view.text) view.text = view.cardName || '[名片]';
    }
    if (message.type === 'file') {
      view.type = 'file';
      var rawFile = message.file && typeof message.file === 'object' ? message.file : {};
      view.file = {
        name: String(rawFile.name || message.text || '[文件]'),
        size: rawFile.size,
        kind: rawFile.kind || 'FILE',
        created: !!rawFile.created
      };
      if (typeof rawFile.text === 'string') view.file.text = rawFile.text;
      // blob: URLs die on reload; never resurrect them as durable links.
      if (typeof rawFile.url === 'string' && !/^blob:/i.test(rawFile.url)) view.file.url = rawFile.url;
    }
    if (message.type === 'image') {
      view.type = 'image';
      view.photo = String(message.image || message.photo || message.url || '');
      if (!view.photo) view.text = message.text || '[图片]';
    }
    if (message.type === 'packet' || message.type === 'transfer') {
      view.type = message.type;
      view.amount = message.amount != null ? message.amount : '';
      view.opened = !!message.opened;
      view.packetStatus = message.packetStatus;
    }
    // Special cards (legacy-A #2): pass type + renderer fields through
    // instead of degrading to a plain text bubble. Arrays/objects are
    // normalized so a malformed stored message can never throw in
    // renderChat and blank the whole conversation.
    var stringList = function (value) {
      if (!Array.isArray(value)) return [];
      return value.map(function (item) {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          return String(item.text || item.label || item.name || item.content || '');
        }
        return item == null ? '' : String(item);
      }).filter(Boolean);
    };
    if (message.type === 'poll') {
      view.type = 'poll';
      view.options = stringList(message.options);
      view.vote = Number.isInteger(message.vote) ? message.vote : -1;
      view.closed = !!message.closed;
    }
    if (message.type === 'chain') {
      view.type = 'chain';
      view.entries = stringList(message.entries);
      view.closed = !!message.closed;
      view.joined = !!message.joined;
      if (Number.isInteger(message.selfEntry)) view.selfEntry = message.selfEntry;
    }
    if (message.type === 'todo') {
      view.type = 'todo';
      var todo = message.todo && typeof message.todo === 'object' ? message.todo : {};
      view.todo = todo;
      view.due = message.due || todo.due || todo.date || '';
      view.note = message.note || todo.note || '';
      view.done = !!(message.done != null ? message.done : (todo.done != null ? todo.done : todo.completed));
      if (!view.text || view.text === '[待办]') {
        view.text = todo.title || todo.text || stringList(todo.items).join('、') || '[待办]';
      }
    }
    if (message.type === 'momentShare') {
      view.type = 'momentShare';
      view.author = message.author || message.authorName || '';
      view.date = message.date || '';
      view.excerpt = message.excerpt || '';
    }
    if (message.type === 'gameResult') {
      view.type = 'gameResult';
      view.outcome = message.outcome || '';
      view.note = message.note || '';
    }
    if (message.type === 'groupInvite') {
      view.type = 'groupInvite';
      view.inviteStatus = ['pending', 'accepted', 'declined', 'withdrawn'].indexOf(message.inviteStatus) >= 0
        ? message.inviteStatus : 'pending';
      view.inviter = message.inviter || message.name || '';
    }
    if (message.type === 'gift' || message.type === 'family') {
      view.type = message.type;
      view.accepted = !!message.accepted;
      if (message.amount != null) view.amount = message.amount;
      if (message.date) view.date = message.date;
    }
    if (message.type === 'anniversary') {
      view.type = 'anniversary';
      view.date = message.date != null ? String(message.date) : '';
    }
    if (message.type === 'innerVoice') {
      view.type = 'innerVoice';
    }
    if (message.type === 'privateHint') {
      view.type = 'privateHint';
      view.target = message.target || '';
    }
    if (message.type === 'call') {
      view.type = 'call';
      view.duration = message.duration || 0;
      view.callType = message.callType || message.mode || '';
      view.status = message.status || '';
      if (!view.text || view.text === '[通话]') {
        view.text = '[通话]' + (view.duration ? ' ' + view.duration + ' 秒' : '');
      }
    }
    return view;
  }

  function installScrollHook() {
    if (scrollHookInstalled) return;
    var stream = global.document && typeof global.document.getElementById === 'function'
      ? global.document.getElementById('chatStream') : null;
    if (!stream || typeof stream.addEventListener !== 'function') return;
    scrollHookInstalled = true;
    stream.addEventListener('scroll', function () {
      if (!current || viewWindow.id !== current.id) return;
      if (stream.scrollTop < 240 && viewWindow.count < viewWindow.total) {
        NS.loadOlderMessages();
      }
    }, { passive: true });
  }

  function renderViews(rawList, streaming, options) {
    if (!current) return;
    var state = global.__MAO_V21_R21_STATE__;
    if (!state) return;
    if (viewWindow.id !== current.id) {
      viewWindow = { id: current.id, count: VIEW_PAGE, total: 0 };
    }
    viewWindow.total = rawList.length;
    // Window before mapping: view-model construction is O(window), not
    // O(history), and renderChat only builds DOM for the window.
    var start = Math.max(0, rawList.length - viewWindow.count);
    var views = rawList.slice(start)
      .map(function (m) { return toViewMessage(m, current.name); }).filter(Boolean);
    if (streaming) {
      views.push({ from: 'them', name: streaming.name || current.name, text: streaming.text });
    }
    state.messages[current.name] = views;
    streamBodyEl = null;
    if (state.page === 'chat' && typeof global.renderChat === 'function') {
      installScrollHook();
      var stream = global.document && global.document.getElementById
        ? global.document.getElementById('chatStream') : null;
      var preserve = options && options.preserveScroll && stream;
      var prevHeight = stream ? stream.scrollHeight : 0;
      var prevTop = stream ? stream.scrollTop : 0;
      // Follow-scroll only when the reader is already near the bottom
      // (review P1-2): streaming first frame, clearPaint, and edit/hide/
      // favorite refreshes must not yank someone reading history back to
      // the bottom. forceBottom is reserved for opening a conversation
      // and sending one's own message.
      var nearBottom = !stream ||
        stream.scrollHeight - stream.scrollTop - stream.clientHeight < 160;
      global.renderChat();
      if (preserve) {
        // Older rows were prepended: keep the reader's place.
        stream.scrollTop = prevTop + (stream.scrollHeight - prevHeight);
      } else if ((options && options.forceBottom) || nearBottom) {
        if (typeof global.scrollChat === 'function') global.scrollChat();
        else if (stream) stream.scrollTop = stream.scrollHeight;
      } else if (stream) {
        stream.scrollTop = prevTop;
      }
      // Window not scrollable yet (e.g. latest page is mostly hidden /
      // system rows): no scroll event will ever fire, so older history
      // would be unreachable. Expand until the stream can scroll.
      if (!streaming && stream && viewWindow.count < viewWindow.total &&
          stream.scrollHeight <= stream.clientHeight &&
          autoExpandDepth < 20) {
        autoExpandDepth += 1;
        try { NS.loadOlderMessages(); } finally { autoExpandDepth -= 1; }
        return;
      }
      if (streaming && stream && typeof stream.querySelectorAll === 'function') {
        var rows = stream.querySelectorAll('.msg');
        var last = rows && rows[rows.length - 1];
        var body = last && typeof last.querySelector === 'function'
          ? last.querySelector('.msg-body') : null;
        if (body) {
          if (last.dataset) last.dataset.maoStreaming = '1';
          streamBodyEl = body;
        }
      }
    }
  }

  NS.refresh = function (options) {
    if (!current) return;
    renderViews(loadRaw(current.id), null, options);
  };

  // Expand the rendered window by one page of older history.
  NS.loadOlderMessages = function () {
    if (!current) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    var raw = loadRaw(current.id);
    if (viewWindow.id !== current.id) {
      viewWindow = { id: current.id, count: VIEW_PAGE, total: raw.length };
    }
    if (viewWindow.count >= raw.length) {
      return { ok: true, expanded: false, shown: Math.min(viewWindow.count, raw.length), total: raw.length };
    }
    viewWindow.count = Math.min(raw.length, viewWindow.count + VIEW_PAGE);
    renderViews(raw, null, { preserveScroll: true });
    return { ok: true, expanded: true, shown: Math.min(viewWindow.count, raw.length), total: raw.length };
  };

  NS.viewWindowInfo = function () {
    return { id: viewWindow.id, shown: Math.min(viewWindow.count, viewWindow.total),
             total: viewWindow.total, pageSize: VIEW_PAGE };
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
      delete message.sampleTranslation;
      delete message.translationHidden;
    });
  };

  NS.recallMessage = function (mid) {
    return commitMutation(mid, function (message) {
      if (message.role !== 'user' && message.from !== 'me') return false;
      message.type = 'recalled';
      message.text = '';
      message.content = '';
      message.recalledAt = Date.now();
    });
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

  NS.saveTranslation = function (mid, translation, language) {
    return commitMutation(mid, function (message) {
      message.translation = String(translation || '');
      message.translationLanguage = String(language || '');
      message.translationAt = Date.now();
      message.translationHidden = false;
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
    try {
      writeJSON('moments', Array.isArray(list) ? list : []);
    } catch (error) {
      // A failed write (e.g. quota) must not leave a phantom cached
      // state behind: drop the cache so the next read re-parses storage.
      invalidateParseCache('moments');
      throw error;
    }
  }

  // Mutations work on a deep copy: listMoments() returns the cached parse,
  // and mutating it in place would fork cache from storage when the
  // write then fails (review P2-1).
  function momentsForWrite() {
    return JSON.parse(JSON.stringify(NS.listMoments()));
  }

  NS.setMomentLike = function (id, liked) {
    var list = momentsForWrite();
    var post = list.find(function (item) { return item && String(item.id) === String(id); });
    if (!post) return { ok: false, code: 'MOMENT_NOT_FOUND' };
    var nextLiked = liked !== false;
    var currentLikes = Number(post.likes || post.likeCount || 0);
    if (post.liked === true && !nextLiked) currentLikes = Math.max(0, currentLikes - 1);
    if (post.liked !== true && nextLiked) currentLikes += 1;
    post.liked = nextLiked;
    post.likes = currentLikes;
    post.likedAt = nextLiked ? Date.now() : null;
    writeMoments(list);
    return { ok: true, post: post };
  };

  NS.hideMoment = function (id) {
    var list = momentsForWrite();
    var post = list.find(function (item) { return item && String(item.id) === String(id); });
    if (!post) return { ok: false, code: 'MOMENT_NOT_FOUND' };
    post.deletedInV21 = true;
    post.deletedInV21At = Date.now();
    writeMoments(list);
    return { ok: true };
  };

  NS.addMomentComment = function (id, comment) {
    var list = momentsForWrite();
    var post = list.find(function (item) { return item && String(item.id) === String(id); });
    if (!post) return { ok: false, code: 'MOMENT_NOT_FOUND' };
    var text = String(comment && (comment.text || comment.content) || '').trim();
    if (!text) return { ok: false, code: 'EMPTY_COMMENT' };
    if (!Array.isArray(post.commentList)) post.commentList = [];
    var record = {
      id: 'comment_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      authorId: 'me',
      authorName: profile().name,
      content: text,
      time: Date.now()
    };
    post.commentList.push(record);
    post.comments = post.commentList.length;
    writeMoments(list);
    return { ok: true, comment: record };
  };

  NS.createMoment = function (input) {
    input = input || {};
    var text = String(input.text || '').trim();
    var images = Array.isArray(input.images) ? input.images.filter(Boolean) : [];
    if (!text && !images.length) return { ok: false, code: 'EMPTY_MOMENT' };
    var list = momentsForWrite();
    var now = Date.now();
    var post = {
      id: 'moment_me_' + now.toString(36) + '_' + Math.random().toString(36).slice(2, 8),
      authorId: 'me',
      author: profile().name,
      avatar: profile().raw.avatar || profile().raw.avatarUrl || '',
      content: text,
      sub: String(input.sub || ''),
      images: images,
      image: images[0] || '',
      time: now,
      likes: 0,
      liked: false,
      comments: 0,
      commentList: [],
      byAI: false,
      visibility: input.visibility || 'public'
    };
    writeMoments([post].concat(list));
    return { ok: true, post: post };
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
          // Deep copy: message belongs to the cached parse.
          message: JSON.parse(JSON.stringify(message)),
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

  function memoryText(roleId) {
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
        .slice(0, 12)
        .map(function (item) { return '- ' + String(item.content || item.text || '').trim(); })
        .filter(function (line) { return line.length > 3; })
        .join('\n');
    } catch (_) { return ''; }
  }

  function selectGroupSpeaker(group, text, history) {
    if (!group || !Array.isArray(group.members)) return null;
    var members = group.members.filter(function (member) {
      if (!member || member.id == null) return false;
      var id = String(member.id);
      if (id === 'user' || id === 'me' || member.isUser === true || member.type === 'user') return false;
      if (member.muted === true || member.isMuted === true) {
        if (!member.mutedUntil || Number(member.mutedUntil) <= Date.now()) return true;
        return false;
      }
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
        isFollowup: false,
        allowFallback: true
      });
      if (selected && selected.member) return selected.member;
    }
    return members[0];
  }

  function buildSystemPrompt(speaker, options) {
    options = options || {};
    var user = profile();
    var envelope = null;
    if (global.MAOMAOChatRoleContext && typeof global.MAOMAOChatRoleContext.buildSavedSourceEnvelope === 'function') {
      envelope = global.MAOMAOChatRoleContext.buildSavedSourceEnvelope({
        role: speaker,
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
    var identityGuide = global.MAOMAOChatRoleContext.buildIdentityAnswerGuidance;
    if (typeof identityGuide === 'function') sections.push(identityGuide(speaker));

    var memories = memoryText(speaker.id);
    if (memories) sections.push('[长期记忆]\n' + memories);

    if (current.type === 'group' && options.group) {
      var groupName = options.group.name || options.group.groupName || current.name;
      sections.push(
        '[当前群聊]\n群名：' + groupName + '\n' +
        '你本轮只代表群成员「' + (speaker.name || speaker.nickname || '成员') + '」发言，' +
        '不能代替用户或其他成员说话。群内其他成员的发言使用【群成员 名称】标记。'
      );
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
    rawHistory.slice(-40).forEach(function (m) {
      if (!m || m.hiddenInV21 === true || m.type === 'recalled') return;
      var text = messagePlainText(m);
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
    var config = readJSON('api_settings', {});
    return {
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

  function requestFields(model, config) {
    var fields = { model: model, temperature: config.temperature, stream: true };
    if (Number(config.maxTokens) > 0) fields.max_tokens = Math.floor(Number(config.maxTokens));
    if (Number(config.topP) > 0 && Number(config.topP) < 1) fields.top_p = Number(config.topP);
    return fields;
  }

  function escapeStreamText(text) {
    return String(text == null ? '' : text)
      .replace(/[&<>"']/g, function (x) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x];
      })
      .replace(/\n/g, '<br>');
  }

  function paint(text, speakerName, conversationId) {
    streamText = String(text || '');
    if (streamTimer) return;
    streamTimer = global.setTimeout(function () {
      streamTimer = 0;
      if (!current) return;
      // Late stream frames for a conversation the user already left must
      // not paint into the newly opened one.
      if (conversationId != null && String(current.id) !== String(conversationId)) return;
      // Display copy strips complete [记住:] markers; streamText stays
      // raw because it is the fullText fallback at commit time. Computed
      // here, not in paint(), so coalesced chunks show the latest text.
      var displayText = extractMemoryMarkers(streamText).text;
      // Background: skip DOM work entirely; the next visible paint (or the
      // final refresh) shows the accumulated text.
      if (global.document && global.document.hidden) return;
      // Fast path: update only the streaming tail bubble instead of
      // rebuilding the whole message list every chunk.
      if (streamBodyEl && streamBodyEl.isConnected !== false) {
        var stream = global.document && global.document.getElementById
          ? global.document.getElementById('chatStream') : null;
        var nearBottom = !stream ||
          stream.scrollHeight - stream.scrollTop - stream.clientHeight < 160;
        streamBodyEl.innerHTML = escapeStreamText(displayText);
        // Keep the view model in sync so leaving and re-entering the
        // chat mid-stream does not show the first frame's text.
        var state = global.__MAO_V21_R21_STATE__;
        var views = state && state.messages && state.messages[current.name];
        if (Array.isArray(views) && views.length) {
          views[views.length - 1].text = displayText;
        }
        if (stream && nearBottom) stream.scrollTop = stream.scrollHeight;
        return;
      }
      var raw = loadRaw(current.id);
      renderViews(raw, { text: displayText, name: speakerName });
    }, 60);
  }

  function clearPaint(conversationId) {
    if (streamTimer) {
      global.clearTimeout(streamTimer);
      streamTimer = 0;
    }
    streamText = '';
    // Only repaint when the origin conversation is still on screen; the
    // reply itself is already persisted under its own history key.
    if (conversationId == null ||
        (current && String(current.id) === String(conversationId))) {
      NS.refresh();
    }
  }

  // [记住:内容] is a machine directive from the RP protocol, never
  // visible text (legacy-A #2 P1). Prefer the shared policy extractor;
  // the local fallback keeps the guarantee if the policy script failed
  // to load. Extraction itself never writes storage.
  function extractMemoryMarkers(raw) {
    if (global.ChatMessagePolicy &&
        typeof global.ChatMessagePolicy.extractMemoryMarkers === 'function') {
      return global.ChatMessagePolicy.extractMemoryMarkers(raw);
    }
    var regex = /\[记住:([^\]]+)\]/g;
    var text = String(raw || '');
    var memories = [];
    var match;
    while ((match = regex.exec(text)) !== null) {
      var memory = match[1] && match[1].trim();
      if (memory) memories.push(memory);
    }
    return {
      text: text.replace(regex, '').replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n').replace(/\s+$/, ''),
      memories: memories
    };
  }

  // Persist extracted memories with the same semantics as chat-detail:
  // MemoryRecall (role-scoped) first, legacy user_memory fallback with
  // role-scoped dedupe + 200 cap. Failures are surfaced, never silent;
  // they do not roll back the already-committed visible reply.
  function saveExtractedMemories(memories, roleId) {
    if (!memories || !memories.length) return;
    var roleMemoryId = String(roleId == null ? '' : roleId);
    if (global.MemoryRecall && roleMemoryId &&
        typeof global.MemoryRecall.upsertMemory === 'function') {
      var okCount = 0;
      var failCount = 0;
      memories.forEach(function (content) {
        try {
          var res = global.MemoryRecall.upsertMemory(roleMemoryId, {
            content: String(content || '').trim(),
            category: 'detail',
            importance: 3,
            status: 'confirmed',
            source: 'ai-marker'
          });
          if (res && res.ok) okCount += 1; else failCount += 1;
        } catch (_) { failCount += 1; }
      });
      if (failCount > 0) {
        toast(okCount > 0
          ? (okCount + ' 条记忆已保存，' + failCount + ' 条未能写入')
          : '记忆未能保存，请检查本地存储空间');
      }
      return;
    }
    try {
      var list = readJSON('user_memory', []);
      if (!Array.isArray(list)) list = [];
      // readJSON returns the cached parse; copy before mutating.
      list = list.map(function (item) {
        return item && typeof item === 'object' ? Object.assign({}, item) : item;
      });
      var now = Date.now();
      memories.forEach(function (content) {
        content = String(content || '').trim();
        if (!content) return;
        var key = content.toLowerCase().replace(/[^\u3400-\u9fffA-Za-z0-9]/g, '');
        var existing = list.find(function (item) {
          var oldText = String(item && (item.text || item.content) || '')
            .toLowerCase().replace(/[^\u3400-\u9fffA-Za-z0-9]/g, '');
          return oldText && oldText === key &&
            String(item.sourceRoleId || '') === roleMemoryId;
        });
        if (existing) {
          existing.reinforcementCount =
            Math.max(1, Number(existing.reinforcementCount) || 1) + 1;
          existing.lastReinforcedAt = now;
          existing.time = now;
          existing.updatedAt = now;
        } else {
          list.push({
            id: 'user_mem_' + now.toString(36) + '_' + list.length.toString(36),
            text: content.slice(0, 240), time: now, createdAt: now,
            lastReinforcedAt: now, reinforcementCount: 1,
            sourceRoleId: roleMemoryId
          });
        }
      });
      while (list.length > 200) list.shift();
      writeJSON('user_memory', list);
      invalidateParseCache('user_memory');
    } catch (_) {
      toast('记忆未能保存，请检查本地存储空间');
    }
  }

  async function runGeneration(options) {
    if (!current) throw new Error('NO_ACTIVE_CONVERSATION');
    if (busy) throw new Error('CHAT_BUSY');
    // Snapshot the origin conversation: every read/write below uses the
    // snapshot, never the live `current`, so switching conversations
    // mid-stream cannot redirect the reply (late-response isolation).
    var origin = {
      id: current.id, type: current.type, name: current.name,
      entity: current.entity
    };
    var generation = {
      controller: typeof global.AbortController === 'function'
        ? new global.AbortController() : { signal: undefined, abort: function () {} },
      conversationId: origin.id,
      stopped: false
    };
    busy = true;
    activeGeneration = generation;
    emitGenerationState();
    try {
      var history = loadRaw(origin.id);
      var group = null;
      var speaker = null;
      var speakerName = origin.name;

      if (origin.type === 'group') {
        group = origin.entity || findGroup(origin.id);
        var member = selectGroupSpeaker(group, options.text || '', history);
        if (!member) throw new Error('NO_AVAILABLE_GROUP_SPEAKER');
        speaker = findCharacter(member.id) || member;
        speakerName = speaker.name || speaker.nickname || member.name || '群成员';
      } else {
        speaker = origin.entity || findCharacter(origin.id);
        if (!speaker) throw new Error('CHARACTER_NOT_FOUND');
        speakerName = speaker.name || origin.name;
      }

      var context = buildSystemPrompt(speaker, {
        text: options.text || '',
        recent: history.slice(-20),
        group: group
      });
      var apiMessages = buildApiMessages(history, context.system, speaker);
      var config = aiConfig();
      if (!config.apiKey) throw new Error('MISSING_API_KEY');

      var fields = requestFields(config.model, config);
      if (global.PhoneContext && typeof global.PhoneContext.fitChatMessages === 'function') {
        var fit = global.PhoneContext.fitChatMessages(apiMessages, fields, [context.memories].filter(Boolean));
        if (!fit || fit.ok === false) throw new Error((fit && fit.code) || 'CONTEXT_BUDGET');
      }

      var result = await global.MAOMAOChatService.sendTurnStream({
        apiMessages: apiMessages,
        requestFields: fields,
        apiConfig: config,
        connectMs: 60000,
        signal: generation.controller.signal,
        onPaint: function (text) { paint(text, speakerName, origin.id); }
      });
      if (!result || result.ok === false) {
        throw new Error(result && result.code || 'CHAT_SERVICE_DENIED');
      }
      var streamResult = result.streamResult || {};
      var fullText = String(streamResult.fullText || streamText || '').trim();
      if (global.AIResponseParser && typeof global.AIResponseParser.chatText === 'function') {
        fullText = global.AIResponseParser.chatText(fullText).trim();
      }
      // Strip [记住:] before anything visible is built or persisted.
      var parsedMem = extractMemoryMarkers(fullText);
      fullText = parsedMem.text.trim();
      var stoppedByUser = generation.stopped ||
        (streamResult.error && streamResult.error.kind === 'abort' &&
         streamResult.error.reason === 'caller');
      if (!streamResult.ok || !fullText) {
        // Marker-only reply: the memory is the payload. Persist it
        // (role chats only) instead of erroring or showing the marker.
        if (streamResult.ok && parsedMem.memories.length && origin.type !== 'group') {
          saveExtractedMemories(parsedMem.memories, speaker.id);
          clearPaint(origin.id);
          return null;
        }
        // User stop with partial text falls through and commits what was
        // received (legacy 保命语义); with nothing received it is a clean
        // stop, not a network error.
        if (!(stoppedByUser && fullText)) {
          if (stoppedByUser) {
            clearPaint(origin.id);
            throw new Error('GENERATION_STOPPED');
          }
          throw new Error(streamResult.error && streamResult.error.kind || 'EMPTY_REPLY');
        }
      }

      var bubbleMode = speaker.replyBubbleMode || config.replyBubbleMode || 'auto';
      var turnId = 'turn_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      var replyMeta = {
        naturalSplit: true,
        time: Date.now(),
        turnId: turnId
      };
      if (origin.type === 'group') {
        replyMeta.name = speakerName;
        replyMeta.memberId = String(speaker.id);
      }
      var replies;
      if (global.ChatMessagePolicy && typeof global.ChatMessagePolicy.buildReplyMessages === 'function') {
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
        if (origin.type === 'group') {
          replies[0].name = speakerName;
          replies[0].memberId = String(speaker.id);
        }
      }
      await appendMessages(origin.id, replies);
      // Memories commit only after the visible reply is durable, and
      // never from group chat: group secrets/per-role facts must not be
      // promoted into personal memory (chat-detail parity).
      if (parsedMem.memories.length && origin.type !== 'group') {
        saveExtractedMemories(parsedMem.memories, speaker.id);
      }
      clearPaint(origin.id);
      if (stoppedByUser) toast('已停止生成，以上为已收到的回复');
      return replies[replies.length - 1];
    } finally {
      if (activeGeneration === generation) activeGeneration = null;
      busy = false;
      emitGenerationState();
      if (streamTimer) {
        global.clearTimeout(streamTimer);
        streamTimer = 0;
      }
      streamText = '';
    }
  }

  NS.sendText = async function (text, options) {
    if (!current) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    text = String(text || '').trim();
    if (!text || busy) return { ok: false, code: busy ? 'BUSY' : 'EMPTY' };

    var quote = options && options.quote ? options.quote : null;
    var userMessage = {
      mid: uid('mid_'),
      role: 'user',
      type: 'text',
      text: text,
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
      await appendMessages(current.id, [userMessage]);
      NS.refresh({ forceBottom: true });
    } catch (error) {
      return { ok: false, code: error.message || 'HISTORY_WRITE_FAILED' };
    }

    if (!aiConfig().apiKey) {
      toast('尚未配置 API Key，消息已保存');
      return { ok: true, persisted: true, reply: null, code: 'MISSING_API_KEY' };
    }

    try {
      var reply = await runGeneration({ text: text });
      return { ok: true, persisted: true, reply: reply };
    } catch (error) {
      NS.refresh();
      return { ok: false, persisted: true, code: error.message || 'GENERATION_FAILED' };
    }
  };

  NS.appendOutgoing = async function (partial, targetName) {
    if (!current && !targetName) return { ok: false, code: 'NO_ACTIVE_CONVERSATION' };
    partial = partial && typeof partial === 'object' ? partial : {};
    var allowedFields = [
      'type', 'text', 'duration', 'transcript', 'photo', 'file', 'location', 'coord',
      'amount', 'packetStatus', 'card', 'title', 'address', 'lat', 'lng', 'name',
      'memberId', 'quote', 'stickerId', 'voiceDuration',
      // Special-card fields (legacy-A #2): plain JSON only; blob: media
      // is filtered by the bridge before it reaches here.
      'options', 'entries', 'vote', 'closed', 'joined', 'selfEntry',
      'due', 'note', 'done', 'todo', 'author', 'excerpt', 'outcome',
      'inviteStatus', 'inviter', 'accepted', 'date', 'target',
      'callType', 'mode', 'status', 'cardId', 'cardName', 'opened'
    ];
    var message = {
      mid: uid('mid_'),
      role: 'user',
      from: 'me',
      type: 'text',
      time: Date.now()
    };
    allowedFields.forEach(function (field) {
      if (partial[field] !== undefined) message[field] = partial[field];
    });
    if (!message.text && message.type === 'voice') {
      message.text = String(message.duration || message.voiceDuration || 0) + ' SEC';
    }
    // Cross-conversation sends (e.g. a group invite posted into a 1:1
    // chat) resolve the target by display name; unknown targets fail
    // explicitly instead of landing in the wrong history.
    var targetId = current ? current.id : null;
    var isCurrentTarget = true;
    if (targetName && (!current || String(targetName) !== current.name)) {
      var directory = NS.listContacts();
      var found = directory.roles.concat(directory.groups).find(function (person) {
        return person.name === String(targetName);
      });
      if (!found) return { ok: false, code: 'TARGET_CONVERSATION_NOT_FOUND' };
      targetId = found.id;
      isCurrentTarget = false;
    }
    try {
      await appendMessages(targetId, [message]);
      if (isCurrentTarget) NS.refresh({ forceBottom: true });
      return { ok: true, message: message };
    } catch (error) {
      return { ok: false, code: error.message || 'HISTORY_WRITE_FAILED' };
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

  NS.isBusy = function () { return busy; };
  NS.isGenerating = function () { return !!activeGeneration; };
  NS.stopGeneration = stopGeneration;
  // Legacy page parity: the discoverable stop entry point name.
  global.stopChatGeneration = stopGeneration;
})(window);
